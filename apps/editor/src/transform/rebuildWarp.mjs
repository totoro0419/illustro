// Run with Zig 0.13 from this directory after changing warp.c. Embedding
// keeps both worker entry points self-contained, including when offline.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';

const flags=['--no-entry','--export=input','--export=output','--export=params',
  '--export=warp','--export=init','-z','stack-size=16384','--strip-all',
  '--initial-memory=0x150000','--max-memory=0x150000'];
const bytes=execFileSync(process.env.ZIG??'zig',['cc','-target','wasm32-freestanding',
  '-O3','-ffp-contract=off','-mnontrapping-fptoint','-nostdlib','-fno-builtin',
  '-Wl,'+flags.join(','),'-o','-','warp.c'],{stdio:['ignore','pipe','inherit']});
if(!WebAssembly.validate(bytes))throw Error('Invalid transform kernel');
writeFileSync('warpKernel.ts',"// Generated from warp.c using rebuildWarp.mjs.\nexport const warpKernel='"+bytes.toString('base64')+"';\n");
