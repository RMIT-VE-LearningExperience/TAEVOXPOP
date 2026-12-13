// A single player for both v005 edits. All decisions use the existing review queue.
window.mountFilms=function({$,state,data,clock,answerById,escapeHTML:esc,LABELS,sources,setChoice,renderCourse,updateSummary,pauseAudio,blocked}){
  const video=$('movie'), films=data.films.courses, list=$('chapter-list'), note=$('film-note');
  const each=(selector,fn)=>document.querySelectorAll(selector).forEach(fn);
  const link=location.hash.match(/^#([A-Z]{3})(?:-(single|multi))?(?:-([0-9]+))?$/);
  if(link && films[link[1]])state.course=link[1];
  let enabled=!location.hash.startsWith('#answer=')&&!location.hash.startsWith('#question-');
  let cut=Number(link?.[2]==='single'), current, selected, responses=[], activeChapter;
  let pending=Number(link?.[3]||0), hold=false;
  const time=()=>pending??video.currentTime??0;
  const fmt=t=>clock(Math.round(t)).replace(/^0/,'');
  const decision=id=>state.choices[id]?.decision||'unreviewed';
  const buttons=()=>document.querySelectorAll('[data-jump]');
  function lock(){
    each('#film-vote button,#film-note,#stamp',el=>el.disabled=blocked());
    $('stamp').disabled=blocked()||!selected||time()<selected.at||time()>selected.end+.1;
  }
  function update(){
    if(!enabled||!current||!selected)return false;
    const all=films[state.course][0].chapters.filter(x=>x.id);
    const count=arr=>arr.filter(x=>decision(x.id)!=='unreviewed').length;
    const people=new Set(responses.map(ch=>answerById(ch.id).teacher)).size;
    $('course-summary').textContent=people+(people===1?' educator · ':' educators · ')+current.chapters.filter(ch=>ch.prompt).length+' questions · '+count(all)+' of '+all.length+' answers reviewed across both cuts';
    $('marked').textContent=count(responses)+' / '+responses.length+' reviewed';
    $('review-progress').max=responses.length;
    $('review-progress').value=count(responses);
    for(const el of buttons()){
      const ch=current.chapters[Number(el.dataset.jump)];
      el.setAttribute('aria-current',String(ch===activeChapter));
      if(!ch.id)continue;
      const d=decision(ch.id), mark=el.querySelector('small');
      mark.dataset.status=d;
      mark.textContent=(d==='unreviewed'?'':LABELS[d])+(state.choices[ch.id]?.notes.trim()?' • Note':'');
    }
    const id=selected.id, a=answerById(id);
    $('speaker').textContent=a.teacher;
    $('answer-number').textContent=(time()<selected.at?'Up next · ':'')+'Q'+selected.q+' · '+fmt(selected.at)+' – '+fmt(selected.end);
    $('prompt').textContent=current.chapters.find(x=>x.prompt&&x.q===selected.q).prompt;
    const last=selected===responses.at(-1);
    $('next-answer').textContent=time()<selected.at?'Play answer →':!last?'Next answer →':state.course===data.courses.at(-1).code?'Decisions →':'Next course →';
    $('next-pending').textContent=count(responses)===responses.length?'Review decisions →':'Next unreviewed →';
    $('cut-scope').textContent=a.starts.single!=null?'Your choice and notes apply to this answer in both cuts.':'This answer appears in the multi-educator cut only.';
    each('[data-vote]',b=>{if(b.dataset.vote!=='unreviewed')b.setAttribute('aria-pressed',String(b.dataset.vote===decision(id)))});
    const text=state.choices[id]?.notes||'';
    if(note.value!==text)note.value=text;
    lock();return true;
  }
  function sync(){
    if(!current)return;
    const t=time();
    $('movie-clock').textContent=clock(t)+' / '+clock(Math.round(current.seconds));
    const chapter=current.chapters.findLast(x=>x.at<=t);
    const answer=chapter?.id?chapter:responses.find(x=>x.at>=t)||responses.at(-1);
    if(chapter!==activeChapter||answer!==selected){
      activeChapter=chapter;selected=answer;update();
      const el=list.querySelector('[aria-current=true]');
      if(el&&list.scrollHeight>list.clientHeight)list.scrollTop=Math.max(0,el.offsetTop-list.clientHeight*.35);
    }
    lock();
  }
  function pause(){video.pause();}
  function play(){
    if(!enabled)return;
    if(hold){hold=false;seek(selected.end,false);}
    video.play()?.catch(err=>{if(err.name!=='AbortError')$('movie-error').hidden=false;});
  }
  function seek(t,run=true){
    hold=false;
    pending=Math.min(Math.max(0,t),current.seconds-.04);
    if(video.readyState>=1){video.currentTime=pending;pending=null;}
    sync();if(run)play();
  }
  function load(){
    if(!enabled)return;
    const film=films[state.course][cut];
    if(current===film){update();return;}
    const initialSeek=current?0:pending||0;
    pause();current=film;hold=false;selected=null;activeChapter=null;
    responses=film.chapters.filter(ch=>ch.id);
    const course=data.courses.find(x=>x.code===state.course);
    each('[data-cut]',button=>{
      const i=Number(button.dataset.cut);
      button.setAttribute('aria-pressed',String(i===cut));
      button.textContent=(i?'One per question':'Multi-educator')+' · '+fmt(films[state.course][i].seconds);
    });
    list.innerHTML='<button class="intro-jump" id="from-start">↺ From the start</button>'+film.chapters.map((ch,i)=>{
      if(ch.prompt){
        const topic=course.questions.find(q=>q.number===ch.q)?.topic||'Question '+ch.q;
        return '<button class="q-jump" data-jump="'+i+'" title="'+esc(ch.prompt)+'"><b>Q'+ch.q+'</b><span>'+esc(topic)+'</span><time>'+clock(ch.at)+'</time></button>';
      }
      const a=answerById(ch.id),photo=sources.get(a.source_id).thumbnail;
      return '<button class="person" data-jump="'+i+'"><img src="'+esc(photo)+'" alt=""><span>'+esc(a.teacher)+'<small></small></span><time>'+clock(ch.at)+'</time></button>';
    }).join('');
    $('movie-error').hidden=true;
    $('direct').href=film.path;
    video.poster=film.path.slice(0,film.path.lastIndexOf('/')+1)+state.course+'_poster.jpg';
    video.setAttribute('aria-label',course.title+(cut?' · One educator per question':' · Multi-educator'));
    video.src=film.path;video.load();
    const start=initialSeek;pending=null;seek(start,false);update();
  }
  function mode(on){
    enabled=on;
    $('films').hidden=!on;$('catalogue').hidden=on;
    $('watch').setAttribute('aria-pressed',String(on));$('browse').setAttribute('aria-pressed',String(!on));
    $('summary-scope').value=on?'film':state.view==='current'?'current':'takes';
    if(on){pauseAudio();$('player-panel').hidden=true;load();}else pause();
    updateSummary();
  }
  function open(a){
    pause();cut=0;state.course=a.course;state.teacher='';pending=null;
    mode(true);renderCourse();seek(a.starts.multi,false);
    $('films').scrollIntoView({block:'nearest'});
  }
  list.addEventListener('click',e=>{
    const el=e.target.closest('button');if(!el)return;
    seek(el.id==='from-start'?0:current.chapters[Number(el.dataset.jump)].at);
  });
  each('[data-cut]',el=>el.onclick=()=>{
    const target=Number(el.dataset.cut);if(target===cut)return;
    const ch=activeChapter,t=time(),run=!video.paused;
    cut=target;
    const next=films[state.course][cut].chapters;
    const same=ch&&next.find(x=>ch.id?x.id===ch.id:x.prompt&&x.q===ch.q);
    const position=!ch?t:same?same.at+Math.min(t-ch.at,(ch.end??Infinity)-ch.at-.04):next.find(x=>x.prompt&&x.q===ch.q).at;
    pending=null;load();seek(position,run);
  });
  each('[data-vote]',el=>el.onclick=()=>setChoice(selected.id,{decision:el.dataset.vote}));
  note.onfocus=pause;
  note.oninput=()=>{pause();setChoice(selected.id,{notes:note.value.slice(0,5000)});};
  $('stamp').onclick=()=>{
    pause();if(blocked())return;
    const tag='['+(cut?'Single':'Multi')+' '+clock(time(),true)+'] ';
    if(note.value.length+tag.length+1>5000)return;
    note.value+=(note.value?'\n':'')+tag;note.oninput();note.focus();
  };
  $('next-answer').onclick=()=>{
    if(time()<selected.at)return seek(selected.at);
    const next=responses[responses.indexOf(selected)+1];
    if(next)seek(next.at);
    else{
      const i=data.courses.findIndex(x=>x.code===state.course);
      if(i===data.courses.length-1){$('summary-button').click();return;}
      pending=null;state.course=data.courses[i+1].code;state.teacher='';renderCourse();seek(0,false);
    }
  };
  $('next-pending').onclick=()=>{
    const i=time()<selected.at?-1:responses.indexOf(selected);
    const next=[...responses.slice(i+1),...responses.slice(0,i+1)].find(x=>decision(x.id)==='unreviewed');
    if(next)seek(next.at);else $('summary-button').click();
  };
  $('back-five').onclick=()=>seek(time()-5,!video.paused);
  $('replay-end').onclick=()=>seek(Math.max(selected.at,selected.end-14));
  $('movie-toggle').onclick=()=>video.paused?play():pause();
  $('speed').onchange=()=>{video.playbackRate=Number($('speed').value);};
  video.onloadedmetadata=()=>{video.playbackRate=Number($('speed').value);if(pending!=null)seek(pending,false);};
  let monitor;
  video.onplay=()=>{
    if(!enabled)return pause();
    hold=false;$('movie-toggle').textContent='Pause';
    if(window.requestAnimationFrame){
      const check=()=>{
        if(video.paused)return;
        if(selected&&time()>=selected.end&&selected===activeChapter)video.ontimeupdate();
        if(!video.paused)monitor=window.requestAnimationFrame(check);
      };
      window.cancelAnimationFrame(monitor);
      monitor=window.requestAnimationFrame(check);
    }
  };
  video.onpause=()=>{$('movie-toggle').textContent=hold?'Continue':'Play';};
  video.onended=()=>{$('movie-toggle').textContent='Replay';};
  video.onerror=()=>{$('movie-error').hidden=false;};
  video.onseeking=()=>{if(!hold)sync();};
  video.ontimeupdate=()=>{
    if(!current||pending!=null||video.seeking)return;
    if(!video.paused&&!hold&&$('stop-at-end').checked&&selected===activeChapter&&time()>=selected.end&&time()<selected.end+1.5){
      hold=true;pause();video.currentTime=selected.end-.04;$('movie-toggle').textContent='Continue';
    }
    sync();
  };
  $('watch').onclick=()=>mode(true);$('browse').onclick=()=>mode(false);
  $('modes').hidden=false;$('video-review').hidden=true;
  mode(enabled);
  return {load,update,lock,mode,open,pause};
};
