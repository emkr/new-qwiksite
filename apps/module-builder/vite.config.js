import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { loadCatalog } from '../../packages/modules/catalog.js';
import { workspaceApi } from './workspace-api.js';

const catalogFile = 'module-catalog.json';

export default defineConfig({
  plugins: [tailwindcss(), workspaceApi(), {
    name: 'qwiksites-module-catalog',
    configureServer(server) {
      const path = `${server.config.base}${catalogFile}`;
      server.middlewares.use(async (request, response, next) => {
        if (request.url?.split('?')[0] !== path) return next();
        response.setHeader('Cache-Control', 'no-store');
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.statusCode = 405;
          response.setHeader('Allow', 'GET, HEAD');
          return response.end();
        }
        try {
          const catalog = await loadCatalog();
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.end(request.method === 'HEAD' ? undefined : JSON.stringify(catalog));
        } catch (error) {
          next(error);
        }
      });
    },
    async generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: catalogFile,
        source: JSON.stringify(await loadCatalog(), null, 2),
      });
    },
  }],
});
