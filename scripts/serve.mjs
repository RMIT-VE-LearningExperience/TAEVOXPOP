import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../dist');
const types={'.mp4':'video/mp4','.jpg':'image/jpeg','.html':'text/html; charset=utf-8','.json':'application/json','.mp3':'audio/mpeg','.txt':'text/plain; charset=utf-8','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
const server=http.createServer((req,res)=>{
  let file;try{file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));}catch(_){res.writeHead(400).end();return;}
  if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  if(file===root)file=path.join(root,'index.html');
  const rel=path.relative(root,file);
  if(rel.split(path.sep).some(p=>p.startsWith('.'))||['node_modules','scripts','tests','src'].includes(rel.split(path.sep)[0])||rel==='review-links.private.json'){res.writeHead(403).end();return;}
  fs.stat(file,(error,stat)=>{
    if(error||!stat.isFile()){res.writeHead(404).end('Not found');return;}
    const headers={'Content-Type':types[path.extname(file)]||'application/octet-stream','Accept-Ranges':'bytes'};
    const match=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    let start=0,end=stat.size-1,status=200;
    if(match){start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),end):end;status=206;if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+stat.size}).end();return;}headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;}
    headers['Content-Length']=end-start+1;res.writeHead(status,headers);
    if(req.method==='HEAD')res.end();else fs.createReadStream(file,{start,end}).pipe(res);
  });
});
const port=Number(process.env.PORT||4173);server.listen(port,'127.0.0.1',()=>console.log(`TAE reviewer: http://127.0.0.1:${port}`));
