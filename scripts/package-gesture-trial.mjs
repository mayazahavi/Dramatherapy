// Vite's copyPublicDir stays disabled. Ship only the verified assets for the team trial.
import { fileURLToPath } from 'node:url'
import { installHeadAssets } from './head-assets.mjs'

if (process.env.STAGE_RENDER === 'yes') {
  const target = fileURLToPath(new URL('../web/dist/gesture-trial/', import.meta.url))
  await installHeadAssets({ target })
  await installHeadAssets({ target, handOnly: true })
  console.log('Packaged verified MediaPipe face, hand and WASM assets for Render.')
}
