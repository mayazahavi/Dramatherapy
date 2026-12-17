import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
const local=(p:string)=>fileURLToPath(new URL(p,import.meta.url));
const apiPort = Number(process.env.STAGE_DEV_API_PORT) || 4311;
export default defineConfig({
  ...(process.env.STAGE_TRIAL === 'yes' ? { cacheDir: local('../node_modules/.vite-managed') } : {}),
  define: { 'import.meta.env.RENDER_TRIAL': JSON.stringify(process.env.STAGE_RENDER === 'yes') },
  // Avoid a Vite reload when the first encrypted call starts.
  optimizeDeps:{include:['livekit-client/e2ee-worker']},
  server:{
    host:'127.0.0.1',port:4310,strictPort:true,
    ...(process.env.STAGE_TRIAL === 'yes' ? { hmr: false, watch: null } : {}),
    proxy:{'/socket.io':{target:`http://127.0.0.1:${apiPort}`,ws:true}},
    fs:{strict:true,allow:['.','../media','../node_modules'].map(local),
      deny:['**/.env*','**/*.pem','**/*.crt','**/*.key','**/.local/**','**/.git/**','**/database/**','**/server/**','**/media/server.*','**/*.map']}
  },
  build:{copyPublicDir:false,sourcemap:false,chunkSizeWarningLimit:1000}
});
