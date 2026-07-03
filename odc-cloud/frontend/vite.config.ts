import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

const APP_BASE = '/odc-cloud-dev/';

export default defineConfig({
  base: APP_BASE,
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 25173,
    proxy: {
      [`${APP_BASE}api`]: {
        target: 'http://localhost:25172',
        rewrite: (p) => p.replace(/^\/odc-cloud-dev/, ''),
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes, req) => {
            if (req.url?.includes('create-stream')) {
              proxyRes.headers['x-accel-buffering'] = 'no';
            }
          });
        },
      },
      [`${APP_BASE}ws`]: {
        target: 'ws://localhost:25172',
        ws: true,
        rewrite: (p) => p.replace(/^\/odc-cloud-dev/, ''),
      },
    },
  },
  preview: {
    port: 25173,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
