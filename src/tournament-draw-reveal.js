import {competitionState} from '../shared/competition.ts';
import './tournament-draw-reveal.css';

export const FIRST_BOOM_SECONDS = 3.96;
export const FINAL_BOOM_SECONDS = 8.90;
const SHUFFLE_INTERVAL_SECONDS = 0.34;
const SHUFFLE_SETTLE_SECONDS = 0.45;
const STRUCTURE_BUILD_SECONDS = 2.15;
const PLAYBACK_RATE = 1.1;
const AUDIO_URL = '/audio/tournament-draw.mp3';
const seenDraws = new Set();
let activeReveal;

const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => {const p=clamp(value);return p*p*(3-2*p);};

export function cancelDrawReveal(){activeReveal?.();}

function participantSources(canvas, rosterDraw){
  const selector=rosterDraw ? '.bracket-team-members li' : '.participant-trigger, .bracket-team-heading';
  return [...canvas.querySelectorAll(selector)].filter(source=>
    source.closest('.draw-player[data-player-id]:not([data-advance-from])') &&
    !source.closest('.club-bracket-standings, .draw-winner-round')
  );
}

function shuffledIndices(size){
  const indices=Array.from({length:size},(_,index)=>index);
  for(let index=size-1;index>0;index--){
    const other=Math.floor(Math.random()*(index+1));
    [indices[index],indices[other]]=[indices[other],indices[index]];
  }
  return indices;
}

function createIdentityShuffle(canvas, sources){
  const seen=new Set();
  const entries=[];
  const layer=document.createElement('div');
  layer.className='draw-shuffle-layer';
  layer.setAttribute('aria-hidden','true');
  for(const source of sources){
    const name=source.querySelector('.participant-name, .bracket-team-name, .bracket-team-member-name');
    if(!name)continue;
    const key=source.matches('li') ? source : source.closest('.draw-player').dataset.playerId;
    if(seen.has(key))continue;
    seen.add(key);
    const identity=document.createElement('div');
    identity.className='draw-shuffle-identity';
    const label=document.createElement('span');
    label.className='draw-shuffle-name';
    label.textContent=name.textContent;
    identity.append(label);
    layer.append(identity);
    entries.push({source,identity,position:null,animation:null});
  }
  if(entries.length<2)return null;
  // A random cycle uses every slot once per beat and lets each identity visit every slot.
  const order=shuffledIndices(entries.length);
  const rank=Array.from({length:entries.length});
  order.forEach((entry,index)=>{rank[entry]=index;});
  const offsets=shuffledIndices(entries.length);
  if(offsets[0]===0)[offsets[0],offsets[1]]=[offsets[1],offsets[0]];
  const sourcesToHide=sources.map(source=>source.matches('.bracket-team-heading') ? source.closest('.bracket-team') : source);
  for(const source of sourcesToHide)source.classList.add('draw-shuffle-source');
  canvas.append(layer);
  return {
    move(step,settle){
      const bounds=canvas.getBoundingClientRect();
      const scaleX=bounds.width/canvas.offsetWidth || 1,scaleY=bounds.height/canvas.offsetHeight || 1;
      const destinations=entries.map(({source})=>{
        const rect=source.getBoundingClientRect();
        return {x:(rect.left-bounds.left)/scaleX,y:(rect.top-bounds.top)/scaleY,width:rect.width/scaleX,height:rect.height/scaleY};
      });
      entries.forEach((entry,index)=>{
        const {identity}=entry;
        const currentVisual=entry.source.querySelector('.bracket-avatar, .bracket-team-logo, .bracket-team-emblem');
        if(currentVisual && (identity.childElementCount===1
          || ((currentVisual.matches('img') || currentVisual.querySelector('img')) && !identity.querySelector('img')))){
          const clone=currentVisual.cloneNode(true);
          clone.querySelectorAll('img').forEach(image=>{image.loading='eager';});
          if(identity.childElementCount>1)identity.firstChild.remove();
          identity.prepend(clone);
        }
        const offset=settle || step===0 ? 0 : offsets[(step-1)%offsets.length];
        const destination=destinations[order[(rank[index]+offset)%order.length]];
        const previous=entry.position;
        entry.animation?.cancel();
        identity.style.transform=`translate(${destination.x}px,${destination.y}px)`;
        identity.style.width=destination.width+'px';
        identity.style.height=destination.height+'px';
        if(previous && (previous.x!==destination.x || previous.y!==destination.y)){
          const dx=destination.x-previous.x,dy=destination.y-previous.y;
          const arc=Math.min(36,Math.hypot(dx,dy)*.22);
          const bendX=Math.abs(dx)<24 ? (previous.x<canvas.offsetWidth/2 ? arc : -arc) : 0;
          const bendY=Math.abs(dx)>=24 ? -arc : 0;
          entry.animation=identity.animate([
            {transform:`translate(${previous.x}px,${previous.y}px)`,opacity:1},
            {transform:`translate(${previous.x+dx*.56+bendX}px,${previous.y+dy*.56+bendY}px) scale(.93)`,opacity:.82,offset:.52},
            {transform:identity.style.transform},
          ],{duration:settle?345:270,easing:'cubic-bezier(.28,.65,.3,1)'});
        }
        entry.position=destination;
      });
    },
    remove(){
      for(const entry of entries)entry.animation?.cancel();
      layer.remove();
      for(const source of sourcesToHide)source.classList.remove('draw-shuffle-source');
    },
  };
}

