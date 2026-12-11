import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,signInAnonymously,setPersistence,browserLocalPersistence,inMemoryPersistence,deleteUser} from 'firebase/auth';
import {getFirestore,doc,getDoc,setDoc,updateDoc,onSnapshot,runTransaction,serverTimestamp,deleteDoc,terminate} from 'firebase/firestore';

export function createClient(config,options={}){
  const app=initializeApp(config,options.name||'tae-review'),auth=getAuth(app),db=getFirestore(app);
  let current=null,uid=null,readOnly=false,unsubscribe=null;
  async function login(){
    if(uid)return uid;
    await setPersistence(auth,typeof window==='undefined'?inMemoryPersistence:browserLocalPersistence);
    uid=(auth.currentUser||(await signInAnonymously(auth)).user).uid;return uid;
  }
  async function create(meta,id=globalThis.crypto.randomUUID()){
    await login();
    await setDoc(doc(db,'reviews',id),{schemaVersion:1,creatorUid:uid,writerUid:null,
      reviewer:meta.reviewer||'Rebecca',catalogueId:meta.catalogueId,projectSha256:meta.projectSha256,
      status:'in-progress',choices:{},customPassages:[],createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
    return id;
  }
  async function connect(id,mode,onUpdate,onStatus=()=>{}){
    unsubscribe?.();unsubscribe=null;
    await login();current=doc(db,'reviews',id);
    const snap=await getDoc(current);if(!snap.exists())throw Error('This shared review link was not found.');
    let value=snap.data();readOnly=mode==='dashboard'||mode==='preview';
    if(!readOnly&&value.writerUid===null){
      await runTransaction(db,async transaction=>{
        const existing=(await transaction.get(current)).data();
        if(existing.writerUid===null)transaction.update(current,{writerUid:uid,updatedAt:serverTimestamp()});
      });
      value=(await getDoc(current)).data();
    }
    if(!readOnly&&value.writerUid!==uid&&value.creatorUid!==uid){readOnly=true;onStatus('View only · this review is active in another browser');}
    unsubscribe=onSnapshot(current,{includeMetadataChanges:true},s=>{
      if(s.exists())onUpdate(s.data(),{readOnly,fromCache:s.metadata.fromCache,pending:s.metadata.hasPendingWrites});
    },error=>onStatus('Shared connection unavailable · '+error.code));
    return {readOnly,uid,value};
  }
  async function save(choices,customPassages,reviewer){
    if(!current||readOnly)throw Error('This is a view-only review link.');
    const patch={customPassages,reviewer,status:'in-progress',finishedAt:null,updatedAt:serverTimestamp()};
    // An empty map in a Firestore merge clears that map. A name-only update
    // must therefore omit choices entirely, preserving all recorded decisions.
    if(Object.keys(choices).length)patch.choices=choices;
    await setDoc(current,patch,{merge:true});
  }
  async function finish(){
    if(!current||readOnly)throw Error('This is a view-only review link.');
    await updateDoc(current,{status:'completed',finishedAt:serverTimestamp(),updatedAt:serverTimestamp()});
  }
  async function remove(id){await login();await deleteDoc(doc(db,'reviews',id));}
  async function close(removeIdentity=false){unsubscribe?.();if(removeIdentity&&auth.currentUser)await deleteUser(auth.currentUser);await terminate(db);await deleteApp(app);}
  return {create,connect,save,finish,remove,close,get readOnly(){return readOnly;},get uid(){return uid;}};
}
if(typeof window!=='undefined')window.TAECloud={createClient};
