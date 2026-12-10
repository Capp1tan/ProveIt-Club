import {competitionState,usesCompetition,competitionStart,pendingDrawApprovals,attendanceReady,hasManualDraw} from '../shared/competition.ts';
import {canDrawTeamMembers,tournamentTeams} from '../shared/tournament-teams.ts';
import {allEntriesPaid} from '../shared/tournament-room.ts';
import {tournamentCompetition} from './tournaments-api.js';
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
export function attendancePanel(t,{sub,profiles,onChanged,positionTools,now=Date.now()}){
 if(!usesCompetition(t) || t.winnerProfileId)return null;
 if(!allEntriesPaid(t) || !t.rosterStatuses?.every(v=>v==='ACCEPTED'))return null;
 const shared=t.format==='FREE_FOR_ALL',teams=tournamentTeams(t.teams);
 const manual=hasManualDraw(t),s=competitionState(t),root=el('section','','competition-actions rl-card'),mine=t.participantIds.find(id=>profiles.get(id)?.owner?.split('::')[0]===sub),start=competitionStart(t);
 if(Number.isFinite(start) && now>=start)return null;
 const message=el('p','','field-help');message.setAttribute('role','status');
 async function act(action,values,context=root,feedback=message){
  if(context.dataset.competitionBusy)return;
  const buttons=[...context.querySelectorAll('button:not(:disabled)')];
  context.dataset.competitionBusy='true';buttons.forEach(button=>button.disabled=true);feedback.textContent='Guardando…';
  try{await tournamentCompetition(t.id,action,values);document.activeElement?.blur();await onChanged();}
  catch(e){feedback.textContent=e.message;buttons.forEach(button=>button.disabled=false);}
  finally{delete context.dataset.competitionBusy;}
 }
 if(!t.draw){
  if(attendanceReady(t) && sub===t.createdBySub){
   const draw=el('button',shared?'Preparar prueba':manual?'Confirmar cruces elegidos':teams.length?'Sortear cruces entre equipos':'Sortear participantes','primary-button');
   draw.type='button';draw.dataset.drawSchedule='';
   draw.disabled=now<Date.parse(t.startsAt);
   draw.addEventListener('click',()=>void act('DRAW_SCHEDULE',{}));
   root.append(draw);
   if(canDrawTeamMembers(teams)){
    const shuffle=el('button','Sortear integrantes entre equipos','format-choice');
    shuffle.type='button';shuffle.dataset.drawSchedule='';shuffle.disabled=draw.disabled;
    shuffle.addEventListener('click',()=>void act('DRAW_ROSTER',{}));
    root.append(shuffle,el('p','Se conservan los tamaños y los capitanes. Si se modifica un equipo, sus integrantes confirman la nueva distribución.','field-help'));
   }
   root.append(el('p',shared?'La prueba se puede preparar a la hora programada.':manual?'La llave elegida se habilita a la hora programada.':'El sorteo se habilita a la hora programada.','field-help'));
  }else root.append(el('p',shared?'El organizador preparará la prueba.':manual?'Se usarán los cruces elegidos por el organizador.':'El organizador sorteará los cruces.'));

 }

 const pending=pendingDrawApprovals(t,s);
 if(pending.length){root.append(el('p',s.rosterDraw?'Confirmá la distribución de equipos para iniciar el torneo.':'La llave fue modificada. Inicio detenido hasta que los afectados acepten su nueva posición.','tournament-notice'));if(mine && pending.includes(mine)){const accept=el('button',s.rosterDraw?'Acepto mi equipo':'Acepto la llave modificada','primary-button');accept.type='button';accept.addEventListener('click',()=>void act('ACCEPT_DRAW',{drawRevision:s.revision}));root.append(accept);}}
 if(t.draw && !shared && sub===t.createdBySub){
 const details=el('details','','draw-position-tools'),summary=el('summary','Cambiar posiciones antes del inicio'),form=el('form','','community-form'),from=el('select'),to=el('select'),reason=el('input');
 const feedback=el('p','','field-help');feedback.setAttribute('role','status');
 const competitors=teams.length?teams.map(team=>({id:team.id,name:team.name})):t.participantIds.map((id,i)=>({id,name:t.participantNames[i]}));
 for(const field of [from,to]){const none=el('option',teams.length?'Elegí un equipo':'Elegí un participante');none.value='';field.append(none);competitors.forEach(({id,name})=>{const o=el('option',name);o.value=id;field.append(o);});field.required=true;}
 for(const [label,field] of [[teams.length?'Equipo que se mueve':'Primera posición',from],[teams.length?'Intercambiar con el equipo':'Intercambiar con',to],['Motivo visible para todos',reason]]){const l=el('label',label);l.append(field);form.append(l);}reason.required=true;reason.minLength=5;reason.maxLength=250;
 const submit=el('button','Registrar intercambio','format-choice');submit.type='submit';form.append(submit,feedback);
 form.addEventListener('submit',e=>{
  e.preventDefault();
  if(from.value===to.value){feedback.textContent=teams.length?'Elegí dos equipos distintos.':'Elegí dos personas distintas.';return;}
  if(!confirm('Este cambio quedará visible y detendrá el inicio hasta que los afectados acepten. ¿Continuar?'))return;
  void act('SWAP',{fromProfileId:from.value,toProfileId:to.value,reason:reason.value,drawRevision:s.revision},details,feedback);
 });
 details.append(summary,form);(positionTools || root).append(details);
 }
 // Participants without pending approvals have no post-draw actions; omit the empty card.
 if(root.childElementCount===0)return null;
 root.append(message);return root;
}
export function drawAudit(t,{onReplay}={}){
 if(!usesCompetition(t))return null;const s=competitionState(t);if(!s.originalDraw)return null;
 const root=el('details','','tournament-panel draw-audit');root.append(el('summary',hasManualDraw(t)?'Llave original y cambios de posiciones':'Sorteo original y cambios de posiciones'));
 const original=JSON.parse(s.originalDraw);
 if(onReplay && s.drawnAt && (!hasManualDraw(t) || s.rosterDraw)){
  const replay=el('button','Volver a ver la animación','format-choice draw-replay-trigger');
  replay.type='button';replay.addEventListener('click',()=>onReplay(original));root.append(replay);
 }
 const names=Object.fromEntries(t.participantIds.map((id,i)=>[id,t.participantNames[i]]));let teams=[];try{teams=JSON.parse(t.teams || '[]');}catch{};for(const team of teams)names[team.id]=team.name;
 if(s.rosterDraw){
  const display=new Map(t.participantIds.map((id,i)=>[id,t.participantNames[i]]));
  root.append(el('h3','Sorteo de integrantes'));
  for(const team of teams){
   const before=s.rosterDraw.before.find(row=>row.id===team.id);
   if(!before)continue;
   const card=el('article','','draw-change');
   card.append(el('strong',team.name),el('p','Antes: '+before.memberIds.map(id=>display.get(id) || id).join(' · ')),el('p','Después: '+team.memberIds.map(id=>display.get(id) || id).join(' · ')));root.append(card);
  }
 }
 const list=el('ol');original.order.forEach(p=>list.append(el('li',p.name)));root.append(el('h3',hasManualDraw(t)?'Orden elegido al crear el torneo':'Orden original del sorteo'),list);
 // Los encuentros originales muestran contra quién había tocado jugar.
 for(const round of original.rounds){for(const m of round.matches){const a=m.left?.playerId,b=m.right?.playerId;if(a || b)root.append(el('p',round.name+': '+(names[a] || 'Pase libre')+' vs '+(names[b] || 'Pase libre')));}}
 if(!s.changes?.length)root.append(el('p','El organizador no cambió ninguna posición.'));
 for(const change of s.changes || []){const card=el('article','','draw-change');card.append(el('strong',(names[change.from] || 'Participante')+' ↔ '+(names[change.to] || 'Participante')),el('p',change.reason),el('small',new Date(change.at).toLocaleString()+' · registrado por el organizador'));
 for(const id of Object.keys(change.before || {})){if(JSON.stringify(change.before[id])!==JSON.stringify(change.after?.[id])){const rivals=items=>(items || []).map(m=>names[m.rival] || (m.rivals || []).map(v=>names[v]).join(', ') || 'Pase libre').join(' / ');card.append(el('p',names[id]+': '+rivals(change.before[id])+' → '+rivals(change.after?.[id])));}}root.append(card);}
 return root;
}
export {animateDraw,cancelDrawReveal} from './tournament-draw-reveal.js';

