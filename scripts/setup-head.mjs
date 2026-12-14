// Manual diagnostic. Unlike npm run dev, this should fail on missing or corrupt assets.
import { installHeadAssets } from './head-assets.mjs'

await installHeadAssets()
console.log('Verified six local MediaPipe Face Landmarker assets for Vite development.')
