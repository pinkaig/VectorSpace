import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const AUDIO_EXTENSIONS = /\.(ogg|mp3|wav)$/i

// public/ is served/copied as-is and is deliberately invisible to the module graph
// (that's what keeps those files unhashed, stable URLs) — so import.meta.glob can't
// list it. This exposes the file list as its own virtual module instead, read fresh
// from disk on every request/build so a dropped-in file shows up without restarting.
export const audioManifestPlugin = (): Plugin => {
  // virtual:audio-files is the student library (public/audio), virtual:ui-sfx-files the
  // platform's own UI sounds (public/audio/SFX), kept apart so neither list shows the other
  const folders: Record<string, string[]> = {
    '\0virtual:audio-files': ['public', 'audio'],
    '\0virtual:ui-sfx-files': ['public', 'audio', 'SFX'],
  }
  const listAudioFiles = (root: string, folder: string[]): string[] => {
    const dir = path.join(root, ...folder)
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir).filter((name) => AUDIO_EXTENSIONS.test(name)).sort()
  }
  return {
    name: 'vectorspace-audio-manifest',
    resolveId: (id) => (`\0${id}` in folders ? `\0${id}` : undefined),
    load(id) {
      const folder = folders[id]
      if (!folder) return undefined
      const files = listAudioFiles(this.environment?.config.root ?? process.cwd(), folder)
      return `export default ${JSON.stringify(files)}`
    },
  }
}

// Makes the built app installable and lets it open offline. Only the app shell (JS, CSS,
// HTML, icons) is precached; the big 3D models, textures and the audio library are cached
// the first time they're used instead, so installing doesn't download ~100 MB up front.
// registerType 'prompt' with nothing listening means a new version waits until every
// VectorSpace tab is closed rather than reloading the page under someone mid-edit.
// Off in `vite dev`, so the dev server and the e2e tests never see a service worker.
const pwaPlugin = () =>
  VitePWA({
    registerType: 'prompt',
    // .json, not the default .webmanifest: Render's static hosting serves .webmanifest as
    // binary/octet-stream; .json gets application/json everywhere without extra host settings
    manifestFilename: 'manifest.json',
    injectRegister: 'script',
    includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
    manifest: {
      name: 'VectorSpace',
      short_name: 'VectorSpace',
      description: 'Build and explore 3D spaces.',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#0b1118',
      theme_color: '#0b1118',
      icons: [
        { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
        { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      // the icons come in through includeAssets and the manifest, so they aren't globbed here
      globPatterns: ['**/*.{js,css,html,svg}'],
      // the standalone UI-audio prototype isn't part of the app
      globIgnores: ['prototypes/**'],
      navigateFallback: '/index.html',
      // the API (same origin behind Caddy) and the health check must always hit the network
      navigateFallbackDenylist: [/^\/api\//, /^\/health$/, /^\/prototypes\//],
      cleanupOutdatedCaches: true,
      runtimeCaching: [
        {
          // hashed build output (models, textures): the name changes when the file does
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/assets\/.+\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)$/i.test(url.pathname),
          handler: 'CacheFirst',
          options: {
            cacheName: 'vs-models',
            expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
          },
        },
        {
          // public/audio and public/previews keep stable names, so check for a newer copy
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/(audio|previews)\//.test(url.pathname),
          handler: 'StaleWhileRevalidate',
          options: {
            cacheName: 'vs-media',
            expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
            // audio elements ask for byte ranges; serve those from the cached whole file
            rangeRequests: true,
          },
        },
        {
          urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'google-fonts-stylesheets' },
        },
        {
          urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
          handler: 'CacheFirst',
          options: {
            cacheName: 'google-fonts-webfonts',
            cacheableResponse: { statuses: [0, 200] },
            expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
          },
        },
      ],
    },
  })

export default defineConfig({
  plugins: [react(), audioManifestPlugin(), pwaPlugin()],
  build: {
    // three.js alone is ~630 kB minified (~160 kB gzipped) and can't be split further;
    // the warning still fires if our own code grows past this
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      // second page: the standalone UI-audio prototype, so it ships at
      // /prototypes/ui-audio/index.html instead of existing only on the dev server
      input: {
        main: 'index.html',
        uiAudio: 'prototypes/ui-audio/index.html',
      },
      output: {
        // three.js in a file of its own: it rarely changes, so after an update returning
        // visitors keep it cached and only download the app code that did change
        manualChunks: (id) => (id.includes('/node_modules/three/') ? 'three' : undefined),
      },
    },
  },
})
