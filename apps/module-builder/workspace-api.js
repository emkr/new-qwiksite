import { randomBytes } from 'node:crypto';
import { createClient } from '@redis/client';
import { cookieName, keyPrefix, readJson, requestError, requireSameOrigin, send, workspaceId } from './api-http.js';
import { installMediaApi } from './media-api.js';
import { isModuleAppearance } from './src/module-appearance.js';
import { isModuleLayout } from './src/module-layout-value.js';

const maxBytes = 1024 * 1024;
const writeLatest = `
  local generation = tonumber(ARGV[1])
  local issued = tonumber(redis.call('HGET', KEYS[1], 'generation') or '0')
  local saved = tonumber(redis.call('HGET', KEYS[1], 'savedGeneration') or '0')
  local revision = tonumber(redis.call('HGET', KEYS[1], 'revision') or '0')
  if generation > issued or generation < saved then return -1 end
  if generation == saved and revision >= tonumber(ARGV[2]) then return 0 end
  redis.call('HSET', KEYS[1], 'savedGeneration', ARGV[1], 'revision', ARGV[2], 'modules', ARGV[3])
  if ARGV[4] ~= '' then redis.call('HSET', KEYS[1], 'removed', ARGV[4]) end
  return 1
`;

async function readSnapshot(request) {
  const snapshot = await readJson(request, maxBytes, 'Workspace is too large.', 'the workspace');
  const validId = (id) => typeof id === 'string' && /^[a-z][a-z0-9-]*$/.test(id);
  const validSpacing = (spacing) => spacing && typeof spacing === 'object' && !Array.isArray(spacing) &&
    Object.keys(spacing).length <= 64 && Object.entries(spacing).every(([key, value]) =>
      /^(?:(?:padding|gap)-(?:desktop|tablet|mobile)-)?[a-z][a-z0-9-]{0,47}$/.test(key) &&
      Number.isInteger(value) && value >= 0 && value <= 256);
  const validModule = (module) => module && validId(module.id) && module.fields &&
    typeof module.fields === 'object' && !Array.isArray(module.fields) &&
    (module.collapsed === undefined || typeof module.collapsed === 'boolean') &&
    (module.spacing === undefined || validSpacing(module.spacing)) &&
    (module.appearance === undefined || isModuleAppearance(module.appearance)) &&
    (module.layout === undefined || isModuleLayout(module.layout));

  if (!snapshot || !Number.isSafeInteger(snapshot.generation) || snapshot.generation < 1 ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1 ||
      !Array.isArray(snapshot.modules) || !snapshot.modules.every(validModule) ||
      (snapshot.removed !== undefined && (!Array.isArray(snapshot.removed) || !snapshot.removed.every(validId)))) {
    throw requestError(400, 'Invalid workspace snapshot.');
  }
  return snapshot;
}

export function workspaceApi() {
  function install(server) {
    const client = createClient({
      url: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
      socket: { connectTimeout: 2000, reconnectStrategy: false },
      disableOfflineQueue: true,
    });
    client.on('error', () => {});
    let connection;
    async function storage() {
      if (client.isReady) return client;
      connection ??= client.connect().finally(() => { connection = undefined; });
      await connection;
      return client;
    }
    server.httpServer?.once('close', () => {
      if (client.isOpen) client.destroy();
    });

    installMediaApi(server, storage);
    const base = server.config.base;
    server.middlewares.use(async (request, response, next) => {
      const path = request.url?.split('?')[0];
      if (path !== `${base}api/workspace`) return next();

      try {
        const id = workspaceId(request);
        if (request.method === 'GET') {
          const redis = await storage();
          const workspace = id ?? randomBytes(32).toString('hex');
          const key = keyPrefix + workspace;
          const [generation, data, removed] = await redis.multi()
            .hIncrBy(key, 'generation', 1)
            .hGet(key, 'modules')
            .hGet(key, 'removed')
            .exec();
          if (!id) {
            const secure = request.socket.encrypted ? '; Secure' : '';
            response.setHeader('Set-Cookie',
              `${cookieName}=${workspace}; Path=${base}; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`);
          }
          return send(response, 200, { generation, modules: data ? JSON.parse(data) : null, removed: removed ? JSON.parse(removed) : [] });
        }

        if (request.method !== 'POST') {
          response.setHeader('Allow', 'GET, POST');
          return send(response, 405, { error: 'Method not allowed.' });
        }
        requireSameOrigin(request);
        if (!id) return send(response, 401, { error: 'Load the workspace before saving.' });

        const { generation, revision, modules, removed } = await readSnapshot(request);
        const redis = await storage();
        const result = await redis.eval(writeLatest, {
          keys: [keyPrefix + id],
          arguments: [String(generation), String(revision), JSON.stringify(modules),
            removed === undefined ? '' : JSON.stringify(removed)],
        });
        if (result === -1) return send(response, 409, { error: 'A newer workspace is already saved.' });
        return send(response, 204);
      } catch (error) {
        if (error.status) return send(response, error.status, { error: error.message });
        server.config.logger.error('Could not access Redis workspace storage.');
        return send(response, 503, { error: 'Workspace storage is unavailable.' });
      }
    });
  }

  return {
    name: 'qwiksites-workspace-api',
    configureServer: install,
    configurePreviewServer: install,
  };
}
