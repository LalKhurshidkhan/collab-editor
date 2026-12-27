import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const API_SERVER = 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser only ever talks to Vite. Vite passes API and WebSocket traffic
    // on to our server, so there is one origin and no cross-origin setup.
    proxy: {
      '/api': API_SERVER,
      '/ws': { target: API_SERVER, ws: true },
    },
  },
  test: { name: 'web', include: ['test/**/*.test.ts'] },
});
