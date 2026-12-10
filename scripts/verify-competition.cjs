// Flujo completo sin red, credenciales, cobros ni notificaciones reales.
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {changeCompetition}=require('../amplify/functions/respond-invitation/competition.ts');
const {competitionState,competitionStart,resetCompetition}=require('../shared/competition.ts');
const {tournamentIsLive}=require('../shared/tournament-room.ts');
const {createDraw}=require('../amplify/functions/respond-invitation/draw.ts');
let checks=0;const ok=(a,b)=>{assert.deepEqual(a,b);checks++;},fail=(fn,pattern)=>{assert.throws(fn,pattern);checks++;};
let now=Date.now();const ids=['a','b','c','d'];
let t={id:'test',createdBySub:'org',competitionVersion:4,competitionState:'{}',format:'SINGLE_ELIMINATION',startsAt:new Date(now).toISOString(),participantIds:ids,participantNames:['Ana','Bruno','Cami','Dante'],judgeIds:['judge'],rosterStatuses:Array(5).fill('ACCEPTED'),entryFeeCents:50000,entryPaymentStatuses:Array(4).fill('APPROVED'),membershipRevision:0,status:'CHECK_IN'};
const deterministic=(t,order)=>createDraw(t,order || ids.map((id,i)=>({id,name:t.participantNames[i]})));
const action=(row,id,ready,time=now)=>changeCompetition(row,'user-'+id,[id],{action:'ATTENDANCE',ready},time,deterministic);
fail(()=>action({...t,entryPaymentStatuses:['PENDING','APPROVED','APPROVED','APPROVED']},'a',true),/inscripciones/);
fail(()=>action({...t,rosterStatuses:['PENDING',...Array(4).fill('ACCEPTED')]},'a',true),/cargos/);
fail(()=>changeCompetition(t,'outsider',[],{action:'ATTENDANCE',ready:true},now),/propia/);
fail(()=>action(t,'a',true,now-1),/horario/);
for(const id of ids.slice(0,3))t=action(t,id,true);
ok(t.draw,null);ok(competitionStart(t),NaN);ok(t.status,'CHECK_IN');
fail(()=>changeCompetition({...t,rosterStatuses:['PENDING',...t.rosterStatuses.slice(1)]},'org',[],{action:'DRAW_SCHEDULE'},now),/cargos/);
t=action(t,'d',true);ok(t.draw,null);ok(competitionStart(t),NaN);
fail(()=>changeCompetition(t,'other',[],{action:'DRAW_SCHEDULE'},now),/organizador/);
fail(()=>changeCompetition(t,'user-a',['a'],{action:'DRAW_FINISH'},now),/preparado/);
fail(()=>changeCompetition(t,'other',[],{action:'DRAW_FINISH'},now),/integrantes/);
t=changeCompetition(t,'org',[],{action:'DRAW_SCHEDULE'},now,deterministic);
ok(competitionState(t).drawnAt,new Date(now).toISOString());
ok(competitionState(t).drawAt,undefined);
ok(changeCompetition(t,'org',[],{action:'DRAW_SCHEDULE'},now+1000),t);
fail(()=>action(t,'a',false,now+1000),/no se puede cancelar/);
ok(changeCompetition(t,'user-b',['b'],{action:'DRAW_FINISH'},now+5000),t);
const original=t.draw,firstStart=competitionStart(t);
ok(firstStart,now+120000);ok(t.status,'READY');ok(tournamentIsLive(t,now+119999),false);ok(tournamentIsLive(t,firstStart),true);
// Repetir la asistencia no vuelve a sortear ni reinicia el reloj.
t=action(t,'d',true,now+1000);ok(t.draw,original);ok(competitionStart(t),firstStart);
fail(()=>changeCompetition(t,'other',[],{action:'SWAP',fromProfileId:'b',toProfileId:'d',reason:'Cambio solicitado',drawRevision:1},now),/organizador/);
fail(()=>changeCompetition(t,'org',[],{action:'SWAP',fromProfileId:'b',toProfileId:'d',reason:'Cambio solicitado',drawRevision:0},now),/cambió/);
const swap={action:'SWAP',fromProfileId:'b',toProfileId:'d',reason:'Balancear el encuentro solicitado',drawRevision:1};
t=changeCompetition(t,'org',[],swap,now+2000,deterministic);let state=competitionState(t);
ok(t.status,'DRAW_APPROVAL');ok(competitionStart(t),NaN);ok(state.originalDraw,original);ok(JSON.parse(t.draw).order.map(p=>p.id),['a','d','c','b']);ok(state.affected.sort(),ids);ok(state.changes.length,1);ok(state.changes[0].before.a[0].rival,'d');ok(state.changes[0].after.a[0].rival,'b');
fail(()=>changeCompetition(t,'org',[],{action:'ACCEPT_DRAW',drawRevision:2},now),/otro jugador/);
fail(()=>changeCompetition(t,'user-a',['a'],{action:'ACCEPT_DRAW',drawRevision:1},now),/cambió/);
for(const id of ids)t=changeCompetition(t,'user-'+id,[id],{action:'ACCEPT_DRAW',drawRevision:2},now+3000,deterministic);
ok(t.status,'READY');ok(competitionStart(t),now+123000);ok(competitionState(t).originalDraw,original);
fail(()=>action(t,'a',false,now+4000),/no se puede cancelar/);
ok(action(t,'a',true,now+5000),t);ok(competitionStart(t),now+123000);ok(competitionState(t).changes.length,1);
fail(()=>action(t,'a',false,now+125000),/comenzó/);
fail(()=>changeCompetition(t,'org',[],{...swap,drawRevision:2},now+125000),/comenzó/);
fail(()=>action({...t,deletedAt:new Date().toISOString()},'a',true),/eliminado/);
fail(()=>action({...t,winnerProfileId:'a'},'a',true),/finalizó/);
const reset=JSON.parse(resetCompetition(t));ok(reset.attendance,{});ok(reset.startAt,null);ok(reset.changes.length,1);ok(reset.originalDraw,null);
// La confirmación usa la misma llave manual que muestra la creación.
const manualOrder=['c','b','a','d'];
const manuallySeeded={...t, status:'CHECK_IN', draw:null, competitionState:JSON.stringify({manualOrder})};
const confirmed=changeCompetition(manuallySeeded,'org',[],{action:'DRAW_SCHEDULE'},now);
const manualDraw=JSON.parse(confirmed.draw);
ok(manualDraw.order.map(({id})=>id),manualOrder);
ok(manualDraw.rounds[0].matches.map(({left,right})=>[left.playerId,right.playerId]),[['c','d'],['b','a']]);
ok(competitionState(confirmed).manualOrder,manualOrder);
ok(JSON.parse(resetCompetition(confirmed)).manualOrder,manualOrder);
const teams=[{id:'a',name:'Equipo A',memberIds:['a','b']},{id:'c',name:'Equipo B',memberIds:['c','d']}];
ok(JSON.parse(createDraw({...t,format:'DUEL',teams:JSON.stringify(teams),competitionState:JSON.stringify({manualOrder:['c','a']})})).order.map(({id})=>id),['c','a']);
fail(()=>createDraw({...manuallySeeded,competitionState:JSON.stringify({manualOrder:['a','a','b','c']})}),/no coincide/);
// Todas las modalidades conservan orden y jugadores al reconstruir posiciones.
for(const format of ['DUEL','ROUND_ROBIN','SINGLE_ELIMINATION','DOUBLE_ELIMINATION','SWISS','FREE_FOR_ALL']){const draw=JSON.parse(deterministic({...t,format},[{id:'d',name:'Dante'},{id:'c',name:'Cami'},{id:'b',name:'Bruno'},{id:'a',name:'Ana'}]));ok(draw.order.map(p=>p.id),['d','c','b','a']);ok(draw.rounds.length>0,true);}
const {historyResult}=require('../shared/tournament-room.ts');
const {scoreLeagueEvents}=require('../amplify/functions/leagues.ts');
const initialTeams=[{id:'a',name:'Norte',memberIds:['a','b','c']},{id:'d',name:'Sur',memberIds:['d'],captainId:'d'}];
const teamRoom={...t,format:'DUEL',draw:null,status:'CHECK_IN',competitionState:'{}',teams:JSON.stringify([...initialTeams.slice(0,1),{...initialTeams[1],memberIds:['d','e']}]),participantIds:['a','b','c','d','e'],participantNames:['a','b','c','d','e'],judgeIds:[],rosterStatuses:Array(5).fill('ACCEPTED'),entryFeeCents:0};
fail(()=>changeCompetition(teamRoom,'other',[],{action:'DRAW_ROSTER'},now),/organizador/);
const shuffled=changeCompetition(teamRoom,'org',[],{action:'DRAW_ROSTER'},now,undefined,()=>0);
ok(shuffled.status,'DRAW_APPROVAL');ok(competitionStart(shuffled),NaN);
const changed=JSON.parse(shuffled.teams);
ok(changed.map(team=>team.memberIds.length),[3,2]);ok(changed[1].captainId,'d');
const approved=competitionState(shuffled).affected.reduce((row,id)=>changeCompetition(row,'user-'+id,[id],{action:'ACCEPT_DRAW',drawRevision:1},now),shuffled);
ok(approved.status,'READY');
const loserEvent={...approved,createdAt:new Date(now).toISOString(),decidedAt:new Date(now).toISOString(),winnerProfileId:'a',runnerUpProfileId:'d',status:'COMPLETED'};
ok(historyResult(loserEvent,'a').placement,2);
ok(scoreLeagueEvents('a',[loserEvent]).pp,25);
console.log(checks+' comprobaciones correctas: asistencia, reloj, permisos, sorteo persistente, cambios transparentes, nueva aceptación y bloqueo al comenzar.');


