import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
  ],
  test: {
    // Node environment gives us globalThis.crypto.subtle (Node 18+)
    environment: 'node',
    globals: false,
  },
} as Parameters<typeof defineConfig>[0])
