import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'GATEWAY_PROXY_');
  const proxy = { '/api': { target: env.GATEWAY_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true } };
  return { plugins: [react()], server: { port: 5173, strictPort: true, proxy }, preview: { proxy } };
});
