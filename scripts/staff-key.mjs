import { privateValue } from "./local.mjs";
console.log(privateValue(process.argv.includes("--second")?"staff-key-2":"staff-key",32));
