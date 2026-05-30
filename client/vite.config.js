import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Frontend runs on 5173 and proxies API + uploads to the Express server on 5000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // host: true binds to 0.0.0.0 so you can also open the app from a phone on the
    // same Wi-Fi via http://<your-computer-ip>:5173. The proxy below runs on the dev
    // machine, so /api and /uploads still reach the backend server-side.
    host: true,
    proxy: {
      '/api': 'http://localhost:5000',
      '/uploads': 'http://localhost:5000',
    },
  },
});
