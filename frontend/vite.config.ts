import { createReadStream, existsSync, statSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Where the dev server forwards /api requests. Override with API_PROXY_TARGET if the backend
// runs on another port. Read only by the dev server, never sent to the browser.
const apiProxyTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:5000'

/**
 * CesiumJS loads web workers, star textures and other static files at runtime from
 * CESIUM_BASE_URL (see src/features/earth/cesiumBase.ts). These are the four folders the
 * official CesiumJS guide says to serve: in development they are served straight from
 * node_modules, and `vite build` copies them to dist/cesium.
 */
const CESIUM_URL_PATH = '/cesium/'
const CESIUM_BUILD_DIR = join(import.meta.dirname, 'node_modules', 'cesium', 'Build', 'Cesium')
const CESIUM_STATIC_FOLDERS = ['Workers', 'ThirdParty', 'Assets', 'Widgets']
const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.wasm': 'application/wasm',
}

function cesiumStaticFiles(): Plugin {
  let outDir = 'dist'
  return {
    name: 'triply-cesium-static-files',
    configResolved(config) {
      // resolve, not join: build.outDir may be absolute (--outDir C:/elsewhere).
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use(CESIUM_URL_PATH, (request, response, next) => {
        const urlPath = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/')
        const filePath = normalize(join(CESIUM_BUILD_DIR, urlPath))
        const topFolder = urlPath.split('/').filter(Boolean)[0] ?? ''
        // Only the four public folders, and never a path outside them.
        if (
          !CESIUM_STATIC_FOLDERS.includes(topFolder) ||
          !filePath.startsWith(CESIUM_BUILD_DIR + sep) ||
          !existsSync(filePath) ||
          !statSync(filePath).isFile()
        ) {
          next()
          return
        }
        response.setHeader(
          'Content-Type',
          CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream',
        )
        createReadStream(filePath).pipe(response)
      })
    },
    // fs.promises.cp, not cpSync: Node 24's native cpSync fails with EIO ("Access is denied")
    // on Windows paths with non-ASCII characters (e.g. a user folder named "Masaüstü").
    async writeBundle() {
      for (const folder of CESIUM_STATIC_FOLDERS) {
        await cp(join(CESIUM_BUILD_DIR, folder), join(outDir, 'cesium', folder), {
          recursive: true,
        })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), cesiumStaticFiles()],
  server: {
    port: 5173,
    // Development only: /api/v1/destinations → http://localhost:5000/api/v1/destinations.
    // The browser talks to one origin, so no CORS setup is needed while developing.
    proxy: {
      '/api': { target: apiProxyTarget },
    },
  },
})