function celebrateWinner(target){
 const rect=target.getBoundingClientRect();
 if(rect.bottom<0 || rect.top>innerHeight || rect.right<0 || rect.left>innerWidth)return;
 const burst=el('div','','winner-confetti');
 burst.setAttribute('aria-hidden','true');
 burst.style.left=rect.left+rect.width/2+'px';
 burst.style.top=rect.top+rect.height/2+'px';
 const palette=['#ff547d','#ffd44d','#58d4ff','#a887ff','#69e597','#ff8752'];
 const animations=[];
 document.body.append(burst);
 for(let i=0;i<42;i++){
  const piece=el('span');
  piece.style.backgroundColor=palette[i%palette.length];
  piece.style.width=4+Math.random()*4+'px';
  piece.style.height=5+Math.random()*7+'px';
  if(i%5===0)piece.style.borderRadius='50%';
  const x=(Math.random()-.5)*330, lift=55+Math.random()*105;
  const spin=(Math.random()-.5)*850;
  burst.append(piece);
  animations.push(piece.animate([
   {transform:'translate(0,0) rotate(0)',opacity:1},
   {transform:`translate(${x*.7}px,${-lift}px) rotate(${spin*.45}deg)`,opacity:1,offset:.42},
   {transform:`translate(${x}px,${40+Math.random()*115}px) rotate(${spin}deg)`,opacity:0}
  ],{duration:1450+Math.random()*700,fill:'both',easing:'cubic-bezier(.16,.75,.35,1)'}).finished);
 }
 void Promise.allSettled(animations).then(()=>burst.remove());
}

