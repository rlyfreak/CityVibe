import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import http from 'node:http'

/* keepAlive переиспользует соединение, family: 4 обходит autoSelectFamily Node 20+ */
const upstream = new http.Agent({ keepAlive: true, family: 4, maxSockets: 8 })

export default defineConfig(({ command }) => ({
  publicDir: command === "serve" ? "public" : false,
  plugins: [react(), {
    name: "cityvibe-brand-assets",
    apply: "build",
    async buildStart() {
      const { readdir, readFile } = await import("node:fs/promises");
      const brand = new URL("./public/brand/", import.meta.url);
      for (const entry of await readdir(brand, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const source = await readFile(new URL(entry.name, brand));
        this.emitFile({ type: "asset", fileName: `brand/${entry.name}`, source });
      }
    },
  }],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5100',
        changeOrigin: true,
        secure: false,
        ws: false,
        agent: upstream,
        timeout: 10_000,
        proxyTimeout: 10_000,
        configure: (proxy) => {
          proxy.on('error', (err, req) => {
            console.error('[proxy] upstream недоступен:', req.url, err.message)
          })
          proxy.on('proxyReq', (_p, req) => console.log('[proxy] →', req.method, req.url))
          proxy.on('proxyRes', (res, req) => console.log('[proxy] ←', res.statusCode, req.url))
        },
      },
    },
  },
}))
