// Optional development step only. Run "node rebuild.mjs" from this folder
// with Clang + LLD 19 installed after editing spray.c, wash.c or rows.h.
// The application and offline workers import the same embedded module without a fetch.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';

const flags=['--no-entry','--export=source','--export=present','--export=row',
  '--export=paint','--export=paper','--export=strand','--export=carried','--export=configure','--export=draw',
  '--export=pool','--export=wet','--export=wash',
  '--export=prepare','--export=blur','-z','stack-size=16384','--strip-all',
  '--initial-memory=720896','--max-memory=720896'];
const bytes=execFileSync(process.env.CLANG??'clang',['--target=wasm32','-O3','-ffp-contract=off',
  '-msimd128','-mnontrapping-fptoint','-nostdlib','-fno-builtin','-Wl,'+flags.join(','),'-o','-','spray.c','wash.c']);
if(!WebAssembly.validate(bytes))throw Error('Invalid wet brush kernel');
writeFileSync('kernel.ts',"// Generated from spray.c and wash.c using rebuild.mjs.\nexport const kernel='"+bytes.toString('base64')+"';\n");