export function animateDraw(t, section, accountId, {replay=false}={}){
  const state=competitionState(t);
  if(!accountId || !state.drawnAt || document.hidden || section.dataset.revealing)return;
  const key='proveit:draw-viewed:'+accountId+':'+t.id+':'+state.drawnAt;
  if(!replay){
    if(t.winnerProfileId || t.status==='COMPLETED' || seenDraws.has(key))return;
    try{if(localStorage.getItem(key))return;}catch{}
  }
  const board=section.querySelector('.draw-board'),status=section.querySelector('.bracket-reveal-status');
  if(!board || !status)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  if(reduced.matches && !replay)return;
  cancelDrawReveal();

  const slots=[...board.querySelectorAll('.draw-player')];
  const paths=[...board.querySelectorAll('.bracket-connections path')];
  const canvas=board.querySelector('.draw-canvas');
  const sources=canvas ? participantSources(canvas,state.rosterDraw) : [];
  const initialScroll={left:board.scrollLeft,top:board.scrollTop};
  let shuffle;
  let cameraMotion;
  const outlines=[];
  const originalStatus=status.textContent;
  const listeners=new AbortController();
  const audio=new Audio(AUDIO_URL);
  audio.volume=.52;
  audio.playbackRate=PLAYBACK_RATE;
  audio.preload='auto';
  let frame=0,cameraFrame=0,ended=false,locked=false,marked=false,lastShuffle=-1,structureDone=false;
  let clockMode='pending',elapsed=0,clockStart=performance.now(),resumeAudio=false;
  const soundButton=document.createElement('button');
  soundButton.type='button';soundButton.className='format-choice draw-reveal-sound';soundButton.textContent='Activar audio';soundButton.hidden=true;
  const skipButton=document.createElement('button');
  skipButton.type='button';skipButton.className='format-choice draw-reveal-sound';skipButton.textContent='Saltar animación';
  const actions=document.createElement('div');
  actions.className='draw-reveal-actions';actions.append(soundButton,skipButton);
  section.querySelector('.bracket-reveal-header')?.append(actions);
  const ns='http://www.w3.org/2000/svg';
  for(const slot of slots){
    const svg=document.createElementNS(ns,'svg'),rect=document.createElementNS(ns,'rect');
    svg.classList.add('draw-slot-outline');svg.setAttribute('aria-hidden','true');
    rect.setAttribute('pathLength','1');rect.setAttribute('rx','8');rect.setAttribute('x','.75');rect.setAttribute('y','.75');svg.append(rect);slot.append(svg);
    outlines.push(rect);
    if(slot.querySelector('.draw-self'))slot.classList.add('draw-self-slot');
  }
  const columns=[...board.querySelectorAll('.draw-round')];
  const starts=slots.map((slot,index)=>{
    const column=columns.indexOf(slot.closest('.draw-round'));
    return Math.min(column*.42+index*.045,1.12);
  });
  function sizeOutlines(){
    for(let i=0;i<slots.length;i++){
      outlines[i].setAttribute('width',Math.max(0,slots[i].clientWidth-1.5));
      outlines[i].setAttribute('height',Math.max(0,slots[i].clientHeight-1.5));
    }
  }

  function frameBracket(entering){
    if(!canvas || ended || locked)return;
    const viewportHeight=window.visualViewport?.height || window.innerHeight;
    const dialog=section.closest('dialog');
    const topbar=dialog ? 0 : section.closest('.react-app')?.querySelector('.react-topbar')?.offsetHeight || 0;
    const boardTop=board.getBoundingClientRect().top;
    const headerHeight=boardTop-(dialog || section).getBoundingClientRect().top;
    const availableHeight=Math.max(180,viewportHeight-topbar-headerHeight-(dialog ? 48 : 38));
    canvas.style.removeProperty('zoom');
    board.style.maxHeight=availableHeight+'px';
    const styles=getComputedStyle(board);
    const horizontalPadding=parseFloat(styles.paddingLeft)+parseFloat(styles.paddingRight);
    const verticalPadding=parseFloat(styles.paddingTop)+parseFloat(styles.paddingBottom);
    const zoom=Math.max(.32,Math.min(1,
      (board.clientWidth-horizontalPadding-1)/canvas.offsetWidth,
      Math.max(.44,(availableHeight-verticalPadding-1)/canvas.offsetHeight)
    ));
    canvas.style.zoom=String(zoom);
    board.scrollTop=0;
    if(board.scrollWidth>board.clientWidth && sources.length){
      const boxes=sources.map(source=>source.getBoundingClientRect());
      const center=(Math.min(...boxes.map(box=>box.left))+Math.max(...boxes.map(box=>box.right)))/2;
      board.scrollLeft+=center-board.getBoundingClientRect().left-board.clientWidth/2;
    }else board.scrollLeft=0;
    if(entering){
      cameraMotion=canvas.animate([{transform:'scale(.965)',opacity:.78},{transform:'none',opacity:1}],
        {duration:300,easing:'cubic-bezier(.2,.75,.25,1)'});
      if(!dialog && t.createdBySub===accountId){
        const bounds=section.getBoundingClientRect();
        const top=Math.max(topbar+12,(viewportHeight+topbar-bounds.height)/2);
        window.scrollTo({top:window.scrollY+bounds.top-top,behavior:'smooth'});
      }
    }
  }
  const observer=new ResizeObserver(sizeOutlines);
  for(const slot of slots)observer.observe(slot);
  const removal=new MutationObserver(()=>{if(!section.isConnected)cleanup();});
  removal.observe(document.body,{childList:true,subtree:true});

  function seconds(){return clockMode==='audio'?audio.currentTime:clockMode==='silent'?elapsed+(performance.now()-clockStart)*PLAYBACK_RATE/1000:0;}
  function silentClock(){
    if(ended || clockMode==='silent')return;
    elapsed=clockMode==='audio'?audio.currentTime:seconds();clockStart=performance.now();clockMode='silent';
    audio.pause();soundButton.hidden=locked;
  }
  function structure(time){
    const elapsed=Math.min(Math.max(0,time-.3),STRUCTURE_BUILD_SECONDS);
    for(let i=0;i<slots.length;i++){
      const p=clamp((elapsed-starts[i])/.48);
      slots[i].style.setProperty('--draw-outline',1-p);
      slots[i].style.setProperty('--draw-slot-opacity',clamp(p*4));
      slots[i].style.setProperty('--draw-slot-fill',smooth((p-.25)/.75));
    }
    for(let i=0;i<paths.length;i++){
      const p=clamp((elapsed-.65-Math.min(i*.035,.35))/.6);
      paths[i].style.setProperty('--draw-line-dash',1-p);
      paths[i].style.setProperty('--draw-line-opacity',p>0?1:0);
    }
  }
  function markSeen(){
    if(replay || marked || document.hidden || !section.isConnected)return;
    marked=true;seenDraws.add(key);try{localStorage.setItem(key,'1');}catch{}
  }
  function cleanup(){
    if(ended)return;
    ended=true;cancelAnimationFrame(frame);cancelAnimationFrame(cameraFrame);clearTimeout(startDeadline);
    audio.pause();audio.removeAttribute('src');audio.load();listeners.abort();observer.disconnect();removal.disconnect();
    shuffle?.remove();
    for(const rect of outlines)rect.parentElement.remove();
    for(const slot of slots){for(const property of ['--draw-outline','--draw-slot-opacity','--draw-slot-fill'])slot.style.removeProperty(property);}
    for(const path of paths){path.style.removeProperty('--draw-line-dash');path.style.removeProperty('--draw-line-opacity');}
    status.textContent=originalStatus;actions.remove();
    delete section.dataset.revealing;delete section.dataset.drawPhase;section.classList.remove('draw-reveal-paused');
    cameraMotion?.cancel();canvas?.style.removeProperty('zoom');board.style.removeProperty('max-height');
    board.scrollLeft=initialScroll.left;board.scrollTop=initialScroll.top;
    if(activeReveal===cleanup)activeReveal=undefined;
  }
  function tick(){
    if(ended)return;
    if(!section.isConnected){cleanup();return;}
    const time=seconds();
    if(!structureDone){structure(time);structureDone=time>=STRUCTURE_BUILD_SECONDS+.3;}
    if(time>=FINAL_BOOM_SECONDS){
      if(!locked){
        locked=true;section.dataset.drawPhase='locked';
        shuffle?.remove();
        shuffle=undefined;
        status.textContent=originalStatus;soundButton.hidden=true;
      }
      if(time>=FINAL_BOOM_SECONDS+.6)markSeen();
      const finishAt=Number.isFinite(audio.duration)?Math.max(audio.duration,FINAL_BOOM_SECONDS+2.3):FINAL_BOOM_SECONDS+2.3;
      if(time>=finishAt){cleanup();return;}
    }else if(time>=FIRST_BOOM_SECONDS){
      if(section.dataset.drawPhase!=='shuffle'){
        section.dataset.drawPhase='shuffle';
        status.textContent=state.rosterDraw?'Sorteando integrantes':'Sorteando cruces';
        if(canvas)shuffle=createIdentityShuffle(canvas,sources);
      }
      const settle=time>=FINAL_BOOM_SECONDS-SHUFFLE_SETTLE_SECONDS;
      const step=settle ? Number.POSITIVE_INFINITY : Math.floor((time-FIRST_BOOM_SECONDS)/SHUFFLE_INTERVAL_SECONDS);
      if(step!==lastShuffle){lastShuffle=step;shuffle?.move(step,settle);}
    }
    frame=requestAnimationFrame(tick);
  }
  async function play(){
    try{
      await audio.play();
      if(ended){audio.pause();return;}
      clearTimeout(startDeadline);
      if(clockMode==='silent')audio.currentTime=seconds();
      clockMode='audio';soundButton.hidden=true;
      if(document.hidden){resumeAudio=true;audio.pause();}
    }catch{silentClock();}
  }
  soundButton.addEventListener('click',()=>void play(),{signal:listeners.signal});
  audio.addEventListener('error',silentClock,{signal:listeners.signal});
  audio.addEventListener('ended',silentClock,{signal:listeners.signal});
  skipButton.addEventListener('click',()=>{markSeen();cleanup();status.tabIndex=-1;status.focus({preventScroll:true});},{signal:listeners.signal});
  document.addEventListener('visibilitychange',()=>{
    if(ended)return;
    if(document.hidden){
      elapsed=seconds();resumeAudio=clockMode==='audio'&&!audio.paused;audio.pause();cancelAnimationFrame(frame);section.classList.add('draw-reveal-paused');
    }else{
      section.classList.remove('draw-reveal-paused');clockStart=performance.now();
      if(resumeAudio){resumeAudio=false;void play();}
      frame=requestAnimationFrame(tick);
    }
  },{signal:listeners.signal});
  reduced.addEventListener('change',()=>{if(reduced.matches){markSeen();cleanup();}},{signal:listeners.signal});
  window.addEventListener('resize',()=>{
    cancelAnimationFrame(cameraFrame);
    cameraFrame=requestAnimationFrame(()=>frameBracket(false));
  },{signal:listeners.signal});
  window.addEventListener('pagehide',cleanup,{signal:listeners.signal});
  activeReveal=cleanup;section.dataset.revealing='true';section.dataset.drawPhase='anticipation';
  status.textContent=state.rosterDraw?'Sorteo de integrantes':t.teams?'Sorteo de equipos':'Sorteo de participantes';
  structure(0);sizeOutlines();
  cameraFrame=requestAnimationFrame(()=>frameBracket(true));
  const startDeadline=setTimeout(()=>{if(clockMode==='pending')silentClock();},2000);
  void play();frame=requestAnimationFrame(tick);
}
