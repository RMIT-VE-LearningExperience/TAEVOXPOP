export function mergeChoices(local,remote,pending=new Set(),readOnly=false){
  const merged=Object.assign(Object.create(null),remote||{});
  if(!readOnly)for(const [id,r] of Object.entries(local||{})){
    if(pending.has(id)||!merged[id]||Date.parse(r.updated_at)>Date.parse(merged[id].updated_at))merged[id]=r;
  }
  return merged;
}
export function counts(answers,choices,course=null){
  const total={keep:0,maybe:0,'leave-out':0,unreviewed:0};
  for(const a of answers){if(course&&a.course!==course)continue;const decision=choices[a.id]?.decision||'unreviewed';if(decision in total)total[decision]++;}
  return total;
}
export class SaveQueue{
  constructor(send,onStatus=()=>{}){this.send=send;this.onStatus=onStatus;this.pending=new Map();this.running=null;}
  enqueue(id,value){this.pending.set(id,value);this.onStatus('Waiting to sync');}
  async flush(){
    if(this.running)return this.running;
    if(!this.pending.size){this.onStatus('Saved to shared review');return;}
    const work=(async()=>{
      try{
        while(this.pending.size){
          const batch=new Map(this.pending);this.onStatus('Saving shared review…');
          await this.send(Object.fromEntries(batch));
          for(const [id,value] of batch)if(this.pending.get(id)===value)this.pending.delete(id);
        }
        this.onStatus('Saved to shared review');
      }catch(error){this.onStatus('Waiting to sync · browser backup kept');throw error;}
    })();
    this.running=work;
    try{await work;}finally{if(this.running===work)this.running=null;}
  }
}
if(typeof window!=='undefined')window.TAEShared={mergeChoices,counts,SaveQueue};
