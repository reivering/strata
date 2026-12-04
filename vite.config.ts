import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const api = process.env.STRATA_API_URL ?? 'http://127.0.0.1:8787'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': api,
      '/v2': api,
      '/floorplans': api,
      '/ws': { target: api.replace(/^http/, 'ws'), ws: true },
    },
  },
})
