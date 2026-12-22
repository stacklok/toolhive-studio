import path from 'node:path'
import { defineConfig } from 'vite'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import react from '@vitejs/plugin-react'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  root: import.meta.dirname,
  build: {
    sourcemap: true, // Required for Sentry sourcemaps
    outDir: path.resolve(import.meta.dirname, '../.vite/renderer/main_window'),
  },
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routesDirectory: path.resolve(import.meta.dirname, './src/routes'),
      generatedRouteTree: path.resolve(
        import.meta.dirname,
        './src/route-tree.gen.ts'
      ),
      quoteStyle: 'double',
      routeFileIgnorePattern: '(__tests__|guards|hooks|root-error)',
    }),
    react(),
    tailwindcss(),
    sentryVitePlugin({
      authToken: process.env.SENTRY_AUTH_TOKEN, // NOTE: This should be available only during CI
      org: process.env.SENTRY_ORG, // NOTE: This should be available only during CI
      project: process.env.SENTRY_PROJECT, // NOTE: This should be available only during CI
      telemetry: false,
      silent: !process.env.SENTRY_AUTH_TOKEN,
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@common': path.resolve(import.meta.dirname, '../common'),
      '@utils': path.resolve(import.meta.dirname, '../utils'),
    },
  },
})
