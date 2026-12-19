import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { keyPrefix, readBody, readJson, requestError, requireSameOrigin, send, workspaceId } from './api-http.js';

const maxImageBytes = 8 * 1024 * 1024;
const maxLibraryBytes = 48 * 1024 * 1024;
const uploadedId = /^[a-f0-9]{32}$/;
const stockId = /^stock-([a-z0-9][a-z0-9-]{0,75})$/;
const metadataLimits = { title: 160, alt: 300, caption: 500, description: 2000 };
const storeUpload = `
  local bytes = tonumber(redis.call('HGET', KEYS[1], 'bytes') or '0')
  local size = tonumber(ARGV[2])
  if bytes + size > tonumber(ARGV[3]) or redis.call('HLEN', KEYS[2]) >= 64 then return 0 end
  redis.call('HSET', KEYS[1], 'bytes', bytes + size)
  redis.call('HSET', KEYS[2], ARGV[1], ARGV[4])
  redis.call('HSET', KEYS[3], ARGV[1], ARGV[5])
  return 1
`;
const updateUploadedMetadata = `
  if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then return 0 end
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
  return 1
`;
const removeUpload = `
  local used = tonumber(redis.call('HGET', KEYS[1], 'bytes') or '0')
  for _, id in ipairs(ARGV) do
    local entry = redis.call('HGET', KEYS[2], id)
    if entry then
      used = used - (cjson.decode(entry).size or 0)
      redis.call('HDEL', KEYS[2], id)
      redis.call('HDEL', KEYS[3], id)
    end
  end
  redis.call('HSET', KEYS[1], 'bytes', math.max(0, used))
  return 1
`;

const formats = {
  'image/jpeg': (b) => b.length > 10 && b[0] === 0xff && b[1] === 0xd8 &&
    b[2] === 0xff && b.lastIndexOf(Buffer.from([0xff, 0xd9])) > 8,
  'image/png': (b) => b.length >= 45 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    b.toString('ascii', 12, 16) === 'IHDR' &&
    b.subarray(-12).equals(Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])),
  'image/gif': (b) => b.length > 23 && /^GIF8[79]a$/.test(b.toString('ascii', 0, 6)) &&
    b.readUInt16LE(6) > 0 && b.readUInt16LE(8) > 0 && b.at(-1) === 0x3b,
  'image/webp': (b) => b.length >= 20 && b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP' && b.readUInt32LE(4) + 8 === b.length &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(b.toString('ascii', 12, 16)) &&
    b.readUInt32LE(16) > 0 && b.readUInt32LE(16) <= b.length - 20,
};

function readMetadata(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw requestError(400, 'Invalid image metadata.');
  const result = {};
  for (const [key, limit] of Object.entries(metadataLimits)) {
    const value = data[key];
    if (typeof value !== 'string' || value.length > limit) throw requestError(400, `Invalid ${key}.`);
    result[key] = value.trim();
  }
  return result;
}

