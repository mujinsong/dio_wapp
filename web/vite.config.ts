import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/dio_wapp/web/',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/dio_wapp/api/v1': {
        target: 'http://127.0.0.1:8888',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/dio_wapp/, '')
      },
      '/api/v1': {
        target: 'http://127.0.0.1:8888',
        changeOrigin: true
      }
    }
  }
})
