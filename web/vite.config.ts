import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
const local=(p:string)=>fileURLToPath(new URL(p,import.meta.url));
export default defineConfig({
  server:{
    host:'127.0.0.1',port:4310,strictPort:true,
    proxy:{'/socket.io':{target:'http://127.0.0.1:4311',ws:true}},
    fs:{strict:true,allow:['.','../media','../node_modules'].map(local),
      deny:['**/.env*','**/*.pem','**/*.crt','**/*.key','**/.local/**','**/.git/**','**/database/**','**/server/**','**/media/server.*','**/*.map']}
  },
  build:{sourcemap:false,chunkSizeWarningLimit:1000}
});
