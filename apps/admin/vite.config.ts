import { defineConfig } from 'vitest/config'
import type { PluginOption } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { adminContentSecurityPolicy } from '@pagepress/types'

/** Where the dev server finds the API. The browser tests start their own on another port */
const API_PORT = Number(process.env.API_PORT) || 3000;

/**
 * Vite plugin that proxies public page requests (/, /:slug, /robots.txt, /sitemap.xml)
 * to the API server where the public renderer lives.
 * This allows viewing frontend pages from the Vite dev server during development.
 */
function publicPageProxy(): PluginOption {
  return {
    name: 'pagepress-public-proxy',
    configureServer(server) {
      // Must run BEFORE Vite's built-in middleware (SPA fallback)
      server.middlewares.use((req, res, next) => {
        const url = req.url || '';

        // Let Vite handle: admin routes, HMR, source files, node_modules, uploads, API
        if (
          url.startsWith('/pp-admin') ||
          url.startsWith('/@') ||
          url.startsWith('/src/') ||
          url.startsWith('/node_modules/') ||
          url.startsWith('/uploads/') ||
          url.startsWith('/fonts/') ||
          url.startsWith('/__') // Vite internal
        ) {
          return next();
        }

        // Let Vite handle static asset requests (dev-time source/build files)
        if (/\.(js|ts|tsx|jsx|css|scss|less|map|json|svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot|mp4|webm|ogg)(\?.*)?$/.test(url)) {
          return next();
        }

        // Proxy everything else to the API server (public renderer)
        const proxyReq = http.request(
          {
            hostname: 'localhost',
            port: API_PORT,
            path: url,
            method: req.method,
            headers: { ...req.headers, host: `localhost:${API_PORT}` },
          },
          (proxyRes) => {
            res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
            proxyRes.pipe(res);
          },
        );

        proxyReq.on('error', () => {
          // API server not running — fall through to Vite
          next();
        });

        req.pipe(proxyReq);
      });
    },
  };
}

/** The one version number, from the package.json in the root */
const { version } = JSON.parse(readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')) as { version: string }

export default defineConfig({
  // The API serves the build under this address
  base: '/pp-admin/',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [publicPageProxy(), react()],
  resolve: {
    // @pagepress/blocks has React as a peer: there must be one copy only
    dedupe: ['react', 'react-dom'],
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    name: 'admin',
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}'],
    },
  },
  server: {
    // The same admin policy as the API sends, with only what hot reload needs added (see adminContentSecurityPolicy)
    headers: {
      'Content-Security-Policy': adminContentSecurityPolicy({ devServer: true }),
    },
    proxy: {
      '/pp-admin/api': {
        target: `http://localhost:${API_PORT}`,
        changeOrigin: true,
        // Forward as-is — backend expects /pp-admin/api/* paths
        cookieDomainRewrite: 'localhost',
        secure: false,
      },
      '/fonts': {
        target: `http://localhost:${API_PORT}`,
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: `http://localhost:${API_PORT}`,
        changeOrigin: true,
        secure: false,
      }
    }
  }
})