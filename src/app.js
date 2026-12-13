(function () {
  'use strict';
  const SCHEMA = 'tae-review-decisions-v1';
  const STORAGE = 'rmit-tae-rebecca-review-v1';
  const params=new URLSearchParams(typeof location==='undefined'?'':location.search||'');
  const reviewId=/^[a-zA-Z0-9_-]{20,80}$/.test(params.get('review')||'')?params.get('review'):null;
  const dashboard=params.get('view')==='dashboard';
  const storageKey=STORAGE+(reviewId?':'+reviewId:'');
  const DECISIONS = ['unreviewed', 'keep', 'maybe', 'leave-out'];
  const LABELS = {unreviewed: 'Not reviewed', keep: 'Keep', maybe: 'Maybe', 'leave-out': 'Leave out'};
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function clock(value, millis = false) {
    const ms = Math.round(Number(value) * 1000);
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    return (h ? String(h).padStart(2,'0') + ':' : '') + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0') + (millis ? '.' + String(ms % 1000).padStart(3,'0') : '');
  }
  function parseTime(text) {
    const value = String(text).trim();
    if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(value)) return NaN;
    const parts = value.split(':').map(Number);
    if (parts.length > 1 && parts.slice(1).some(n => n >= 60)) return NaN;
    return parts.reduce((sum,n) => sum * 60 + n, 0);
  }
  function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+@\-\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function fileDate(date = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', {timeZone:'Australia/Melbourne',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(p=>[p.type,p.value]));
    return parts.year+'-'+parts.month+'-'+parts.day;
  }
  function validCustom(a, data) {
    const source = data.sources.find(s => s.id === a?.source_id);
    const course = data.courses.find(c => c.code === a?.course);
    return Boolean(a && /^CUSTOM-[a-z0-9-]{1,80}$/i.test(a.id) && source && course &&
      source.course === a.course && (source.teacher === a.teacher || source.credit_aliases?.includes(a.teacher)) && a.kind === 'custom' &&
      course.questions.some(q => q.number === a.question) && Number.isFinite(a.source_in) &&
      Number.isFinite(a.source_out) && a.source_in >= 0 && a.source_in < a.source_out &&
      a.source_out <= source.duration && typeof a.text === 'string' && a.text.length <= 200000);
  }
  function validateImport(input, data) {
    if (!input || input.schema !== SCHEMA || !Array.isArray(input.choices)) throw new Error('Choose a TAE review JSON exported by this reviewer.');
    if (input.choices.length > 10000) throw new Error('This review file contains too many entries.');
    const custom = (input.custom_passages || []).filter(a => validCustom(a, data)).map(a => ({...a,teacher:data.sources.find(s=>s.id===a.source_id).teacher}));
    const known = new Set([...data.answers, ...(data.films?.answers||[]), ...custom].map(a => a.id));
    const choices = Object.create(null); let ignored = 0;
    for (const item of input.choices) {
      if (!item || !known.has(item.answer_id) || !DECISIONS.includes(item.decision) ||
          typeof item.notes !== 'string' || item.notes.length > 5000 || !Number.isFinite(Date.parse(item.updated_at))) { ignored++; continue; }
      choices[item.answer_id] = {decision:item.decision, notes:item.notes, updated_at:item.updated_at};
    }
    return {choices, custom, ignored, reviewer:typeof input.reviewer === 'string' ? input.reviewer.slice(0,80) : 'Rebecca'};
  }
  function filterAnswers(answers, filters, choices) {
    const query = filters.search.trim().toLocaleLowerCase();
    return answers.filter(a => a.course === filters.course &&
      (filters.view === 'current' ? a.kind === 'current' : a.kind !== 'current') &&
      (!filters.teacher || a.teacher === filters.teacher) &&
      (!filters.decision || (choices[a.id]?.decision || 'unreviewed') === filters.decision) &&
      (!query || [a.teacher, a.text, a.id, choices[a.id]?.notes || ''].join(' ').toLocaleLowerCase().includes(query)));
  }
  const core = {SCHEMA, DECISIONS, LABELS, escapeHTML, clock, parseTime, csvCell, fileDate, validCustom, validateImport, filterAnswers};
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  if (typeof document === 'undefined') return;

  const data = JSON.parse(document.getElementById('review-data').textContent);
  const sources = new Map(data.sources.map(s => [s.id,s]));
  const state = {course:data.courses[0].code, view:'takes', teacher:'', decision:'', search:'', reviewer:'Rebecca', choices:Object.create(null), custom:[]};
  let storageWorks = true, audioLimit = null, activeSource = null, toastTimer, saveTimer;
  let activeAnswerId=null, activeStart=0, playIntent=false, playbackRequest=0,pendingMetadata=false;
  let cloud=null,cloudStatus='',saveQueue=null,sharedValue=null,readOnly=Boolean(reviewId),syncTimer,finishing=false;
  const connectedAudio = new Map();
  const expandedAnswers=new Set();
  const $ = id => document.getElementById(id);
  const allAnswers = () => [...data.answers, ...state.custom];
  const films=data.films?.answers||[];
  const answerById = id => films.find(a=>a.id===id)||allAnswers().find(a => a.id === id);
  let cinema;
  function filmReference(a){
    return a?.kind==='film'?{film_project_sha256:data.films.project_sha256,film_starts:a.starts,source_ranges:a.ranges}:{};
  }
  function changedChoices() { return Object.entries(state.choices).filter(([,r]) => r.decision !== 'unreviewed' || r.notes.trim()); }
  function exportData(backup=false) {
    const records = (backup?Object.entries(state.choices):changedChoices()).map(([id,r]) => {
      const a=answerById(id), s=a ? sources.get(a.source_id) : null;
      return {answer_id:id, ...r, course:a?.course, question:a?.question, teacher:a?.teacher,
        kind:a?.kind, source:s?.relative_path, source_in:a?.source_in, source_out:a?.source_out,
        ...filmReference(a), current_selects:a?.current_selects || []};
    });
    return {schema:SCHEMA, catalogue_id:data.catalogue_id, project_version:data.project_version,review_session_id:reviewId,
      project_sha256:data.project_sha256, reviewer:state.reviewer, exported_at:new Date().toISOString(),
      custom_passages:state.custom, choices:records};
  }
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(exportData(true))); storageWorks=true; }
    catch (_) { storageWorks=false; }
    updateSaveStatus();
    updateSummary();
  }
  function load() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = validateImport(JSON.parse(raw),data);
        state.choices=parsed.choices; state.custom=parsed.custom; state.reviewer=parsed.reviewer;
        if(parsed.ignored) toast(parsed.ignored+' older or invalid entries were not loaded. Keep the original review file.');
      }
    } catch (_) { storageWorks=false; }
    $('reviewer').value=state.reviewer;
    updateSaveStatus();
  }
  function updateSaveStatus(){
    $('save-status').textContent=reviewId?(cloudStatus||'Connecting to shared review…')+(storageWorks?' · browser backup':' · browser backup unavailable'):(storageWorks?'Saved in this browser · create a shared review to sync':'Browser saving unavailable · export before closing');
  }
  function toast(text) {
    $('toast').textContent=text; $('toast').hidden=false; clearTimeout(toastTimer);
    toastTimer=setTimeout(() => { $('toast').hidden=true; },6500);
  }
  function updateSummary() {
    if(cinema?.update())return;
    const course=data.courses.find(c=>c.code===state.course);
    const takes=allAnswers().filter(a=>a.course===state.course && a.kind!=='current');
    const marked=takes.filter(a=>(state.choices[a.id]?.decision || 'unreviewed')!=='unreviewed').length;
    $('course-summary').textContent=course.teachers.length+' educators · '+course.questions.length+' questions · '+marked+' of '+takes.length+' takes marked';
  }
  function renderCourse() {
    const course=data.courses.find(c=>c.code===state.course);
    $('courses').innerHTML=data.courses.map(c=>'<button type="button" class="course-button" data-course="'+c.code+'"'+(c.code===state.course?' aria-current="page"':'')+'><b>'+c.code+'</b><span>'+escapeHTML(c.title)+'</span></button>').join('');
    $('course-code').textContent=course.code;
    $('course-title').textContent=course.title;
    $('word-guide').href=course.word_file;
    $('video-review').href='Videos/index.html#'+course.code;
    $('teacher').innerHTML='<option value="">All teachers</option>'+course.teachers.map(t=>'<option value="'+escapeHTML(t)+'">'+escapeHTML(t)+'</option>').join('');
    $('teacher').value=state.teacher;
    $('take-count').textContent=allAnswers().filter(a=>a.course===state.course && a.kind!=='current').length;
    $('current-count').textContent=data.answers.filter(a=>a.course===state.course && a.kind==='current').length;
    $('recording-count').textContent=data.sources.filter(s=>s.course===state.course).length;
    cinema?.load();updateSummary();renderResults();
  }
  function decisionHTML(a) {
    const review=state.choices[a.id] || {decision:'unreviewed',notes:''};
    return '<div class="answer-decision"><fieldset><legend>Your choice</legend><div class="choices">'+['keep','maybe','leave-out'].map(d=>
      '<label class="choice '+(review.decision===d?'active':'')+'"><input type="radio" name="decision-'+a.id+'" value="'+d+'" data-choice="'+a.id+'"'+(review.decision===d?' checked':'')+'>'+LABELS[d]+'</label>').join('')+
      '</div><button type="button" class="reset" data-reset="'+a.id+'">Clear choice</button></fieldset><label>Notes<textarea rows="3" maxlength="5000" data-notes="'+a.id+'" placeholder="Preferred words, trims or comments…">'+escapeHTML(review.notes)+'</textarea></label></div>';
  }
  function portraitHTML(s, enlarge=true) {
    if(!s?.thumbnail)return '';
    const img='<img class="educator-photo" src="'+escapeHTML(s.thumbnail)+'" alt="'+escapeHTML(s.teacher)+'" width="480" height="360" loading="lazy" decoding="async">';
    return enlarge?'<button type="button" class="portrait-button" data-portrait="'+escapeHTML(s.id)+'" aria-label="View larger photo of '+escapeHTML(s.teacher)+'">'+img+'</button>':img;
  }
  function openPortrait(id) {
    const s=sources.get(id);if(!s?.thumbnail)return;
    $('portrait-title').textContent=s.teacher;
    $('portrait-image').src=s.thumbnail;$('portrait-image').alt=s.teacher;
    $('portrait-caption').textContent='Representative frame from '+s.thumbnail_source+' · '+clock(s.thumbnail_time,true)+(s.credit_note?' · '+s.credit_note:'');
    showDialog('portrait-dialog');
  }
  function answerHTML(a) {
    const s=sources.get(a.source_id);
    const badge=a.kind==='current'?'Used in v005 · '+a.id : a.kind==='custom'?'Your added passage' : a.current_selects.length?'Includes v005 '+a.current_selects.join(', '):'';
    return '<article class="answer" id="answer-'+a.id+'" data-answer="'+a.id+'"><div class="answer-meta">'+portraitHTML(s)+'<div class="educator-details"><h3>'+escapeHTML(a.teacher)+'</h3>'+(s.credit_note?'<p class="credit-note">'+escapeHTML(s.credit_note)+'</p>':'')+'<div class="answer-id">'+escapeHTML(a.id)+'</div><div class="time-range">'+clock(a.source_in,true)+' – '+clock(a.source_out,true)+'<br>'+clock(a.source_out-a.source_in)+' source audio</div><button type="button" class="listen" data-listen="'+a.id+'">▶ Listen</button><span class="source-name">'+escapeHTML(s.file_name)+'</span></div></div><div class="answer-copy">'+
      (badge?'<span class="badge">'+escapeHTML(badge)+'</span>':'')+
      '<p id="copy-'+a.id+'" class="'+(expandedAnswers.has(a.id)?'':'clamped')+'">'+escapeHTML(a.text)+'</p><button type="button" class="expand" data-expand="'+a.id+'" aria-expanded="'+expandedAnswers.has(a.id)+'" aria-controls="copy-'+a.id+'">'+(expandedAnswers.has(a.id)?'Show less':'Read full '+(a.kind==='current'?'excerpt':'take'))+'</button>'+
      (a.flags?.length?'<p class="quality">'+escapeHTML(a.flags.join(' '))+'</p>':'')+
      (a.kind==='current'?'<p class="time-range">Course video starts '+clock(a.sequence_time,true)+'</p>':'')+'</div>'+decisionHTML(a)+'</article>';
  }
  function recordingHTML(s) {
    const query=state.search.trim().toLowerCase();
    const lines=s.segments.filter(p=>!query || (p.text+' '+s.teacher+' '+s.file_name).toLowerCase().includes(query));
    return '<details class="recording" id="recording-'+s.id+'"><summary><div class="recording-identity">'+portraitHTML(s,false)+'<div><strong>'+escapeHTML(s.teacher)+'</strong><span>'+escapeHTML(s.file_name)+' · '+clock(s.duration)+'</span></div></div></summary><div class="recording-content"><div class="recording-actions"><button type="button" class="secondary" data-source-play="'+s.id+'">Listen from start</button><button type="button" class="quiet" data-add-passage="'+s.id+'">Add a passage to review</button>'+(s.original?'<a class="text-link" href="'+encodeURI(s.original)+'" target="_blank" rel="noopener">Open original video ↗</a>':'')+'<a class="text-link" href="'+encodeURI(s.transcript)+'" target="_blank" rel="noopener">Text transcript ↗</a></div>'+lines.map(p=>'<div class="transcript-line"><button type="button" data-segment-source="'+s.id+'" data-start="'+p.start+'" data-end="'+p.end+'" aria-label="Listen from '+clock(p.start)+'">'+clock(p.start)+'</button><p>'+escapeHTML(p.text)+'</p>'+(p.flags.length?'<p class="quality">'+escapeHTML(p.flags.join(' '))+'</p>':'')+'</div>').join('')+'</div></details>';
  }
  function renderResults() {
    const course=data.courses.find(c=>c.code===state.course);
    document.querySelectorAll('[data-view]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.view===state.view));b.tabIndex=b.dataset.view===state.view?0:-1;});
    $('decision-filter-label').hidden=state.view==='recordings';
    if(state.view==='recordings') {
      $('scope-note').textContent='Complete source recordings, including interviewer prompts, retakes and passages outside the draft takes. One identical duplicate is listed once.';
      $('question-jumps').innerHTML='';
      const records=data.sources.filter(s=>s.course===state.course && (!state.teacher||s.teacher===state.teacher) && (!state.search.trim()||[s.teacher,s.file_name,...s.segments.map(p=>p.text)].join(' ').toLowerCase().includes(state.search.trim().toLowerCase())));
      $('result-status').textContent=records.length+' recordings shown';
      $('results').innerHTML=records.map(recordingHTML).join('') || '<p class="empty">No recordings match. Clear the filters to see the complete course.</p>';
      applyReadOnly();
      return;
    }
    $('scope-note').textContent=state.view==='current'?'Source excerpts from 11 December. Select Watch videos for the 14 December edits. You can comment on these separately from the longer takes.':'Compare draft takes under each question. “Includes v005” identifies takes containing an excerpt already used. Boundaries are approximate; some takes include restarts or interviewer comments. Complete recordings remain available.';
    const answers=filterAnswers(allAnswers(),state,state.choices);
    const questions=course.questions.filter(q=>answers.some(a=>a.question===q.number));
    $('question-jumps').innerHTML=questions.map(q=>'<a href="#question-'+course.code+'-'+q.number+'">Question '+q.number+'</a>').join('');
    $('result-status').textContent=answers.length+' '+(state.view==='current'?'excerpts':'takes')+' shown';
    $('results').innerHTML=questions.map(q=>'<section class="question-section" id="question-'+course.code+'-'+q.number+'"><div class="eyebrow">'+course.code+' · Question '+q.number+'</div><h2>'+escapeHTML(q.text)+'</h2><p class="topic">'+escapeHTML(q.topic)+'</p>'+answers.filter(a=>a.question===q.number).sort((a,b)=>a.teacher.localeCompare(b.teacher)||a.source_id.localeCompare(b.source_id)||a.source_in-b.source_in).map(answerHTML).join('')+'</section>').join('') || '<p class="empty">No answers match these filters. Clear filters to see all answers.</p>';
    syncPlaybackButtons();
    applyReadOnly();
  }
  function setChoice(id, patch) {
    if(readOnly||finishing)return;
    if(!answerById(id)) return;
    state.choices[id]={decision:'unreviewed',notes:'',...state.choices[id],...patch,updated_at:new Date().toISOString()};
    if(saveQueue){saveQueue.enqueue(id,cloudChoice(id,state.choices[id]));scheduleSync();}
    save();
    const row=$('answer-'+id);
    if(row) row.querySelectorAll('.choice').forEach(label=>label.classList.toggle('active',Boolean(label.querySelector('input')?.checked)));
  }
  function syncPlaybackButtons(){
    const player=$('player'),atEnd=audioLimit!==null&&player.currentTime>=audioLimit;
    const playing=playIntent&&!atEnd;
    $('toggle-playback').disabled=!activeSource;
    $('toggle-playback').textContent=atEnd?'Replay':playing?'Pause':'Resume';
    $('toggle-playback').setAttribute('aria-label',atEnd?'Replay passage':playing?'Pause audio':'Resume audio');
    document.querySelectorAll('[data-listen]').forEach(button=>{
      const active=button.dataset.listen===activeAnswerId;
      button.textContent=active?(atEnd?'↻ Replay':playing?'Ⅱ Pause':'▶ Resume'):'▶ Listen';
      button.setAttribute('aria-pressed',String(active&&playing));
    });
  }
  function pauseAudio() { playIntent=false;try{$('player').pause();}catch(_){}syncPlaybackButtons(); }
  function resumeAudio(){
    if(!activeSource)return;
    const player=$('player');
    if(audioLimit!==null&&player.currentTime>=audioLimit)player.currentTime=activeStart;
    playIntent=true;syncPlaybackButtons();
    if(player.readyState<1)return; // The pending metadata handler respects playIntent.
    try{const promise=player.play();if(promise?.catch)promise.catch(()=>{playIntent=false;syncPlaybackButtons();$('player-message').textContent='Press Resume to start playback.';});}catch(_){playIntent=false;syncPlaybackButtons();}
  }
  function playSource(id, start, end, teacher, answerId=null) {
    const source=sources.get(id); if(!source)return;
    const player=$('player');pauseAudio();audioLimit=end;activeSource=id;activeAnswerId=answerId;activeStart=start;
    const request=++playbackRequest;playIntent=true;
    $('player-panel').hidden=false;$('player-teacher').textContent=teacher||source.teacher;
    $('player-caption').textContent='Source audio · '+clock(start,true)+' – '+clock(end,true)+' · '+source.file_name;
    $('player-message').textContent='';
    const path=connectedAudio.get(source.audio.split('/').pop()) || encodeURI(source.audio);
    function seekAndPlay(){ if(request!==playbackRequest)return;pendingMetadata=false;try{player.currentTime=start;if(!playIntent){syncPlaybackButtons();return;}const promise=player.play();if(promise?.catch)promise.catch(()=>{playIntent=false;syncPlaybackButtons();$('player-message').textContent='Press Resume to begin, or check that Review_Media is alongside this HTML file.';});}catch(_){playIntent=false;$('player-message').textContent='Audio could not start. Check Review_Media or connect the audio files in Help.';}syncPlaybackButtons(); }
    // Replace pending requests, including two takes chosen before metadata loads.
    player.onloadedmetadata=seekAndPlay;
    if(player.getAttribute('src')!==path){pendingMetadata=true;player.setAttribute('src',path);player.load();}
    else if(player.readyState>=1)seekAndPlay();
    syncPlaybackButtons();
  }
  function download(content,type,name) {
    const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    toast('Review file downloaded. Share it with the designer when you are ready.');
  }
  function exportCSV() {
    const rows=[['Answer ID','Course','Question','Teacher','Source file','Source in','Source out','Decision','Notes','Current select IDs','Reviewer','Multi start','Single start','Selected source ranges']];
    for(const r of exportData().choices)rows.push([r.answer_id,r.course,r.question,r.teacher,r.source,clock(r.source_in,true),clock(r.source_out,true),LABELS[r.decision],r.notes,r.current_selects.join('; '),state.reviewer,r.film_starts?clock(r.film_starts.multi,true):'',r.film_starts?.single!=null?clock(r.film_starts.single,true):'',r.source_ranges?.map(p=>clock(p.start,true)+'–'+clock(p.end,true)).join(' / ')||'']);
    return '\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  }
  function showDialog(id){cinema?.pause();const d=$(id);if(d.showModal)d.showModal();else d.setAttribute('open','');}
  function closeDialog(d){if(d.close)d.close();else d.removeAttribute('open');}
  function openPassage(id){
    const s=sources.get(id);$('passage-form').reset();$('passage-source-id').value=id;
    $('passage-source').textContent=s.teacher+' · '+s.file_name;
    $('passage-question').innerHTML=data.courses.find(c=>c.code===s.course).questions.map(q=>'<option value="'+q.number+'">Question '+q.number+' · '+escapeHTML(q.topic)+'</option>').join('');
    $('passage-start').value=clock(activeSource===id?$('player').currentTime:0,true);$('passage-error').textContent='';showDialog('passage-dialog');
  }
  document.addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b)return;
    if(b.dataset.course){state.course=b.dataset.course;state.teacher='';$('teacher').value='';renderCourse();}
    if(b.dataset.view){state.view=b.dataset.view;renderResults();}
    if(b.dataset.listen){const a=answerById(b.dataset.listen);if(activeAnswerId===a.id&&!$('player-panel').hidden){if(playIntent)pauseAudio();else resumeAudio();}else playSource(a.source_id,a.source_in,a.source_out,a.teacher,a.id);}
    if(b.dataset.sourcePlay)playSource(b.dataset.sourcePlay,0,sources.get(b.dataset.sourcePlay).duration);
    if(b.dataset.segmentSource)playSource(b.dataset.segmentSource,Number(b.dataset.start),Number(b.dataset.end));
    if(b.dataset.addPassage)openPassage(b.dataset.addPassage);
    if(b.dataset.portrait)openPortrait(b.dataset.portrait);
    if(b.dataset.expand){const p=$('copy-'+b.dataset.expand),expanded=b.getAttribute('aria-expanded')==='true';if(expanded)expandedAnswers.delete(b.dataset.expand);else expandedAnswers.add(b.dataset.expand);p.classList.toggle('clamped',expanded);b.setAttribute('aria-expanded',String(!expanded));b.textContent=expanded?'Read full '+(answerById(b.dataset.expand).kind==='current'?'excerpt':'take'):'Show less';}
    if(b.dataset.reset){const row=$('answer-'+b.dataset.reset);row?.querySelectorAll('input[type=radio]').forEach(r=>{r.checked=false;});setChoice(b.dataset.reset,{decision:'unreviewed'});}
    if(b.hasAttribute('data-close-dialog'))closeDialog(b.closest('dialog'));
  });
  document.addEventListener('change',event=>{if(event.target.dataset.choice)setChoice(event.target.dataset.choice,{decision:event.target.value});});
  document.addEventListener('input',event=>{if(event.target.dataset.notes)setChoice(event.target.dataset.notes,{notes:event.target.value.slice(0,5000)});});
  $('search').addEventListener('input',e=>{state.search=e.target.value;clearTimeout(saveTimer);saveTimer=setTimeout(renderResults,150);});
  $('teacher').addEventListener('change',e=>{state.teacher=e.target.value;renderResults();});
  $('decision-filter').addEventListener('change',e=>{state.decision=e.target.value;renderResults();});
  $('reviewer').addEventListener('input',e=>{state.reviewer=e.target.value.slice(0,80);save();if(saveQueue){saveQueue.enqueue('__metadata',{reviewer:state.reviewer});scheduleSync();}});
  $('clear-filters').addEventListener('click',()=>{state.teacher='';state.decision='';state.search='';$('teacher').value='';$('decision-filter').value='';$('search').value='';renderResults();});
  $('help-button').addEventListener('click',()=>showDialog('help-dialog'));
  $('export-button').addEventListener('click',()=>{$('export-summary').textContent=changedChoices().length+' entries with a decision or note across all seven courses.';showDialog('export-dialog');});
  $('export-json').addEventListener('click',()=>download(JSON.stringify(exportData(),null,2),'application/json','TAE_Review_Choices_'+fileDate()+'.json'));
  $('export-csv').addEventListener('click',()=>download(exportCSV(),'text/csv;charset=utf-8','TAE_Review_Choices_'+fileDate()+'.csv'));
  $('import-button').addEventListener('click',()=>$('import-file').click());
  $('import-file').addEventListener('change',async e=>{
    if(readOnly)return;
    const input=e.currentTarget || e.target;
    const file=input.files[0];if(!file)return;
    try{
      if(file.size>10000000)throw new Error('Choose a review JSON smaller than 10 MB.');
      const imported=validateImport(JSON.parse(await file.text()),data);
      for(const a of imported.custom)if(!answerById(a.id))state.custom.push(a);
      let count=0;
      for(const [id,r] of Object.entries(imported.choices)){if(!state.choices[id]||Date.parse(r.updated_at)>Date.parse(state.choices[id].updated_at)){state.choices[id]=r;if(saveQueue)saveQueue.enqueue(id,cloudChoice(id,r));count++;}}
      if(saveQueue&&(count||imported.custom.length)){saveQueue.enqueue('__metadata',{reviewer:state.reviewer});scheduleSync();}
      save();renderCourse();toast(count+' entries imported. '+imported.ignored+' invalid or unmatched entries skipped. Newer local choices were preserved.');
    }catch(error){toast(error.message||'That file could not be imported.');}
    input.value='';
  });
  $('audio-files').addEventListener('change',e=>{for(const file of e.target.files){if(connectedAudio.has(file.name))URL.revokeObjectURL(connectedAudio.get(file.name));connectedAudio.set(file.name,URL.createObjectURL(file));}toast(e.target.files.length+' audio files connected for this session.');});
  $('player').addEventListener('timeupdate',()=>{if(audioLimit!==null && $('player').currentTime>=audioLimit){pauseAudio();$('player-message').textContent='End of this passage. Continue the full recording to hear what follows.';}});
  $('player').addEventListener('play',()=>{playIntent=true;syncPlaybackButtons();});
  $('player').addEventListener('pause',()=>{if(!pendingMetadata&&$('player').paused!==false)playIntent=false;syncPlaybackButtons();});
  $('player').addEventListener('ended',()=>{playIntent=false;syncPlaybackButtons();});
  $('player').addEventListener('error',()=>{playIntent=false;syncPlaybackButtons();$('player-message').textContent='Audio unavailable. Keep the Review_Media folder alongside this HTML file, or connect the audio files in Help.';});
  $('toggle-playback').addEventListener('click',()=>{if(playIntent)pauseAudio();else resumeAudio();});
  $('play-full').addEventListener('click',()=>{if(!activeSource)return;audioLimit=null;activeAnswerId=null;resumeAudio();$('player-caption').textContent='Full source recording · '+sources.get(activeSource).file_name;$('player-message').textContent='';});
  $('close-player').addEventListener('click',()=>{pauseAudio();$('player-panel').hidden=true;});
  document.querySelector('.review-tabs').addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const tabs=[...document.querySelectorAll('[data-view]')],index=tabs.indexOf(document.activeElement);
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    e.preventDefault();state.view=tabs[next].dataset.view;renderResults();tabs[next].focus();
  });
  $('passage-form').addEventListener('submit',e=>{
    if(readOnly){e.preventDefault();return;}
    e.preventDefault();const source=sources.get($('passage-source-id').value),start=parseTime($('passage-start').value),end=parseTime($('passage-end').value);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>source.duration){$('passage-error').textContent='Enter source times within this recording, with the end after the start. Use mm:ss or hh:mm:ss.mmm.';return;}
    const a={id:'CUSTOM-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9),kind:'custom',course:source.course,question:Number($('passage-question').value),teacher:source.teacher,source_id:source.id,source_in:start,source_out:end,text:source.segments.filter(p=>p.end>start&&p.start<end).map(p=>p.text).join(' ')||'[No machine transcript in this range. Listen to the source audio.]',flags:['Passage added by the reviewer. Transcript includes overlapping segments.'],current_selects:[]};
    state.custom.push(a);setChoice(a.id,{decision:'maybe',notes:$('passage-notes').value});state.view='takes';state.teacher='';state.search='';state.decision='';$('search').value='';$('decision-filter').value='';closeDialog($('passage-dialog'));renderCourse();$('answer-'+a.id)?.scrollIntoView({block:'center'});toast('Passage added. It will be included in your exported choices.');
  });
  function applyReadOnly(){
    cinema?.lock();
    document.body.classList.toggle('view-only',readOnly);
    document.querySelectorAll('[data-choice],[data-notes],[data-reset],[data-add-passage]').forEach(el=>{el.disabled=readOnly||finishing;});
    $('reviewer').disabled=readOnly||finishing;
    $('import-button').disabled=readOnly||finishing;
    $('finish-button').hidden=!reviewId||readOnly;
    $('share-button').hidden=Boolean(reviewId);
    const completed=sharedValue?.status==='completed';
    $('finish-button').textContent=completed?'Review complete':'Finish review';
    $('finish-button').disabled=completed||finishing;
    $('confirm-finish').hidden=!reviewId||readOnly;
    $('confirm-finish').disabled=completed||finishing;
  }
  function cloudChoice(id,r){
    const a=answerById(id),source=sources.get(a.source_id);
    return {...r,source_ref:{teacher:a.teacher,course:a.course,question:a.question,source:source.relative_path,
      source_in:a.source_in,source_out:a.source_out,...filmReference(a),current_selects:a.current_selects||[]}};
  }
  function scheduleSync(){clearTimeout(syncTimer);syncTimer=setTimeout(()=>saveQueue?.flush().catch(()=>{}),750);}
  function cloudMessage(message){cloudStatus=message;updateSaveStatus();}
  function getCloud(){
    if(!cloud){
      const config=JSON.parse($('firebase-config').textContent||'{}');
      if(!window.TAECloud||!config.projectId)throw Error('Shared saving is not configured in this copy.');
      cloud=window.TAECloud.createClient(config);
    }
    return cloud;
  }
  function renderDecisionSummary(){
    const kind=$('summary-scope').value==='current'?'current':'take';
    const filmScope=$('summary-scope').value==='film';
    const answers=filmScope?films:allAnswers().filter(a=>kind==='current'?a.kind==='current':a.kind!=='current');
    const rows=data.courses.map(c=>{
      const n=window.TAEShared.counts(answers,state.choices,c.code);
      return '<tr><th scope="row">'+c.code+'</th><td>'+n.keep+'</td><td>'+n.maybe+'</td><td>'+n['leave-out']+'</td><td>'+n.unreviewed+'</td></tr>';
    }).join('');
    const kept=answers.filter(a=>filmScope?(state.choices[a.id]&&(state.choices[a.id].decision!=='unreviewed'||state.choices[a.id].notes.trim())):state.choices[a.id]?.decision==='keep');
    $('decision-summary').innerHTML='<table class="summary-table"><thead><tr><th>Course</th><th>Keep</th><th>Maybe</th><th>Leave out</th><th>Not reviewed</th></tr></thead><tbody>'+rows+'</tbody></table><h3>'+(filmScope?'Video decisions and notes':'Answers to keep')+'</h3>'+
      (kept.length?kept.map(a=>'<div class="kept-answer"><button type="button" data-open-answer="'+a.id+'">'+escapeHTML(a.course+' · Q'+a.question+' · '+a.teacher)+' · '+(filmScope?LABELS[state.choices[a.id].decision]:clock(a.source_in,true)+'–'+clock(a.source_out,true))+'</button><p>'+escapeHTML(state.choices[a.id].notes||'No notes')+'</p></div>').join(''):'<p>No matching decisions yet.</p>');
    const n=window.TAEShared.counts(answers,state.choices);
    $('completion-status').textContent=sharedValue?.status==='completed'?'Review complete. Saved choices remain visible in the viewing link.':n.unreviewed+' entries in this view have no decision yet. You can finish with some entries left unreviewed.';
  }
  async function connectShared(mode){
    try{
      cloudMessage('Connecting to shared review…');
      $('shared-banner').hidden=false;
      const connection=await getCloud().connect(reviewId,mode,(value,meta)=>{
        sharedValue=value;readOnly=meta.readOnly;
        const custom=(value.customPassages||[]).filter(a=>validCustom(a,data)).map(a=>({...a,teacher:sources.get(a.source_id).teacher}));
        for(const a of custom)if(!answerById(a.id))state.custom.push(a);
        const known=new Set([...allAnswers(),...films].map(a=>a.id));const remote=Object.create(null);
        for(const [id,r] of Object.entries(value.choices||{}))if(known.has(id)&&r&&DECISIONS.includes(r.decision)&&typeof r.notes==='string'&&r.notes.length<=5000&&Number.isFinite(Date.parse(r.updated_at)))remote[id]=r;
        const recoverOwnBackup=!dashboard&&value.writerUid===getCloud().uid;
        state.choices=window.TAEShared.mergeChoices(state.choices,remote,new Set(saveQueue?.pending.keys()||[]),readOnly&&!recoverOwnBackup);
        if(document.activeElement?.id!=='reviewer'&&!saveQueue?.pending.has('__metadata')){state.reviewer=value.reviewer||'Rebecca';$('reviewer').value=state.reviewer;}
        const stamp=value.updatedAt?.toDate?value.updatedAt.toDate().toLocaleString('en-AU',{timeZone:'Australia/Melbourne'}):'';
        $('shared-description').textContent=(dashboard?'Live viewing link · ':readOnly?'View only · ':'Shared review · ')+state.reviewer+(value.status==='completed'?' · complete':' · in progress')+(stamp?' · updated '+stamp:'');
        $('start-review-button').hidden=dashboard||value.writerUid!==null||mode!=='preview';
        if(meta.fromCache)cloudMessage('Offline view · waiting for the shared connection');
        else if(!saveQueue?.pending.size)cloudMessage(readOnly?'Live shared review · view only':meta.pending?'Saving shared review…':'Saved to shared review');
        const editing=document.activeElement?.matches?.('[data-notes],#reviewer');
        save();if(!editing||readOnly)renderResults();else updateSummary();applyReadOnly();
        if($('summary-dialog').open)renderDecisionSummary();
      },cloudMessage);
      readOnly=connection.readOnly;sharedValue=connection.value;
      if(mode==='preview'&&connection.value.writerUid===connection.uid){return connectShared('reviewer');}
      if(!readOnly){
        saveQueue=new window.TAEShared.SaveQueue(batch=>{const clean={...batch};delete clean.__metadata;return cloud.save(clean,state.custom,state.reviewer);},cloudMessage);
        for(const [id,r] of Object.entries(state.choices)){
          const remote=connection.value.choices?.[id];
          if(!remote||Date.parse(r.updated_at)>Date.parse(remote.updated_at))saveQueue.enqueue(id,cloudChoice(id,r));
        }
        if(saveQueue.pending.size)scheduleSync();
      }
      applyReadOnly();
    }catch(error){cloudMessage('Shared save unavailable · browser backup kept');$('shared-description').textContent=error.message;toast('Shared review could not connect. Your browser backup has been kept.');}
  }
  $('share-button').addEventListener('click',()=>showDialog('share-dialog'));
  $('create-shared-button').addEventListener('click',async()=>{
    $('create-shared-button').disabled=true;$('share-message').textContent='Creating review links…';
    try{
      const id=await getCloud().create({reviewer:state.reviewer,catalogueId:data.catalogue_id,projectSha256:data.project_sha256});
      const base=new URL(location.href);base.hash='';base.search='';base.searchParams.set('review',id);
      $('reviewer-link').value=base.href;base.searchParams.set('view','dashboard');$('dashboard-link').value=base.href;
      $('share-links').hidden=false;$('share-message').textContent='Links created. Choices will save to this shared review automatically.';
    }catch(error){$('share-message').textContent='Could not create the review: '+error.message;}
    finally{$('create-shared-button').disabled=false;}
  });
  document.addEventListener('click',async e=>{
    const copy=e.target.closest('[data-copy-link]');
    if(copy){const input=$(copy.dataset.copyLink);try{await navigator.clipboard.writeText(input.value);toast('Link copied.');}catch(_){input.focus();input.select();toast('Select and copy this link.');}}
    const open=e.target.closest('[data-open-answer]');
    if(open){const a=answerById(open.dataset.openAnswer);if(a.kind==='film'){closeDialog($('summary-dialog'));cinema.open(a);return;}cinema?.mode(false);state.course=a.course;state.view=a.kind==='current'?'current':'takes';state.teacher='';state.search='';state.decision='';$('search').value='';$('decision-filter').value='';closeDialog($('summary-dialog'));renderCourse();$('answer-'+a.id)?.scrollIntoView({block:'center'});}
  });
  $('start-review-button').addEventListener('click',async()=>{$('start-review-button').disabled=true;await connectShared('reviewer');$('start-review-button').disabled=false;});
  $('summary-button').addEventListener('click',()=>{renderDecisionSummary();showDialog('summary-dialog');});
  $('finish-button').addEventListener('click',()=>{renderDecisionSummary();showDialog('summary-dialog');});
  $('summary-scope').addEventListener('change',renderDecisionSummary);
  $('confirm-finish').addEventListener('click',async()=>{
    if(readOnly||!saveQueue)return;finishing=true;clearTimeout(syncTimer);applyReadOnly();$('completion-status').textContent='Saving all choices before finishing…';
    let timer;
    try{
      await Promise.race([(async()=>{await saveQueue.flush();await cloud.finish();})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Still waiting for the shared connection. Keep this page open.')),12000);})]);
      $('completion-status').textContent='Review complete. The designer can see all saved choices through the viewing link.';toast('Review saved and marked complete.');
    }catch(error){$('completion-status').textContent=error.message;}
    finally{clearTimeout(timer);finishing=false;applyReadOnly();}
  });
  window.addEventListener('online',()=>saveQueue?.flush().catch(()=>{}));
  window.addEventListener('beforeunload',e=>{if(saveQueue?.pending.size){e.preventDefault();e.returnValue='';}});
  load();
  if(window.mountFilms && films.length){
    cinema=window.mountFilms({$,state,data,clock,answerById,escapeHTML,LABELS,sources,setChoice,renderCourse,updateSummary,pauseAudio,blocked:()=>readOnly||finishing});
  }
  renderCourse();
  // Deep links from Word or a shared answer ID, without depending on a server.
  if(location.hash.startsWith('#answer=')){
    const id=decodeURIComponent(location.hash.slice(8)),a=answerById(id);
    if(a?.kind==='film')cinema?.open(a);else if(a){cinema?.mode(false);state.course=a.course;state.view=a.kind==='current'?'current':'takes';renderCourse();setTimeout(()=>$('answer-'+id)?.scrollIntoView({block:'center'}),100);}
  }
  window.TAEReview={core,state,data,exportData,exportCSV,renderCourse,renderResults,setChoice};
  if(reviewId)connectShared(dashboard?'dashboard':'preview');
})();
