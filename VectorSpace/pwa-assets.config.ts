import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Generates the install icons from public/icon.svg: run `npx pwa-assets-generator`
// after changing the SVG and commit the PNGs it writes next to it.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#0b1118' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#0b1118' } },
  },
  images: ['public/icon.svg'],
})