export function animateWinner(section,winnerId){
 if(document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const target=section.querySelector('.bracket-champion');
 if(!target)return;
 const source=[...section.querySelectorAll('.draw-player[data-player-id]')]
  .findLast(slot=>slot!==target && slot.dataset.playerId===winnerId);
 const end=target.getBoundingClientRect(),start=source?.getBoundingClientRect();
 if(!source || !start?.width || !start?.height){celebrateWinner(target);return;}

 // Fly a decorative copy so the real winner slot and SVG connector stay still.
 const flight=source.cloneNode(true);
 flight.classList.add('winner-flight');flight.setAttribute('aria-hidden','true');flight.inert=true;
 Object.assign(flight.style,{position:'fixed',zIndex:'1900',left:start.left+'px',top:start.top+'px',width:start.width+'px',height:start.height+'px',margin:'0',boxSizing:'border-box',transformOrigin:'top left',pointerEvents:'none'});
 const priorOpacity=target.style.opacity;target.style.opacity='0';section.append(flight);
 const movement=flight.animate([
  {opacity:1,transform:'translate(0,0) scale(1)'},
  {opacity:1,transform:`translate(${end.left-start.left}px,${end.top-start.top}px) scale(${end.width/start.width},${end.height/start.height})`}
 ],{duration:720,easing:'cubic-bezier(.22,1,.36,1)',fill:'both'});
 const finish=()=>{target.style.opacity=priorOpacity;flight.remove();};
 void movement.finished.then(()=>{
  finish();
  if(target.isConnected && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches)celebrateWinner(target);
 },finish);

}
