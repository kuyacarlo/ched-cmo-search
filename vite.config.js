import { defineConfig } from 'vite';

// Keep the API same-origin in development, mirroring production where the
// Node backend serves the API and dist/ from one origin.
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8787';

export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: false,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: false,
      },
    },
  },
});
