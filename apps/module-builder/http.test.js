import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'vite';

test('serves catalog and workspace routes under the configured base path', async (context) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'qwiksites-vite-test-'));
  let server;
  context.after(async () => {
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  server = await createServer({ base: '/builder/', cacheDir, server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const request = (path, options) => fetch(new URL(path, origin), options);

  const catalog = await request('module-catalog.json?fresh=1');
  assert.equal(catalog.status, 200);
  assert.equal(catalog.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await catalog.json()).modules.map(({ id }) => id), ['hero']);
  const invalidPath = await request('module-catalog.json/extra');
  assert.doesNotMatch(invalidPath.headers.get('content-type') ?? '', /application\/json/);
  assert.equal((await request('module-catalog.json', { method: 'POST' })).status, 405);

  assert.equal((await request('api/workspace', { method: 'POST' })).status, 401);
  assert.equal((await request('api/media')).status, 401);
  assert.equal((await request('api/media', {
    method: 'POST', headers: { Origin: 'https://example.invalid' },
  })).status, 403);
  assert.equal((await request(`api/media/${'b'.repeat(32)}`, {
    method: 'DELETE', headers: { Origin: 'https://example.invalid' },
  })).status, 403);
  assert.equal((await request('api/workspace', {
    method: 'POST', headers: { Origin: 'https://example.invalid' },
  })).status, 403);
  const headers = {
    Cookie: `qwiksites_workspace=${'a'.repeat(64)}`,
    'Content-Type': 'application/json',
  };
  assert.equal((await request('api/workspace', { method: 'POST', headers, body: '{' })).status, 400);
  assert.equal((await request('api/workspace', {
    method: 'POST', headers, body: JSON.stringify({ generation: 1, revision: 1, modules: [], removed: [null] }),
  })).status, 400);
  assert.equal((await request('api/workspace', {
    method: 'POST', headers, body: JSON.stringify({
      generation: 1, revision: 1, modules: [{ id: 'faq', fields: {}, collapsed: 'true' }],
    }),
  })).status, 400);
  assert.equal((await request('api/workspace', {
    method: 'POST', headers, body: JSON.stringify({
      generation: 1, revision: 1, modules: [{ id: 'faq', fields: {}, spacing: { 'padding-left': 257 } }],
    }),
  })).status, 400);
  assert.equal((await request('api/workspace', {
    method: 'POST', headers, body: ' '.repeat(1024 * 1024 + 1),
  })).status, 413);
  assert.equal((await request('api/media', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'image/png' }, body: 'not a PNG',
  })).status, 415);
  assert.equal((await request('api/media', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'image/webp' }, body: 'RIFF\x04\x00\x00\x00WEBP',
  })).status, 415);
  assert.equal((await request('api/media/stock-studio-entrance', { method: 'DELETE', headers })).status, 405);
  assert.equal((await request('api/media', {
    method: 'DELETE', headers, body: JSON.stringify({ ids: ['b'.repeat(32), 'stock-studio-entrance'] }),
  })).status, 400);
});
