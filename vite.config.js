import { defineConfig } from 'vite';

// Keep the API, MCP endpoint, and mirrored PDFs same-origin in development,
// mirroring production where the Node backend or Worker serves them.
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8787';
// Dev-only escape hatch: allow proxying to https targets whose chain Node
// cannot verify on this machine (system curl can).
const proxySecure = process.env.API_PROXY_SECURE !== 'false';
// Remote https targets need the real Host header (changeOrigin) and relaxed
// cert verification; local targets keep the same-origin defaults.
const remoteTarget = apiTarget.startsWith('https://');

const proxy = {
  '^/api/v1(?:/|$)': {
    target: apiTarget,
    changeOrigin: remoteTarget,
    secure: proxySecure,
  },
  '^/api/fulltext/': {
    target: apiTarget,
    changeOrigin: remoteTarget,
    secure: proxySecure,
  },
  '^/mcp$': {
    target: apiTarget,
    changeOrigin: remoteTarget,
    secure: proxySecure,
  },
  '^/cmo/\\d{4}/': {
    target: apiTarget,
    changeOrigin: remoteTarget,
    secure: proxySecure,
  },
  '^/\\d{4}/\\d{1,4}[A-Za-z]?\\.(?:pdf|md)$': {
    target: apiTarget,
    changeOrigin: remoteTarget,
    secure: proxySecure,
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
