import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createReadStream, existsSync, statSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))
const stagingRoot = path.join(projectRoot, 'staging')
const stagingUrlPrefix = '/__proma-staging__/'
const allowedStagingExtensions = new Set(['.glb', '.gltf', '.bin', '.json', '.ktx2', '.webp', '.png', '.jpg', '.jpeg'])

function installStagingAssetMiddleware(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    if (!pathname.startsWith(stagingUrlPrefix)) return next()

    const relativePath = decodeURIComponent(pathname.slice(stagingUrlPrefix.length))
    const filePath = path.resolve(stagingRoot, relativePath)
    const insideStaging = filePath === stagingRoot || filePath.startsWith(`${stagingRoot}${path.sep}`)
    if (!insideStaging || !allowedStagingExtensions.has(path.extname(filePath).toLowerCase())) {
      response.statusCode = 403
      response.end('Preview asset path is not allowed')
      return
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      response.statusCode = 404
      response.end('Preview asset is not available yet')
      return
    }

    const extension = path.extname(filePath).toLowerCase()
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Length', String(statSync(filePath).size))
    response.setHeader('Content-Type', extension === '.glb'
      ? 'model/gltf-binary'
      : extension === '.gltf' || extension === '.json'
        ? 'application/json; charset=utf-8'
        : 'application/octet-stream')
    createReadStream(filePath).pipe(response)
  })
}

function proxyAdapterBff(): Plugin {
  const forward = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    if (!pathname.startsWith('/api/adapter')) {
      next()
      return
    }
    const upstream = http.request({
      hostname: '127.0.0.1',
      port: 8787,
      path: request.url,
      method: request.method,
      headers: { ...request.headers, host: '127.0.0.1:8787' },
    }, (incoming) => {
      response.writeHead(incoming.statusCode ?? 502, incoming.headers)
      incoming.pipe(response)
    })
    upstream.on('error', () => {
      const body = JSON.stringify({
        revision: 'bff-down',
        source: 'mock',
        connected: false,
        agents: [],
      })
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(body)
    })
    request.pipe(upstream)
  }

  return {
    name: 'proma-adapter-bff-proxy',
    apply: 'serve',
    enforce: 'pre',
    configureServer(server) {
      return () => {
        server.middlewares.stack.unshift({ route: '', handle: forward })
      }
    },
    configurePreviewServer(server) {
      return () => {
        server.middlewares.stack.unshift({ route: '', handle: forward })
      }
    },
  }
}

function serveStagingPreviewAssets(): Plugin {
  return {
    name: 'proma-staging-preview-assets',
    apply: 'serve',
    configureServer(server) {
      installStagingAssetMiddleware(server)
    },
    configurePreviewServer(server) {
      installStagingAssetMiddleware(server)
    },
  }
}

export default defineConfig({
  base: process.env.GITHUB_PAGES === '1' ? '/proma-spatial-office-v3/' : '/',
  build: {
    cssMinify: process.env.GITHUB_PAGES === '1' ? 'esbuild' : undefined,
  },
  plugins: [proxyAdapterBff(), react(), serveStagingPreviewAssets()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    proxy: {
      '/api/adapter': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4174,
    proxy: {
      '/api/adapter': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
})
