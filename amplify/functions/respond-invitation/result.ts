import {swissRound,swissRoundCount,swissStandings} from '../../../shared/tournament-swiss';
import {resolveBracket} from '../../../shared/tournament-bracket';
import {competitionStart,usesCompetition,attendanceReady,pendingDrawApprovals} from '../../../shared/competition';
// El resultado 1v1 es definitivo: sólo el árbitro acordado puede registrarlo.
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { assertActiveTournament, roomIsClosed } from '../lifecycle';
import {validatePodium,allEntriesPaid} from '../../../shared/tournament-room';
export async function recordDuelResult(db: DynamoDBDocumentClient, sub: string, tournamentId: string, winnerProfileId: string,resultReason='',resultKind='NORMAL',runnerUpProfileId?:string,thirdPlaceProfileId?:string,matchId?:string) {
  const TableName=process.env.TOURNAMENT_TABLE_NAME!;
  const read=async()=> (await db.send(new GetCommand({TableName,Key:{id:tournamentId},ConsistentRead:true}))).Item;
  const t=await read();
  assertActiveTournament(t);
  if(t?.creationPaymentStatus==='REVERSED')throw new Error('El pago de creación fue revertido. Contactá al administrador.');
  if(!t || !t.participantIds?.length)throw new Error('Torneo inválido.');
  let repairingPrematureCompletion=false;
  if(t.format==='SINGLE_ELIMINATION' && t.winnerProfileId && t.draw){
    try {
      const savedDraw=JSON.parse(t.draw),finalMatchId=savedDraw.rounds?.at(-1)?.matches?.at(-1)?.id;
      repairingPrematureCompletion=Boolean(finalMatchId && !savedDraw.results?.[finalMatchId]);
    } catch {}
    if(repairingPrematureCompletion && roomIsClosed(t))throw new Error('La sala ya cerró; no se puede modificar la llave.');
  }
  if(!['NORMAL','DISPUTED','SANCTION'].includes(resultKind) || typeof resultReason!=='string' || resultReason.length>500 || (resultKind!=='NORMAL' && resultReason.trim().length<10))throw new Error('Los resultados discutidos y las sanciones necesitan un motivo de 10 a 500 caracteres.');
  if(!Number.isFinite(competitionStart(t)) || Date.now()<competitionStart(t) || (usesCompetition(t) && (!attendanceReady(t) || pendingDrawApprovals(t).length>0))) throw new Error('Todavía no llegó el horario de inicio.');
  if(!allEntriesPaid(t))throw new Error('Hay pagos de inscripción pendientes de revisión.');
  let teams:any[]=[];try{teams=JSON.parse(t.teams || '[]');}catch{}
  const competitorIds=teams.length?teams.map(team=>team.id):t.participantIds;
  if(!competitorIds.includes(winnerProfileId)) throw new Error('Elegí uno de los participantes del duelo.');
  let decidedByLabel='Organizador';
  if(t.arbitrationMode==='ORGANIZER') {
    if(t.createdBySub!==sub) throw new Error('En este torneo sólo el organizador puede decidir el resultado.');
  } else {
    const judges=await Promise.all((t.judgeIds || []).map(async(id:string)=>(await db.send(new GetCommand({TableName:process.env.PROFILE_TABLE_NAME!,Key:{id},ConsistentRead:true}))).Item));
    const judge=judges.find(profile=>profile?.owner?.split('::')[0]===sub);
    if(judge && t.rosterStatuses?.[t.participantIds.length+t.judgeIds.indexOf(judge.id)]!=='ACCEPTED')throw new Error('Aceptá las condiciones vigentes antes de registrar resultados.');
    if(!judge) throw new Error('Sólo un juez designado puede registrar el resultado.');
    decidedByLabel='Juez: '+judge.nickname;
  }
  const now=new Date().toISOString();
  let nextDraw:string|undefined;
  let finalMatchId:string|undefined;
  const requestedWinnerId=winnerProfileId;
  const swiss=t.format==='SWISS';
  const leagueMatch=t.format==='ROUND_ROBIN' && Boolean(matchId);
  const matchBasedFormat=t.format==='DOUBLE_ELIMINATION' || t.format==='SINGLE_ELIMINATION';
  if((t.format==='SINGLE_ELIMINATION' || swiss) && !matchId)throw new Error('Elegí un encuentro pendiente de la llave.');
  if((matchBasedFormat && (!t.winnerProfileId || matchId)) || leagueMatch || swiss){
    const draw=JSON.parse(t.draw || '{}');
    const previous=matchId && Object.hasOwn(draw.results || {},matchId)?draw.results[matchId]:null;
    if(previous){
      if(previous.winnerId===winnerProfileId && previous.decidedBySub===sub)return t;
      throw new Error('Este encuentro ya tiene un resultado.');
    }
    if(!matchId || !draw.rounds)throw new Error('Elegí un encuentro de la llave.');
    const match=resolveBracket(draw).get(matchId);
    if(leagueMatch && match?.recorded){
      if(match.winner===winnerProfileId)return t;
      throw new Error('Este encuentro ya tiene un resultado.');
    }
    if(!match?.playable || (winnerProfileId!==match.left && winnerProfileId!==match.right))throw new Error('Elegí un jugador de un encuentro disponible.');
    if(leagueMatch){
      if(resultKind!=='NORMAL' || resultReason.trim())throw new Error('Usá el registro de la sala para resolver un resultado discutido del torneo.');
      draw.roundRobinResults={...draw.roundRobinResults,[matchId]:winnerProfileId===match.left?0:1};
    }else{
      if(swiss && (resultKind!=='NORMAL' || resultReason.trim()))throw new Error('Elegí el ganador del encuentro suizo.');
      draw.results={...draw.results,[matchId]:{winnerId:winnerProfileId,kind:resultKind,reason:resultReason.trim(),decidedBySub:sub,decidedAt:now}};
      finalMatchId=t.format==='SINGLE_ELIMINATION'
        ? draw.rounds.at(-1)?.matches.at(-1)?.id
        : draw.rounds.flatMap((round:any)=>round.matches).find((item:any)=>item.id==='gf-reset')?.id || draw.rounds.flatMap((round:any)=>round.matches).find((item:any)=>item.id==='gf')?.id;
    }
    if(swiss){
      const round=draw.rounds.at(-1);
      if(!round.matches.some((item:any)=>item.id===matchId))throw new Error('Elegí un encuentro de la ronda vigente.');
      const settled=round.matches.every((item:any)=>!item.left || !item.right || Object.hasOwn(draw.results,item.id));
      if(settled){
        if(draw.rounds.length<swissRoundCount(competitorIds.length))draw.rounds.push(swissRound(draw,draw.rounds.length+1));
        else{
          const standings=swissStandings(draw);
          finalMatchId=matchId;
          winnerProfileId=standings[0].player.id;
          runnerUpProfileId=standings[1]?.player.id;
          thirdPlaceProfileId=standings[2]?.player.id;
        }
      }
    }
    nextDraw=JSON.stringify(draw);
    if(!swiss && matchId===finalMatchId){
      runnerUpProfileId=(winnerProfileId===match.left?match.right:match.left) ?? undefined;
      thirdPlaceProfileId=undefined;
    }
  }else if(matchId)throw new Error('Este formato no admite resultados por encuentro.');
  if(teams.length && !runnerUpProfileId && teams.length===2)runnerUpProfileId=teams.find(team=>team.id!==winnerProfileId)?.id;
  const podium=validatePodium(competitorIds,winnerProfileId,runnerUpProfileId,thirdPlaceProfileId);
  const sameResult=(row:any)=>row?.winnerProfileId===winnerProfileId && row.decidedBySub===sub && (row.runnerUpProfileId || null)===podium.runnerUp && (row.thirdPlaceProfileId || null)===podium.thirdPlace;
  // Reintentar la misma decisión es seguro; una distinta nunca pisa la anterior.
  if(t.winnerProfileId && !repairingPrematureCompletion) {
    if(sameResult(t)) return t;
    throw new Error('Este duelo ya tiene un resultado definitivo.');
  }
  if((t.status!=='READY' && !(repairingPrematureCompletion && t.status==='COMPLETED')) || !t.draw || !Array.isArray(t.rosterStatuses) || !t.rosterStatuses.every((state:string)=>state==='ACCEPTED')) throw new Error('Faltan confirmaciones o el sorteo del duelo.');
  const winnerName=teams.find(team=>team.id===winnerProfileId)?.name || t.participantNames[t.participantIds.indexOf(winnerProfileId)];
  const intermediate=Boolean(nextDraw && matchId!==finalMatchId);
  const drawGuard=nextDraw?' AND #draw = :oldDraw':'';
  const drawNames=nextDraw?{'#draw':'draw'}:{};
  const drawValues=nextDraw?{':draw':nextDraw,':oldDraw':t.draw}:{};
  const condition=repairingPrematureCompletion
    ? 'attribute_not_exists(deletedAt) AND winnerProfileId = :legacyWinner AND #status = :completed AND membershipRevision = :revision AND (attribute_not_exists(creationPaymentStatus) OR creationPaymentStatus=:paid OR creationPaymentStatus=:exempt)'+drawGuard
    : 'attribute_not_exists(deletedAt) AND attribute_not_exists(winnerProfileId) AND #status = :ready AND membershipRevision = :revision AND (attribute_not_exists(creationPaymentStatus) OR creationPaymentStatus=:paid OR creationPaymentStatus=:exempt)'+drawGuard;
  const reopenExpression='SET #draw = :draw, updatedAt = :now, #status = :ready REMOVE winnerProfileId, winnerName, decidedBySub, decidedByLabel, decidedAt, resultReason, resultKind, runnerUpProfileId, thirdPlaceProfileId';
  try {
    const result=await db.send(new UpdateCommand({TableName,Key:{id:tournamentId},
      UpdateExpression:intermediate?(repairingPrematureCompletion?reopenExpression:'SET #draw = :draw, updatedAt = :now'):'SET winnerProfileId = :winner, winnerName = :name, decidedBySub = :sub, decidedByLabel = :label, decidedAt = :now, updatedAt = :now, #status = :completed, resultReason=:reason, resultKind=:kind, runnerUpProfileId=:second, thirdPlaceProfileId=:third'+(nextDraw?', #draw = :draw':''),
      ConditionExpression:condition,
      ExpressionAttributeNames:{'#status':'status',...drawNames},
      ExpressionAttributeValues:{...(!repairingPrematureCompletion || intermediate?{':ready':'READY'}:{}),':revision':t.membershipRevision || 0,':paid':'APPROVED',':exempt':'EXEMPT',':now':now,...(repairingPrematureCompletion || !intermediate?{':completed':'COMPLETED'}:{}),...(repairingPrematureCompletion?{':legacyWinner':t.winnerProfileId}:{}),...drawValues,...(intermediate?{}:{':second':podium.runnerUp,':third':podium.thirdPlace,':reason':resultReason.trim(),':kind':resultKind,':winner':winnerProfileId,':name':winnerName,':sub':sub,':label':decidedByLabel})},ReturnValues:'ALL_NEW'}));
    return result.Attributes;
  } catch(error) {
    if((error as Error).name!=='ConditionalCheckFailedException') throw error;
    const latest=await read();
    if(nextDraw && matchId && latest?.draw){
      const saved=JSON.parse(latest.draw);
      const decision=saved.results?.[matchId];
      if(decision?.winnerId===requestedWinnerId && decision.decidedBySub===sub)return latest;
      if(leagueMatch && resolveBracket(saved).get(matchId)?.winner===winnerProfileId)return latest;
    }
    if(!nextDraw && sameResult(latest)) return latest;
    throw new Error('El estado del duelo cambió. Actualizá antes de continuar.');
  }
}

