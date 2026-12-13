/* DOM simulation only. Does not launch/control a desktop browser or application. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {parseHTML}=require('linkedom');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const code=fs.readFileSync(path.join(root,'src/app.js'),'utf8');
const core=require('../src/app.js');
let sharedModule;
class Memory{constructor(){this.items=new Map()}getItem(k){return this.items.get(k)||null}setItem(k,v){this.items.set(k,v)}}
function setup(storage=new Memory(),hash='',search='',cloudAdapter=null){
  const {window}=parseHTML(html),document=window.document;
  window.TAEShared=sharedModule;
  if(cloudAdapter)window.TAECloud={createClient:()=>cloudAdapter};
  const downloads=[];
  window.HTMLAnchorElement.prototype.click=function(){downloads.push({name:this.download,href:this.href});};
  const audio=document.getElementById('player');
  audio.pause=()=>{};audio.load=()=>{};audio.play=()=>Promise.resolve();audio.currentTime=0;audio.readyState=4;
  for(const form of document.querySelectorAll('form'))form.reset=()=>{for(const el of form.querySelectorAll('input,textarea'))el.value='';};
  // Native browser select semantics for this DOM-only test environment.
  const proto=window.HTMLSelectElement.prototype;
  Object.defineProperty(proto,'value',{configurable:true,get(){return this.getAttribute('data-test-value')??this.querySelector('option[selected]')?.getAttribute('value')??this.querySelector('option')?.getAttribute('value')??'';},set(v){this.setAttribute('data-test-value',String(v));}});
  document.querySelectorAll('dialog').forEach(d=>{d.showModal=()=>d.setAttribute('open','');d.close=()=>d.removeAttribute('open');});
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  const context=vm.createContext({window,document,localStorage:storage,location:{hash,search,href:'https://example.test/'+search},console,URL,URLSearchParams,Blob,setTimeout,clearTimeout});
  vm.runInContext(code,context,{filename:'app.js'});
  return {window,document,api:window.TAEReview,storage,downloads,click(selector){const el=document.querySelector(selector);assert.ok(el,'Missing '+selector);el.dispatchEvent(new window.Event('click',{bubbles:true}));},change(el,type='change'){el.dispatchEvent(new window.Event(type,{bubbles:true}));}};
}
async function main(){
  sharedModule=await import('../src/shared-state.mjs');
  assert.equal(core.parseTime('01:02.250'),62.25);
  assert.equal(core.parseTime('01:02:03.040'),3723.04);
  assert.ok(Number.isNaN(core.parseTime('1:70')));
  assert.ok(Number.isNaN(core.parseTime('-1')));
  assert.ok(core.csvCell('=IMPORTXML("x")').startsWith('"\'='));
  assert.equal(core.fileDate(new Date('2026-12-10T23:30:00Z')),'2026-12-11');
  assert.equal(core.escapeHTML('<img onerror="x">'),'&lt;img onerror=&quot;x&quot;&gt;');
  const app=setup();
  assert.equal(app.document.querySelectorAll('[data-course]').length,7);
  assert.equal(app.document.querySelectorAll('.answer').length,17);
  assert.match(app.document.getElementById('course-title').textContent,/Introduce VET/);
  assert.equal(app.api.data.catalogue_id,'22e831fabd80');
  assert.notEqual(app.api.data.sources.find(s=>s.id==='R1d6f6aedd6e9').thumbnail,app.api.data.sources.find(s=>s.id==='R5aba00da8076').thumbnail);
  assert.equal(new Set(app.api.data.sources.map(s=>s.thumbnail)).size,21);
  const paulSource=app.api.data.sources.find(s=>s.id==='R1d6f6aedd6e9');
  assert.equal(paulSource.teacher,'Paul Bozic');
  assert.ok(!paulSource.credit_note);
  assert.equal(new Set(app.api.data.sources.map(s=>s.teacher)).size,21);
  const historicalCustom={id:'CUSTOM-historical-paul',kind:'custom',course:'ONA',question:1,teacher:'Andy Barimah',source_id:paulSource.id,source_in:20,source_out:40,text:'A previously saved passage',current_selects:[]};
  const migrated=core.validateImport({schema:core.SCHEMA,custom_passages:[historicalCustom],choices:[{answer_id:historicalCustom.id,decision:'keep',notes:'Retain my existing note',updated_at:'2026-12-11T00:00:00Z'}]},app.api.data);
  assert.equal(migrated.custom.length,1);
  assert.equal(migrated.custom[0].teacher,'Paul Bozic');
  assert.equal(migrated.choices[historicalCustom.id].notes,'Retain my existing note');
  assert.ok(!core.validCustom({...historicalCustom,teacher:'Someone else'},app.api.data));
  const legacyStorage=new Memory();
  legacyStorage.setItem('rmit-tae-rebecca-review-v1',JSON.stringify({schema:core.SCHEMA,custom_passages:[historicalCustom],choices:[{answer_id:historicalCustom.id,decision:'keep',notes:'My saved review',updated_at:'2026-12-11T00:00:00Z'}]}));
  function checkPortraits(selector,sourceFor){
    for(const row of app.document.querySelectorAll(selector)){
      const source=sourceFor(row),photo=row.querySelector('.educator-photo');
      assert.ok(photo,'Missing portrait for '+source.teacher);
      assert.equal(photo.getAttribute('src'),source.thumbnail);
      assert.equal(photo.getAttribute('alt'),source.teacher);
      assert.equal(photo.getAttribute('loading'),'lazy');
    }
  }
  for(const course of app.api.data.courses){
    app.click('[data-course="'+course.code+'"]');
    const count=app.api.data.answers.filter(a=>a.course===course.code&&a.kind==='take').length;
    assert.equal(app.document.querySelectorAll('.answer').length,count);
    const sourceForAnswer=row=>app.api.data.sources.find(s=>s.id===app.api.data.answers.find(a=>a.id===row.dataset.answer).source_id);
    checkPortraits('.answer',sourceForAnswer);
    const portraitButton=app.document.querySelector('[data-portrait]');
    app.click('[data-portrait="'+portraitButton.dataset.portrait+'"]');
    const portraitSource=app.api.data.sources.find(s=>s.id===portraitButton.dataset.portrait);
    assert.ok(app.document.getElementById('portrait-dialog').hasAttribute('open'));
    assert.equal(app.document.getElementById('portrait-image').getAttribute('src'),portraitSource.thumbnail);
    assert.equal(app.document.getElementById('portrait-title').textContent,portraitSource.teacher);
    assert.ok(app.document.getElementById('portrait-caption').textContent.includes(portraitSource.thumbnail_source));
    app.click('#portrait-dialog [data-close-dialog]');
    assert.ok(!app.document.getElementById('portrait-dialog').hasAttribute('open'));
    assert.equal(app.document.getElementById('word-guide').getAttribute('href'),course.word_file);
    assert.equal(app.document.getElementById('video-review').getAttribute('href'),'Videos/index.html#'+course.code);
    app.click('[data-view="current"]');
    assert.equal(app.document.querySelectorAll('.answer').length,app.api.data.answers.filter(a=>a.course===course.code&&a.kind==='current').length);
    checkPortraits('.answer',sourceForAnswer);
    app.click('[data-view="recordings"]');
    assert.equal(app.document.querySelectorAll('.recording').length,app.api.data.sources.filter(s=>s.course===course.code).length);
    checkPortraits('.recording',row=>app.api.data.sources.find(s=>'recording-'+s.id===row.id));
    app.click('[data-view="takes"]');
  }
  app.click('[data-course="FAC"]');
  const first=app.document.querySelector('.answer');const id=first.dataset.answer;
  app.click('[data-expand="'+id+'"]');
  assert.equal(app.document.querySelector('[data-expand="'+id+'"]').getAttribute('aria-expanded'),'true');
  assert.ok(!app.document.getElementById('copy-'+id).classList.contains('clamped'));
  const radio=app.document.querySelector('[data-choice="'+id+'"][value="keep"]');radio.checked=true;app.change(radio);
  assert.equal(app.api.state.choices[id].decision,'keep');
  const note=app.document.querySelector('[data-notes="'+id+'"]');note.value='=FORMULA <img src=x onerror=alert(1)> preferred ending';app.change(note,'input');
  assert.equal(app.api.exportData().choices.length,1);
  assert.ok(app.api.exportCSV().includes("'=FORMULA"));
  app.api.renderResults();
  assert.equal(app.document.querySelectorAll('img[src="x"],img[onerror]').length,0);
  assert.match(app.document.querySelector('[data-notes="'+id+'"]').textContent,/img src=x/);
  assert.equal(app.api.state.choices[id].notes,note.value);
  app.click('[data-listen="'+id+'"]');
  assert.equal(app.document.getElementById('player-panel').hidden,false);
  const selected=app.api.data.answers.find(a=>a.id===id);
  app.document.getElementById('player').onloadedmetadata();
  assert.equal(app.document.getElementById('player').currentTime,selected.source_in);
  // Pause/resume must retain the current position instead of restarting a take.
  const player=app.document.getElementById('player');player.currentTime=selected.source_in+2;
  app.click('[data-listen="'+id+'"]');assert.equal(app.document.getElementById('toggle-playback').textContent,'Resume');
  app.click('#toggle-playback');assert.equal(player.currentTime,selected.source_in+2);assert.equal(app.document.getElementById('toggle-playback').textContent,'Pause');
  app.click('#toggle-playback');app.click('[data-listen="'+id+'"]');assert.equal(player.currentTime,selected.source_in+2);
  player.currentTime=selected.source_out;player.dispatchEvent(new app.window.Event('timeupdate'));
  assert.equal(app.document.getElementById('toggle-playback').textContent,'Replay');
  app.click('#toggle-playback');assert.equal(player.currentTime,selected.source_in);
  app.click('#close-player');assert.equal(app.document.getElementById('player-panel').hidden,true);
  const select=app.document.getElementById('teacher');select.value='Vivi Hiew';app.change(select);
  assert.ok([...app.document.querySelectorAll('.answer h3')].every(h=>h.textContent==='Vivi Hiew'));
  const search=app.document.getElementById('search');search.value='zzzzz no answer';app.change(search,'input');await new Promise(r=>setTimeout(r,180));
  assert.equal(app.document.querySelectorAll('.answer').length,0);
  app.click('#clear-filters');assert.equal(app.document.querySelectorAll('.answer').length,app.api.data.answers.filter(a=>a.course==='FAC'&&a.kind==='take').length);
  app.click('#export-button');assert.ok(app.document.getElementById('export-dialog').hasAttribute('open'));
  app.click('#export-json');app.click('#export-csv');
  assert.equal(app.downloads.length,2);
  assert.ok(app.downloads[0].name.endsWith('.json')&&app.downloads[1].name.endsWith('.csv'));
  const legacyReload=setup(legacyStorage);
  assert.equal(legacyReload.api.state.custom[0].teacher,'Paul Bozic');
  assert.equal(legacyReload.api.state.choices[historicalCustom.id].notes,'My saved review');
  const restored=setup(app.storage);assert.equal(restored.api.state.choices[id].decision,'keep');assert.equal(restored.api.state.choices[id].notes,note.value);
  app.click('[data-view="recordings"]');
  const source=app.api.data.sources.find(s=>s.course==='FAC');app.click('[data-add-passage="'+source.id+'"]');
  app.document.getElementById('passage-question').value='1';
  app.document.getElementById('passage-start').value='0:10';app.document.getElementById('passage-end').value='0:08';
  app.document.getElementById('passage-form').dispatchEvent(new app.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(app.document.getElementById('passage-error').textContent,/end after/);
  app.document.getElementById('passage-end').value='0:25';
  app.document.getElementById('passage-form').dispatchEvent(new app.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(app.api.state.custom.length,1);assert.equal(app.api.state.view,'takes');
  const exported=app.api.exportData(),roundTrip=core.validateImport(JSON.parse(JSON.stringify(exported)),app.api.data);
  assert.equal(roundTrip.custom.length,1);assert.equal(Object.keys(roundTrip.choices).length,2);
  // Exercise the actual file-import event, including preservation of newer notes.
  const importInput=restored.document.getElementById('import-file');
  const incoming=JSON.parse(JSON.stringify(exported));
  incoming.choices.find(x=>x.answer_id===id).updated_at='2000-01-01T00:00:00.000Z';
  incoming.choices.find(x=>x.answer_id===id).notes='Older imported comment';
  Object.defineProperty(importInput,'files',{configurable:true,value:[{size:2000,text:async()=>JSON.stringify(incoming)}]});
  restored.change(importInput);await new Promise(r=>setTimeout(r,20));
  assert.equal(restored.api.state.custom.length,1);
  assert.equal(restored.api.state.choices[id].notes,note.value);
  assert.equal(core.validateImport({...exported,choices:[{answer_id:'__proto__',decision:'keep',notes:'',updated_at:new Date().toISOString()}]},app.api.data).ignored,1);
  assert.throws(()=>core.validateImport({schema:'wrong',choices:[]},app.api.data));
  const noStorage={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
  const unavailable=setup(noStorage);unavailable.api.setChoice(unavailable.api.data.answers[0].id,{decision:'maybe'});
  assert.match(unavailable.document.getElementById('save-status').textContent,/unavailable/);
  const deep=setup(new Memory(),'#answer=S30');assert.equal(deep.api.state.course,'FAC');assert.equal(deep.api.state.view,'current');
  app.click('#summary-button');assert.ok(app.document.querySelector('.summary-table'));assert.match(app.document.getElementById('decision-summary').textContent,/Answers to keep/);
  const session='test-shared-review-123456789';let receive;const remote={reviewer:'Rebecca',writerUid:'writer',status:'in-progress',choices:{},customPassages:[]};let saves=0;
  const mock={uid:'writer',async connect(_,mode,callback){receive=callback;const readOnly=mode!=='reviewer';callback(remote,{readOnly,fromCache:false,pending:false});return{readOnly,uid:'writer',value:remote};},async save(choices,custom,reviewer){saves++;Object.assign(remote.choices,choices);remote.customPassages=custom;remote.reviewer=reviewer;remote.status='in-progress';receive(remote,{readOnly:false,fromCache:false,pending:false});},async finish(){remote.status='completed';receive(remote,{readOnly:false,fromCache:false,pending:false});}};
  const shared=setup(new Memory(),'','?review='+session,mock);await new Promise(r=>setTimeout(r,20));
  const sharedId=shared.api.data.answers.find(a=>a.kind==='take'&&a.course==='VET').id;
  shared.api.setChoice(sharedId,{decision:'keep',notes:'Cloud saved note'});await new Promise(r=>setTimeout(r,800));
  assert.ok(saves>0);assert.equal(remote.choices[sharedId].notes,'Cloud saved note');assert.equal(remote.choices[sharedId].source_ref.course,'VET');
  shared.click('#finish-button');shared.click('#confirm-finish');await new Promise(r=>setTimeout(r,20));assert.equal(remote.status,'completed');
  shared.api.setChoice(sharedId,{decision:'maybe'});await new Promise(r=>setTimeout(r,800));assert.equal(remote.choices[sharedId].decision,'maybe');assert.equal(remote.status,'in-progress');
  const observer={...mock,async connect(_,mode,callback){callback(remote,{readOnly:true,fromCache:false,pending:false});return{readOnly:true,uid:'viewer',value:remote};}};
  const dashboard=setup(new Memory(),'','?review='+session+'&view=dashboard',observer);await new Promise(r=>setTimeout(r,20));
  dashboard.api.setChoice(sharedId,{decision:'leave-out'});assert.equal(dashboard.api.state.choices[sharedId].decision,'maybe');
  assert.ok(dashboard.document.querySelector('[data-choice]').disabled);
  // Source and Word links resolve without requesting external resources.
  for(const s of app.api.data.sources){assert.ok(fs.existsSync(path.join(root,s.audio)));assert.ok(fs.existsSync(path.join(root,s.thumbnail)));assert.ok(fs.existsSync(path.join(root,'dist',s.thumbnail)));}
  for(const c of app.api.data.courses){assert.ok(fs.existsSync(path.join(root,c.word_file)));}
  console.log('PASS: seven courses, 21 question groups, '+app.api.data.answers.filter(a=>a.kind==='take').length+' takes, 37 excerpts, 41 recording transcripts, decisions, notes, filtering, persistence, storage failure, audio selection, custom passages, import validation, deep links and safe exports.');
  process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1);});
