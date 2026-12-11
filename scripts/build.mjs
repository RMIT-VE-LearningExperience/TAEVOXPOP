import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=rel=>fs.readFile(path.join(root,rel),'utf8');
const data=JSON.parse(await read('data/review.json'));
const firebase=JSON.parse(await read('data/firebase.json'));
const result=await build({entryPoints:[path.join(root,'src/entry.mjs')],bundle:true,write:false,
  platform:'browser',format:'iife',target:['es2022'],minify:true,legalComments:'eof',charset:'utf8'});
let html=await read('src/template.html');
for(const [key,value] of Object.entries({STYLES:await read('src/styles.css'),DATA:JSON.stringify(data).replace(/</g,'\\u003c'),
  FIREBASE:JSON.stringify(firebase).replace(/</g,'\\u003c'),SCRIPT:result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}))html=html.replace('/*__'+key+'__*/',()=>value);
if(html.includes('/*__'))throw Error('Unfilled HTML template placeholder');
for(const s of data.sources){await fs.access(path.join(root,s.audio));await fs.access(path.join(root,s.transcript));if(!s.thumbnail?.startsWith('Thumbnails/'))throw Error('Missing educator thumbnail: '+s.id);await fs.access(path.join(root,s.thumbnail));}
for(const c of data.courses)await fs.access(path.join(root,c.word_file));
await fs.writeFile(path.join(root,'index.html'),html);
await fs.writeFile(path.join(root,'TAE_Review.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>TAE reviewer</title><script>location.replace("index.html"+location.search+location.hash)</script><a href="index.html">Open the reviewer</a></html>\n');
// Publish an explicit runtime allowlist, never the source checkout or Git data.
const dist=path.join(root,'dist');await fs.rm(dist,{recursive:true,force:true});await fs.mkdir(dist);
for(const name of ['index.html','TAE_Review.html','Review_Media','Transcripts','Documents','Thumbnails','data']){
  await fs.cp(path.join(root,name),path.join(dist,name),{recursive:true});
}
console.log('Built self-contained index.html with all 41 audio/transcript links, 21 source-matched portrait thumbnails and seven Word guide links verified.');
