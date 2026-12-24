import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Dev: the admin panel talks to the REBU backend through this proxy, so the
// API client can use relative URLs (VITE_API_URL unset).
// `npm run dev:live` uses the live server instead: the same data phones see, so
// every change made there is real.
const backendFor = mode => (mode === 'live' ? 'https://rebu.live' : 'http://localhost:4000')

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const target = backendFor(mode)
  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': { target, changeOrigin: true },
        '/uploads': { target, changeOrigin: true },
        '/static': { target, changeOrigin: true },
        '/socket.io': { target, changeOrigin: true, ws: true },
      },
    },
  }
})
