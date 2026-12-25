import { defineConfig } from 'vite';

// Keep the API, MCP endpoint, and mirrored PDFs same-origin in development,
// mirroring production where the Node backend or Worker serves them.
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8787';

const proxy = {
  '^/api/v1(?:/|$)': {
    target: apiTarget,
    changeOrigin: false,
  },
  '^/api/fulltext/': {
    target: apiTarget,
    changeOrigin: false,
  },
  '^/mcp$': {
    target: apiTarget,
    changeOrigin: false,
  },
  '^/cmo/\\d{4}/': {
    target: apiTarget,
    changeOrigin: false,
  },
};

const docsMiddleware = (req, _res, next) => {
  const [path, query] = (req.url || '').split('?');
  if (path === '/api/docs' || path === '/api/docs/') {
    req.url = `/api/docs/index.html${query ? `?${query}` : ''}`;
  }
  next();
};

function apiDocsRoute() {
  return {
    name: 'api-docs-route',
    configureServer(server) {
      server.middlewares.use(docsMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(docsMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [apiDocsRoute()],
  server: { proxy },
  preview: { proxy },
});
