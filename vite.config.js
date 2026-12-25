import { defineConfig } from 'vite';

// Keep the API, MCP endpoint, and mirrored PDFs same-origin in development,
// mirroring production where the Node backend or Worker serves them.
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8787';

const proxy = {
  '/api': {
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

export default defineConfig({
  server: { proxy },
  preview: { proxy },
});
