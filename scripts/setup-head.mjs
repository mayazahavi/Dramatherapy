// Manual diagnostic. Unlike npm run dev, this should fail on missing or corrupt assets.
import { installHeadAssets } from './head-assets.mjs'

await installHeadAssets()
await installHeadAssets({ handOnly: true })
console.log('Verified local MediaPipe face and hand trials for Vite development.')