export async function undoMatchResult(db: DynamoDBDocumentClient, sub: string, tournamentId?: string, matchId?: string, decidedAt?: string) {
  if (!tournamentId || !matchId || !decidedAt) throw new Error('Resultado inválido.');
  const TableName=process.env.TOURNAMENT_TABLE_NAME!,Key={id:tournamentId};
  const t=(await db.send(new GetCommand({TableName,Key,ConsistentRead:true}))).Item;
  assertActiveTournament(t);
  if (!t?.teams || !t.draw || t.status!=='READY' || t.winnerProfileId || !['SINGLE_ELIMINATION','DOUBLE_ELIMINATION'].includes(t.format)) throw new Error('Este resultado ya no se puede deshacer.');
  const draw=JSON.parse(t.draw);
  const decision=Object.hasOwn(draw.results || {},matchId)?draw.results[matchId]:null;
  if (!decision || decision.decidedAt!==decidedAt || decision.decidedBySub!==sub) throw new Error('Solo podés deshacer el resultado que registraste.');
  if(t.arbitrationMode==='ORGANIZER' && t.createdBySub!==sub)throw new Error('Solo el organizador puede modificar el resultado.');
  if(t.arbitrationMode==='JUDGES'){
    const judges=await Promise.all(t.judgeIds.map(async(id:string)=>(await db.send(new GetCommand({TableName:process.env.PROFILE_TABLE_NAME!,Key:{id},ConsistentRead:true}))).Item));
    if(!judges.some((profile:any,index:number)=>profile?.owner?.split('::')[0]===sub && t.rosterStatuses[t.participantIds.length+index]==='ACCEPTED'))throw new Error('Solo un juez confirmado puede modificar el resultado.');
  }
  const dependent=new Set([matchId]);
  for(const round of draw.rounds)for(const match of round.matches){
    if(![match.left,match.right].some(slot=>dependent.has(slot?.source)))continue;
    if(Object.hasOwn(draw.results,match.id))throw new Error('Deshacé primero el resultado que depende de este cruce.');
    dependent.add(match.id);
  }
  delete draw.results[matchId];
  const now=new Date().toISOString();
  try{
    return (await db.send(new UpdateCommand({TableName,Key,
      UpdateExpression:'SET #draw=:next, updatedAt=:now',
      ConditionExpression:'#draw=:previous AND #status=:ready AND attribute_not_exists(winnerProfileId) AND attribute_not_exists(deletedAt) AND membershipRevision=:revision',
      ExpressionAttributeNames:{'#draw':'draw','#status':'status'},
      ExpressionAttributeValues:{':next':JSON.stringify(draw),':previous':t.draw,':now':now,':ready':'READY',':revision':t.membershipRevision || 0},
      ReturnValues:'ALL_NEW',
    }))).Attributes;
  }catch(error){
    if((error as Error).name!=='ConditionalCheckFailedException')throw error;
    throw new Error('La llave cambió. Actualizá y volvé a intentar.');
  }
}
