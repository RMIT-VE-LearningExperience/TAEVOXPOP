import fs from 'node:fs/promises';
import {createClient} from '../src/cloud.mjs';
const config=JSON.parse(await fs.readFile(new URL('../data/firebase.json',import.meta.url)));
const data=JSON.parse(await fs.readFile(new URL('../data/review.json',import.meta.url)));
const client=createClient(config,{name:'review-initialisation-'+Date.now()});
try{
  const id=await client.create({reviewer:'Rebecca',catalogueId:data.catalogue_id,projectSha256:data.project_sha256});
  const base='https://taevoxpop-rmit.web.app/';
  const result={reviewer:base+'?review='+id,dashboard:base+'?review='+id+'&view=dashboard',createdAt:new Date().toISOString()};
  await fs.writeFile(new URL('../review-links.private.json',import.meta.url),JSON.stringify(result,null,2)+'\n',{mode:0o600});
  console.log('Created Rebecca’s shared review. Links saved to the ignored review-links.private.json file.');
}finally{await client.close();}
