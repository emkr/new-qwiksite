export const cookieName = 'qwiksites_workspace';
export const keyPrefix = 'qwiksites:workspace:';

export function workspaceId(request) {
  return request.headers.cookie?.match(/(?:^|;\s*)qwiksites_workspace=([a-f0-9]{64})(?=;|$)/)?.[1];
}

export function send(response, status, data) {
  response.statusCode = status;
  response.setHeader('Cache-Control', 'no-store');
  if (data === undefined) return response.end();
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(data));
}

export function requestError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function requireSameOrigin(request) {
  const origin = request.headers.origin;
  const scheme = request.socket.encrypted ? 'https' : 'http';
  if (request.headers['sec-fetch-site'] === 'cross-site' ||
      (origin && origin !== `${scheme}://${request.headers.host}`)) {
    throw requestError(403, 'Cross-origin writes are disabled.');
  }
}

export async function readBody(request, maxBytes, tooLarge) {
  if (Number(request.headers['content-length']) > maxBytes) {
    request.resume();
    throw requestError(413, tooLarge);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxBytes) {
      request.resume();
      throw requestError(413, tooLarge);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request, maxBytes, tooLarge, noun) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw requestError(415, `Expected JSON for ${noun}.`);
  }
  const body = await readBody(request, maxBytes, tooLarge);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw requestError(400, `Invalid JSON for ${noun}.`);
  }
}