// Dos clientes completan simultáneamente el mismo sorteo: sólo una escritura gana.
(async()=>{
 const {competitionAction}=require('../amplify/functions/respond-invitation/competition.ts');
 const savedEnv=[process.env.TOURNAMENT_TABLE_NAME,process.env.PROFILE_TABLE_NAME];process.env.TOURNAMENT_TABLE_NAME='qa-tournaments';process.env.PROFILE_TABLE_NAME='qa-profiles';
 try{
  let row={...t,id:'11111111-1111-4111-8111-111111111111',draw:null,status:'CHECK_IN',winnerProfileId:null,competitionState:JSON.stringify({attendance:Object.fromEntries(ids.map(id=>[id,{ready:true}])),drawAt:new Date(Date.now()-1000).toISOString()}),membershipRevision:10},writes=0;
  const db={send:async command=>{const a=command.input;if(command.constructor.name==='GetCommand')return {Item:structuredClone(a.TableName==='qa-tournaments'?row:{id:a.Key.id,owner:'user-'+a.Key.id+'::test'})};if(command.constructor.name==='UpdateCommand'){if(a.ExpressionAttributeValues[':previous']!==row.membershipRevision){const e=new Error('race');e.name='ConditionalCheckFailedException';throw e;}writes++;const v=a.ExpressionAttributeValues;row={...row,status:v[':s'],draw:v[':d'],competitionState:v[':cs'],membershipRevision:v[':next'],updatedAt:v[':now']};return {};}throw new Error('unexpected command');}};
  const results=await Promise.all(['a','b'].map(id=>competitionAction(db,'user-'+id,{tournamentId:row.id,action:'DRAW_FINISH'})));
  ok(writes,1);ok(results[0].draw,results[1].draw);ok(results[0].competitionState,results[1].competitionState);ok(row.membershipRevision,11);console.log('Concurrencia correcta: dos clientes, una escritura y una única llave compartida.');
  const {recordDuelResult}=require('../amplify/functions/respond-invitation/result.ts');
  const {resolveBracket}=require('../shared/tournament-bracket.ts');
  row={...row,format:'ROUND_ROBIN',draw:deterministic({...t,format:'ROUND_ROBIN'}),status:'READY',
    winnerProfileId:undefined,arbitrationMode:'JUDGES',competitionState:JSON.stringify({startAt:new Date(now-1000).toISOString()})};
  const resultDb={send:async command=>{
    const a=command.input;
    if(command.constructor.name==='GetCommand')return {Item:structuredClone(a.TableName==='qa-tournaments'?row:{id:a.Key.id,nickname:'Juez',owner:'user-judge::test'})};
    const v=a.ExpressionAttributeValues;
    if(v[':oldDraw'])ok(v[':oldDraw'],row.draw);
    row={...row,...(v[':draw']?{draw:v[':draw']}:{}),...(v[':winner']?{winnerProfileId:v[':winner'],status:'COMPLETED',runnerUpProfileId:v[':second'],thirdPlaceProfileId:v[':third'],decidedBySub:v[':sub']}:{}),updatedAt:v[':now']};
    return {Attributes:structuredClone(row)};
  }};
  const matchId='rr1-1',match=resolveBracket(JSON.parse(row.draw)).get(matchId);
  const record=(sub,winner,matchId)=>recordDuelResult(resultDb,sub,row.id,winner,'','NORMAL',undefined,undefined,matchId);
  await assert.rejects(()=>record('org',match.left,matchId),/juez designado/);
  const leagueSaved=await record('user-judge',match.left,matchId);
  ok(leagueSaved.status,'READY');ok(leagueSaved.winnerProfileId,undefined);
  ok(JSON.parse(leagueSaved.draw).roundRobinResults[matchId],0);
  ok(resolveBracket(JSON.parse(leagueSaved.draw)).get(matchId).winner,match.left);
  ok((await record('user-judge',match.left,matchId)).draw,leagueSaved.draw);
  await assert.rejects(()=>record('user-judge',match.right,matchId),/ya tiene un resultado/);
  await assert.rejects(()=>record('user-judge','b','rr1-1-inexistente'),/encuentro disponible/);
  const leagueEnd=await record('user-judge',match.left);
  ok(leagueEnd.status,'COMPLETED');ok(leagueEnd.draw,leagueSaved.draw);
  console.log('Todos contra todos: arbitraje, resultado por cruce, reintento y cierre independiente verificados.');

  const {swissRoundCount,swissStandings}=require('../shared/tournament-swiss.ts');
  for (const count of [4, 5, 7, 8, 16, 63, 64]) {
    const players=Array.from({length:count}, (_,i)=>({id:'p'+i,name:'Jugador '+i}));
    row={...row,format:'SWISS',participantIds:players.map(p=>p.id),participantNames:players.map(p=>p.name),
      rosterStatuses:Array(count).fill('ACCEPTED'),judgeIds:[],arbitrationMode:'ORGANIZER',status:'READY',winnerProfileId:undefined,
      entryFeeCents:0,draw:createDraw({...t,format:'SWISS'},players)};
    const seen=new Set(),byes=new Set();
    let lastResult;
    for(let roundNumber=1;roundNumber<=swissRoundCount(count);roundNumber++){
      const draw=JSON.parse(row.draw),round=draw.rounds.at(-1),resolved=resolveBracket(draw);
      ok(draw.rounds.length,roundNumber);
      ok(new Set(round.matches.flatMap(match=>[match.left?.playerId,match.right?.playerId]).filter(Boolean)).size,count);
      if(roundNumber===1){
        await assert.rejects(()=>record('other',players[0].id,round.matches[0].id),/organizador/);
        await assert.rejects(()=>record('org',players[0].id),/encuentro/);
        await assert.rejects(()=>record('org',players[0].id,'r2-1'),/encuentro disponible/);
      }
      for(const match of round.matches){
        const state=resolved.get(match.id);
        if(!state.playable){
          assert(!byes.has(state.winner));byes.add(state.winner);continue;
        }
        const pairing=[state.left,state.right].sort().join('/');
        assert(!seen.has(pairing));seen.add(pairing);
        lastResult=[state.left,match.id];
        await record('org',...lastResult);
      }
      ok(row.status,roundNumber===swissRoundCount(count)?'COMPLETED':'READY');
    }
    const standings=swissStandings(JSON.parse(row.draw)).map(entry=>entry.player.id);
    ok([row.winnerProfileId,row.runnerUpProfileId,row.thirdPlaceProfileId],standings.slice(0,3));
    if(count===8)assert.notEqual(lastResult[0],row.winnerProfileId);
    ok((await record('org',...lastResult)).draw,row.draw);
  }
  console.log('Suizo: rondas, emparejamientos, pases libres, arbitraje y podio automático verificados.');

  const {undoMatchResult}=require('../amplify/functions/respond-invitation/result.ts');
  const knockout=JSON.parse(deterministic({...t,format:'SINGLE_ELIMINATION'}));
  const decidedAt=new Date(now).toISOString();
  knockout.results={'w1-1':{winnerId:'a',decidedBySub:'org',decidedAt}};
  row={...row,format:'SINGLE_ELIMINATION',teams:JSON.stringify(ids.map(id=>({id,name:id,memberIds:[id]}))),arbitrationMode:'ORGANIZER',status:'READY',winnerProfileId:undefined,draw:JSON.stringify(knockout)};
  const undoDb={send:async command=>{
    if(command.constructor.name==='GetCommand')return {Item:structuredClone(row)};
    const values=command.input.ExpressionAttributeValues;
    ok(values[':previous'],row.draw);
    row={...row,draw:values[':next']};
    return {Attributes:row};
  }};
  await assert.rejects(()=>undoMatchResult(undoDb,'other',row.id,'w1-1',decidedAt),/deshacer/);
  await assert.rejects(()=>undoMatchResult(undoDb,'org',row.id,'w1-1','stale'),/deshacer/);
  knockout.results['w2-1']={winnerId:'a',decidedBySub:'org',decidedAt};
  row.draw=JSON.stringify(knockout);
  await assert.rejects(()=>undoMatchResult(undoDb,'org',row.id,'w1-1',decidedAt),/depende/);
  delete knockout.results['w2-1'];
  row.draw=JSON.stringify(knockout);
  ok(JSON.parse((await undoMatchResult(undoDb,'org',row.id,'w1-1',decidedAt)).draw).results,{});
  console.log('Deshacer cruces: permiso, versión, dependencia y reversión verificados.');

 }finally{[process.env.TOURNAMENT_TABLE_NAME,process.env.PROFILE_TABLE_NAME]=savedEnv;}
})().catch(e=>{console.error(e);process.exitCode=1;});
