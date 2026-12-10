// Isolated frontend for validating changes while the 30-minute test runs on the primary stack.
import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../web/',import.meta.url));
const s=await createServer({root,configFile:root+'vite.config.ts',server:{port:4312,host:'127.0.0.1',strictPort:true,proxy:{'/socket.io':{target:'http://127.0.0.1:4313',ws:true}}}});
await s.listen();s.printUrls();
