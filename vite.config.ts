import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { rewriteOrigin } from './server/dev-proxy.ts'

const VITE_PORT = 5173
const API_PORT = 4870

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: VITE_PORT,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${API_PORT}`,
        changeOrigin: true, // the API checks Host
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const origin = rewriteOrigin(req.headers.origin, VITE_PORT, API_PORT)
            if (origin !== undefined) proxyReq.setHeader('Origin', origin)
          })
        },
      },
    },
  },
})