export function installMediaApi(server, storage) {
  const endpoint = `${server.config.base}api/media`;
  server.middlewares.use(async (request, response, next) => {
    const path = request.url?.split('?')[0];
    if (path !== endpoint && !path?.startsWith(`${endpoint}/`)) return next();
    try {
      const id = path === endpoint ? '' : path.slice(endpoint.length + 1);
      if (path !== endpoint && !uploadedId.test(id) && !stockId.test(id)) {
        throw requestError(404, 'Image not found.');
      }
      const method = request.method;
      if (method === 'POST' || method === 'PATCH' || method === 'DELETE') requireSameOrigin(request);
      const workspace = workspaceId(request);
      if (!workspace) throw requestError(401, 'Load the workspace to access its media.');
      const key = keyPrefix + workspace;
      const library = key + ':media';
      const binaries = key + ':media-files';

      if (!id && method === 'GET') {
        const redis = await storage();
        const records = await redis.hGetAll(library);
        return send(response, 200, Object.values(records).map((value) => JSON.parse(value)));
      }

      if (!id && method === 'POST') {
        const type = request.headers['content-type'];
        if (!Object.hasOwn(formats, type)) throw requestError(415, 'Choose a JPEG, PNG, WebP, or GIF image.');
        const bytes = await readBody(request, maxImageBytes, 'Images must be 8 MB or smaller.');
        if (!formats[type](bytes)) throw requestError(415, 'The file is incomplete or does not match its image format.');
        let filename;
        try { filename = decodeURIComponent(request.headers['x-media-filename'] ?? 'Image'); }
        catch { throw requestError(400, 'Invalid image filename.'); }
        const title = filename.replace(/\.[a-z0-9]+$/i, '').trim().slice(0, metadataLimits.title) || 'Image';
        const image = { id: randomUUID().replaceAll('-', ''), type, size: bytes.length, title, alt: '', caption: '', description: '' };
        const redis = await storage();
        const stored = await redis.eval(storeUpload, {
          keys: [key + ':media-quota', library, binaries],
          arguments: [image.id, String(bytes.length), String(maxLibraryBytes), JSON.stringify(image), bytes.toString('base64')],
        });
        if (!stored) throw requestError(413, 'This workspace media library is full.');
        return send(response, 201, image);
      }

      if (id && method === 'PATCH') {
        const meta = readMetadata(await readJson(request, 16 * 1024, 'Image metadata is too large.', 'image metadata'));
        const stock = stockId.exec(id);
        if (stock && !(await stat(join(server.config.publicDir, 'preview-media', `${stock[1]}.webp`)).catch(() => null))?.isFile()) {
          throw requestError(404, 'Image not found.');
        }
        const redis = await storage();
        const saved = await redis.hGet(library, id);
        if (!saved && !stock) throw requestError(404, 'Image not found.');
        const image = { ...(saved ? JSON.parse(saved) : { id }), ...meta };
        if (stock) {
          await redis.hSet(library, id, JSON.stringify(image));
        } else if (!await redis.eval(updateUploadedMetadata, {
          keys: [library], arguments: [id, JSON.stringify(image)],
        })) {
          throw requestError(404, 'Image not found.');
        }
        return send(response, 200, image);
      }

      if (method === 'DELETE' && (!id || uploadedId.test(id))) {
        const ids = id ? [id] : (await readJson(request, 4 * 1024, 'Too many images to delete.', 'image deletion'))?.ids;
        if (!Array.isArray(ids) || ids.length < 1 || ids.length > 64 ||
            !ids.every((asset) => typeof asset === 'string' && uploadedId.test(asset))) {
          throw requestError(400, 'Select between 1 and 64 uploaded images.');
        }
        const redis = await storage();
        await redis.eval(removeUpload, { keys: [key + ':media-quota', library, binaries], arguments: [...new Set(ids)] });
        return send(response, 204);
      }

      if (uploadedId.test(id) && (method === 'GET' || method === 'HEAD')) {
        const redis = await storage();
        const [record, binary] = await redis.multi().hGet(library, id).hGet(binaries, id).exec();
        if (!record || !binary) throw requestError(404, 'Image not found.');
        const image = JSON.parse(record);
        response.setHeader('Content-Type', image.type);
        response.setHeader('Content-Length', image.size);
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Cache-Control', 'private, no-store');
        response.end(method === 'HEAD' ? undefined : Buffer.from(binary, 'base64'));
        return;
      }

      response.setHeader('Allow', uploadedId.test(id) ? 'GET, HEAD, PATCH, DELETE' : id ? 'PATCH' : 'GET, POST, DELETE');
      return send(response, 405, { error: 'Method not allowed.' });
    } catch (error) {
      if (error.status) return send(response, error.status, { error: error.message });
      server.config.logger.error('Could not access Redis media storage.');
      return send(response, 503, { error: 'Media storage is unavailable.' });
    }
  });
}
