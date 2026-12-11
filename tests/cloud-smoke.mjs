// Explicit integration check against the dedicated project. Test review removed.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createClient} from '../src/cloud.mjs';
import {getApp} from 'firebase/app';
import {getFirestore,doc,updateDoc,serverTimestamp,getDocs,collection} from 'firebase/firestore';
const config=JSON.parse(await fs.readFile(new URL('../data/firebase.json',import.meta.url)));
const owner=createClient(config,{name:'smoke-owner-'+Date.now()});
const writer=createClient(config,{name:'smoke-writer-'+Date.now()});
const viewerName='smoke-viewer-'+Date.now();const viewer=createClient(config,{name:viewerName});
let id;
try{
  id=await owner.create({reviewer:'Integration test',catalogueId:'test',projectSha256:'test'});
  const updates=[];
  await viewer.connect(id,'dashboard',value=>updates.push(value));
  await writer.connect(id,'reviewer',()=>{});
  const r={decision:'keep',notes:'Shared decision capture integration test',updated_at:new Date().toISOString(),
    source_ref:{teacher:'Test educator',course:'VET',question:1,source:'test.mov',source_in:1,source_out:2}};
  await writer.save({TEST:r},[],'Integration test');
  const waitUntil=async fn=>{const end=Date.now()+15000;while(!fn()){if(Date.now()>end)throw Error('Timed out waiting for remote update');await new Promise(r=>setTimeout(r,100));}};
  await waitUntil(()=>updates.some(v=>v.choices?.TEST?.decision==='keep'));
  assert.equal(updates.at(-1).choices.TEST.notes,r.notes);
  assert.equal(updates.at(-1).choices.TEST.source_ref.source_in,1);
  await writer.save({},[],'Renamed reviewer');
  await waitUntil(()=>updates.some(v=>v.reviewer==='Renamed reviewer'));
  assert.equal(updates.at(-1).choices.TEST.decision,'keep','Name-only updates must never clear decisions');
  await assert.rejects(viewer.save({TEST:{...r,decision:'leave-out'}},[],'Other person'));
  const viewerDb=getFirestore(getApp(viewerName));
  await assert.rejects(updateDoc(doc(viewerDb,'reviews',id),{reviewer:'Unauthorised edit',updatedAt:serverTimestamp()}),e=>e.code==='permission-denied');
  await assert.rejects(getDocs(collection(viewerDb,'reviews')),e=>e.code==='permission-denied');
  // A second anonymous reviewer must not be able to take over the writer role.
  const stranger=createClient(config,{name:'smoke-stranger-'+Date.now()});
  try{assert.equal((await stranger.connect(id,'reviewer',()=>{})).readOnly,true);await assert.rejects(stranger.save({},[],'stranger'));}finally{await stranger.close(true);}
  await writer.finish();await waitUntil(()=>updates.some(v=>v.status==='completed'));
  console.log('PASS: real anonymous sign-in, reviewer write, separate live viewer, notes and source metadata, name-only updates preserve decisions, server-side write/list protection, writer lock and completed status.');
}finally{
  if(id)await owner.remove(id);
  await writer.close(true);await viewer.close(true);await owner.close(true);
}
