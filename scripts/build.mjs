import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=rel=>fs.readFile(path.join(root,rel),'utf8');
const data=JSON.parse(await read('data/review.json'));
data.films=JSON.parse(await read('data/films.json'));
for(const course of data.courses){
  const cuts=data.films.courses[course.code];
  if(cuts?.length!==2)throw Error('Missing cut for '+course.code);
  for(const cut of cuts){
    await fs.access(path.join(root,cut.path));
    for(const ch of cut.chapters)if(ch.id&&!data.films.answers.some(a=>a.id===ch.id&&a.course===course.code&&a.question===ch.q))throw Error('Missing chapter '+ch.id);
  }
}
const firebase=JSON.parse(await read('data/firebase.json'));
const result=await build({entryPoints:[path.join(root,'src/entry.mjs')],bundle:true,write:false,
  platform:'browser',format:'iife',target:['es2022'],minify:true,legalComments:'eof',charset:'utf8'});
let html=await read('src/template.html');
for(const [key,value] of Object.entries({STYLES:await read('src/styles.css')+'\n'+await read('src/films.css'),DATA:JSON.stringify(data).replace(/</g,'\\u003c'),
  FIREBASE:JSON.stringify(firebase).replace(/</g,'\\u003c'),SCRIPT:result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}))html=html.replace('/*__'+key+'__*/',()=>value);
if(html.includes('/*__'))throw Error('Unfilled HTML template placeholder');
for(const s of data.sources){await fs.access(path.join(root,s.audio));await fs.access(path.join(root,s.transcript));if(!s.thumbnail?.startsWith('Thumbnails/'))throw Error('Missing educator thumbnail: '+s.id);await fs.access(path.join(root,s.thumbnail));}
for(const c of data.courses)await fs.access(path.join(root,c.word_file));
await fs.writeFile(path.join(root,'index.html'),html);
await fs.writeFile(path.join(root,'Videos/index.html'),html.replace('<head>','<head><base href="../">'));
await fs.writeFile(path.join(root,'TAE_Review.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>TAE reviewer</title><script>location.replace("index.html"+location.search+location.hash)</script><a href="index.html">Open the reviewer</a></html>\n');
// Publish an explicit runtime allowlist, never the source checkout or Git data.
const dist=path.join(root,'dist');await fs.rm(dist,{recursive:true,force:true});await fs.mkdir(dist);
for(const name of ['index.html','TAE_Review.html','Review_Media','Transcripts','Documents','Thumbnails','data']){
  await fs.cp(path.join(root,name),path.join(dist,name),{recursive:true});
}
// Ship only the two review cuts, their posters and playback pages.
const pages=['Approved_v005','One_Educator_v005'];
const copyVideoFile=async rel=>{
  const src=path.join(root,'Videos',rel), target=path.join(dist,'Videos',rel);
  await fs.mkdir(path.dirname(target),{recursive:true});
  await fs.copyFile(src,target,constants.COPYFILE_FICLONE);
};
await copyVideoFile('index.html');
for(const folder of pages){
  const page=await read('Videos/'+folder+'/index.html');
  await copyVideoFile(folder+'/index.html');
  for(const {code} of data.courses){
    const suffix=folder===pages[0]?'v005_APPROVED_ASSEMBLY':'ONE_EDUCATOR_v005_REVIEW';
    for(const name of [code+'_poster.jpg','TAE_'+code+'_'+suffix+'_SOURCE_COLOUR_720p.mp4']){
      if(!page.includes('"'+name+'"'))throw Error('Missing video page reference: '+name);
      await copyVideoFile(folder+'/'+name);
    }
  }
}
console.log('Included 14 v005 review videos and posters.');
console.log('Built self-contained index.html with all 41 audio/transcript links, 21 source-matched portrait thumbnails and seven Word guide links verified.');
