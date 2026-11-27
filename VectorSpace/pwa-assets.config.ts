import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// The install icons come from the VectorSpace logo kit. To regenerate them from public/icon.svg, run `npx pwa-assets-generator`
// after changing the SVG and commit the PNGs it writes next to it.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#FFC94D' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#FFC94D' } },
  },
  images: ['public/icon.svg'],
})
