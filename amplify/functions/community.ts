import {initialRosterStatus,initialTournamentStatus,isTournamentTestBot,tournamentTestBots} from '../../shared/tournament-test-bots';
import {resetCompetition,competitionHasBegun} from '../../shared/competition';
// Lecturas de perfil filtradas en servidor y reputación basada en eventos reales.
import {DynamoDBDocumentClient,GetCommand,ScanCommand,QueryCommand,PutCommand,UpdateCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {randomUUID} from 'node:crypto';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {assertActiveAccount,assertActiveTournament,roomDeadline,roomIsClosed} from './lifecycle';
import {canClaimTournamentChest,chestClaimDeadline} from '../../shared/tournament-room';
import {leagueProgress,scoreLeagueEvents,ranks} from './leagues';
import {coverAction} from './tournament-cover';
import {drawChestReward} from '../../shared/chest-rewards';
import {loadLeaguePrizes} from './league-prize-media';
const s3=new S3Client({requestChecksumCalculation:'WHEN_REQUIRED'});
const env=(k:string)=>process.env[k]!;
export async function community(db:DynamoDBDocumentClient,sub:string,a:any){
 await assertActiveAccount(sub);
 const owner=(p:any)=>p?.owner?.split('::')[0];
 if(['COMMUNITY_COVER_UPLOAD','COMMUNITY_COVER_URL','COMMUNITY_PRIZE_IMAGE_URL','COMMUNITY_TEAM_IMAGE_URLS'].includes(a.action))return coverAction(db,sub,a);
 const get=async(t:string,id:string)=>(await db.send(new GetCommand({TableName:env(t),Key:{id},ConsistentRead:true}))).Item;
 if(a.action==='COMMUNITY_ROOM'){
  if(typeof a.tournamentId!=='string' || !/^[a-f0-9-]{36}$/i.test(a.tournamentId))throw new Error('Torneo inválido.');
  const t=await get('TOURNAMENT_TABLE_NAME',a.tournamentId);if(!t || t.deletedAt || t.status==='DELETED')return null;assertActiveTournament(t);const serverNow=Date.now();
  if(!roomIsClosed(t,serverNow))return {...t,roomClosesAt:roomDeadline(t),serverNow};
  // Tras el cierre sólo se devuelve el aviso y, al participante, el plazo de su cofre.
  const deadline=chestClaimDeadline(t);
  const eligible=deadline!==null && serverNow<deadline && typeof a.targetProfileId==='string' &&
   canClaimTournamentChest(t,a.targetProfileId) && owner(await get('PROFILE_TABLE_NAME',a.targetProfileId))===sub;
  return {id:t.id,name:t.name,roomClosed:true,roomClosesAt:roomDeadline(t),chestClaimUntil:eligible?deadline:null,serverNow};
 }
 const social=async(pk:string,sk='STATE')=>(await db.send(new GetCommand({TableName:env('SOCIAL_TABLE_NAME'),Key:{pk,sk},ConsistentRead:true}))).Item;
 if(['COMMUNITY_CHESTS','COMMUNITY_OPEN_CHEST','COMMUNITY_CHEST_STATUS','COMMUNITY_CHEST_CLAIM'].includes(a.action)){
  if(typeof a.targetProfileId!=='string' || !/^[\da-f-]{36}$/i.test(a.targetProfileId))throw new Error('Perfil inválido.');
  const p=await get('PROFILE_TABLE_NAME',a.targetProfileId);
  if(!p || owner(p)!==sub)throw new Error('Sólo podés consultar tus propios cofres.');
  const pk='USER#'+sub,table=env('SOCIAL_TABLE_NAME'),creator=await get('CLAIM_TABLE_NAME','creator'),isCreator=creator?.accountSub===sub;
  if(a.action==='COMMUNITY_CHEST_STATUS' || a.action==='COMMUNITY_CHEST_CLAIM'){
   if(typeof a.tournamentId!=='string' || !/^[\da-f-]{36}$/i.test(a.tournamentId))throw new Error('Torneo inválido.');
   const tournament=await get('TOURNAMENT_TABLE_NAME',a.tournamentId);assertActiveTournament(tournament);
   const closesAt=chestClaimDeadline(tournament);
   if(closesAt===null)throw new Error('Este torneo no tiene un cofre disponible para reclamar.');
   if(!canClaimTournamentChest(tournament,a.targetProfileId))throw new Error('Sólo los participantes confirmados pueden reclamar este cofre.');
   const Key={pk,sk:'CHEST#'+tournament.id},existing=(await db.send(new GetCommand({TableName:table,Key,ConsistentRead:true}))).Item;
   if(a.action==='COMMUNITY_CHEST_STATUS')return {claimed:existing?.isTest===false,claimedAt:existing?.isTest===false?existing.claimedAt || existing.awardedAt || null:null,chestClaimUntil:closesAt,expired:Date.now()>=closesAt};
   if(Date.now()>=closesAt)throw new Error('Se cerró el plazo para reclamar el cofre de este torneo.');
   if(existing?.isTest===false)return {claimed:true,alreadyClaimed:true,chestId:tournament.id};
   const now=new Date().toISOString();
   try{
    if(existing?.type==='CHEST')await db.send(new UpdateCommand({TableName:table,Key,UpdateExpression:'SET #status=:available,isTest=:real,claimedAt=:now,awardedAt=:now,sourceTournamentName=:name REMOVE rewardId,rewardName,rewardChance,rewardLabel,openedAt',ConditionExpression:'attribute_exists(pk) AND (attribute_not_exists(isTest) OR isTest=:test)',ExpressionAttributeNames:{'#status':'status'},ExpressionAttributeValues:{':available':'AVAILABLE',':real':false,':test':true,':now':now,':name':String(tournament.name || 'Torneo').slice(0,100)}}));
    else await db.send(new PutCommand({TableName:table,Item:{pk,sk:'CHEST#'+tournament.id,type:'CHEST',sourceTournamentId:tournament.id,sourceTournamentName:String(tournament.name || 'Torneo').slice(0,100),status:'AVAILABLE',isTest:false,claimedAt:now,awardedAt:now},ConditionExpression:'attribute_not_exists(pk)'}));
   }catch(error){
    if((error as Error).name!=='ConditionalCheckFailedException')throw error;
    const latest=(await db.send(new GetCommand({TableName:table,Key,ConsistentRead:true}))).Item;
    if(latest?.isTest===false)return {claimed:true,alreadyClaimed:true,chestId:tournament.id};
    throw new Error('No pudimos guardar el cofre. Actualizá la sala y reintentá.');
   }
   return {claimed:true,alreadyClaimed:false,chestId:tournament.id,claimedAt:now};
  }
  const readChests=async()=>{const rows:any[]=[];let key;do{const page=await db.send(new QueryCommand({TableName:table,KeyConditionExpression:'pk=:pk AND begins_with(sk,:prefix)',ExpressionAttributeValues:{':pk':pk,':prefix':'CHEST#'},ExclusiveStartKey:key,ConsistentRead:true}));rows.push(...(page.Items || []));key=page.LastEvaluatedKey;}while(key);return rows;};
  if(a.action==='COMMUNITY_CHESTS'){
   const rows=(await readChests()).filter(row=>isCreator || row.isTest===false),opened=rows.filter(row=>row.status==='OPENED').sort((x,y)=>String(x.openedAt).localeCompare(String(y.openedAt)));
   return {available:rows.filter(row=>row.status==='AVAILABLE').map(row=>({id:row.sourceTournamentId,awardedAt:row.claimedAt || row.awardedAt,tournamentName:row.sourceTournamentName || 'Cofre de prueba'})).sort((x,y)=>String(x.awardedAt).localeCompare(String(y.awardedAt))),openedCount:opened.length,achievementDate:opened.length>=100?opened[99].openedAt:null,rewards:opened.slice().reverse().map(row=>({id:row.sourceTournamentId,label:row.rewardLabel,rarity:row.rewardName,rarityId:row.rewardId,tournamentName:row.sourceTournamentName || '',openedAt:row.openedAt}))};
  }
  if(typeof a.chestId!=='string' || !/^[\da-f-]{36}$/i.test(a.chestId))throw new Error('Cofre inválido.');
  const Key={pk,sk:'CHEST#'+a.chestId},existing=(await db.send(new GetCommand({TableName:table,Key,ConsistentRead:true}))).Item;
  if(!existing || existing.type!=='CHEST')throw new Error('Ese cofre no está en tu inventario.');
  if(existing.isTest!==false && !isCreator)throw new Error('Ese cofre de prueba sólo está disponible para Capitán.');
  if(existing.status==='OPENED')return {chestId:a.chestId,reward:{id:existing.rewardId,name:existing.rewardName,chance:existing.rewardChance,label:existing.rewardLabel},openedAt:existing.openedAt};
  if(existing.status!=='AVAILABLE')throw new Error('Este cofre no se puede abrir.');
  const reward=drawChestReward(),openedAt=new Date().toISOString();
  try{await db.send(new UpdateCommand({TableName:table,Key,UpdateExpression:'SET #status=:opened,rewardId=:rid,rewardName=:rname,rewardChance=:chance,rewardLabel=:label,openedAt=:now',ConditionExpression:'#status=:available',ExpressionAttributeNames:{'#status':'status'},ExpressionAttributeValues:{':opened':'OPENED',':available':'AVAILABLE',':rid':reward.id,':rname':reward.name,':chance':reward.chance,':label':reward.label,':now':openedAt}}));}
  catch(error){if((error as Error).name!=='ConditionalCheckFailedException')throw error;const latest=(await db.send(new GetCommand({TableName:table,Key,ConsistentRead:true}))).Item;if(latest?.status==='OPENED')return {chestId:a.chestId,reward:{id:latest.rewardId,name:latest.rewardName,chance:latest.rewardChance,label:latest.rewardLabel},openedAt:latest.openedAt};throw new Error('El cofre cambió de estado. Actualizá tu inventario.');}
  return {chestId:a.chestId,reward:{id:reward.id,name:reward.name,chance:reward.chance,label:reward.label},openedAt};
 }
 if(a.action==='COMMUNITY_NOTIFICATIONS'){
  const [state,announcements]=await Promise.all([social('USER#'+sub),db.send(new QueryCommand({TableName:env('SOCIAL_TABLE_NAME'),KeyConditionExpression:'pk=:pk AND begins_with(sk,:prefix)',ExpressionAttributeValues:{':pk':'CLUB_NOTICES',':prefix':'NOTICE#'},Limit:20,ScanIndexForward:false,ConsistentRead:true}))]);
  const requests=await Promise.all((state?.incoming || []).slice(-20).reverse().map(async(ref:any)=>{
   const p=await get('PROFILE_TABLE_NAME',ref.profileId);
   if(!p || p.owner?.split('::')[0]!==ref.sub || await get('CLAIM_TABLE_NAME','deleted-account:'+ref.sub))return null;
   // La foto y el nick son públicos; jamás adjuntar el perfil completo o datos privados.
   return {profileId:p.id,nickname:p.nickname,avatarPath:p.avatarPath || ''};
  }));
  const now=Date.now();
  return {friendRequests:requests.filter(Boolean),announcements:(announcements.Items || []).filter(n=>n.published===true && Number.isFinite(Date.parse(n.publishedAt)) && Date.parse(n.publishedAt)<=now && (!n.expiresAt || Date.parse(n.expiresAt)>now)).map(n=>({id:n.sk,title:String(n.title || '').slice(0,100),message:String(n.message || '').slice(0,250),href:typeof n.href==='string'?n.href:null}))};
 }
 const state=await social('USER#'+sub);
 const admin=(await get('CLAIM_TABLE_NAME','creator'))?.accountSub===sub;
 const visible=async(p:any)=>{
  const target=owner(p);if(!target)return false;
  if(target===sub || p.visibility==='PUBLIC')return true;
  if(!state?.friends?.some((f:any)=>f.sub===target))return false;
  const other=await social('USER#'+target);return Boolean(other?.friends?.some((f:any)=>f.sub===sub));
 };
 const summary=async(id:string,includeComments:boolean)=>{
  // Cada evento tiene una sola entrada histórica y cada votante una sola valoración.
  let key;const rows:any[]=[];
  do{const page=await db.send(new QueryCommand({TableName:env('SOCIAL_TABLE_NAME'),KeyConditionExpression:'pk=:p',ExpressionAttributeValues:{':p':'JUDGE#'+id},ExclusiveStartKey:key,ConsistentRead:true}));rows.push(...(page.Items || []));key=page.LastEvaluatedKey;}while(key);
  const votes=rows.filter(r=>r.sk.startsWith('VOTE#')),positive=votes.filter(r=>r.positive).length;
  let scanKey,events=0;
  do{const page=await db.send(new ScanCommand({TableName:env('TOURNAMENT_TABLE_NAME'),FilterExpression:'#s=:s AND contains(judgeIds,:id) AND attribute_not_exists(deletedAt)',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':s':'COMPLETED',':id':id},ProjectionExpression:'participantIds,judgeIds,rosterStatuses',ExclusiveStartKey:scanKey}));events+=(page.Items || []).filter(t=>!t.rosterStatuses || t.rosterStatuses[t.participantIds.length+t.judgeIds.indexOf(id)]==='ACCEPTED').length;scanKey=page.LastEvaluatedKey;}while(scanKey);
  const comments=includeComments
   ? rows.filter(row=>row.sk.startsWith('COMMENT#') && typeof row.comment==='string')
     .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
     .map(({comment,tournamentName,createdAt})=>({comment,tournamentName,createdAt}))
   : undefined;
  return {comments,events,votes:votes.length,positive,negative:votes.length-positive,stars:votes.length?Math.round((1+4*positive/votes.length)*10)/10:null,confirmedReports:rows.filter(r=>r.sk.startsWith('REPORT#') && r.status==='CONFIRMED').length};
 };
 const clean=async(p:any,reputation=true)=>{
  if(!p || await get('CLAIM_TABLE_NAME','deleted-account:'+owner(p)))return null;
  const canView=await visible(p);
  return {id:p.id,nickname:p.nickname,owner:owner(p)+'::'+owner(p),accountComplete:Boolean(p.accountComplete),visibility:p.visibility==='PUBLIC'?'PUBLIC':'PRIVATE',canView,avatarPath:p.avatarPath || '',judgeEnabled:true,...(canView?{bio:p.bio || '',socialLinks:p.socialLinks || '{}'}:{}),...(reputation?{reputation:await summary(p.id,owner(p)===sub)}:{})};
 };
 if(a.action==='COMMUNITY_BADGES'){
  const badges:any[]=[];let key;
  do{const r=await db.send(new ScanCommand({TableName:env('BADGE_TABLE_NAME'),ExclusiveStartKey:key,ProjectionExpression:'#sub,#code,#label,#color,#effect',ExpressionAttributeNames:{'#sub':'accountSub','#code':'code','#label':'label','#color':'color','#effect':'effect'}}));badges.push(...(r.Items || []));key=r.LastEvaluatedKey;}while(key);return {badges};
 }
 if(a.action==='COMMUNITY_DIRECTORY'){
  let key;try{key=a.cursor?JSON.parse(Buffer.from(a.cursor,'base64url').toString()):undefined;}catch{throw new Error('Página inválida.');}
  if(key && (typeof key.id!=='string' || Object.keys(key).length!==1))throw new Error('Página inválida.');
  const result=await db.send(new ScanCommand({TableName:env('PROFILE_TABLE_NAME'),ConsistentRead:true,Limit:60,ExclusiveStartKey:key}));
  const profiles=(await Promise.all((result.Items || []).map(p=>clean(p,false)))).filter(Boolean);
  if(admin && !a.cursor && a.status==='INCLUDE_TEST_BOTS')profiles.push(...tournamentTestBots);
  return {profiles,cursor:result.LastEvaluatedKey?Buffer.from(JSON.stringify(result.LastEvaluatedKey)).toString('base64url'):null};
 }
 if(a.action==='COMMUNITY_PROFILE')return {profile:await clean(await get('PROFILE_TABLE_NAME',a.targetProfileId))};
 if(a.action==='COMMUNITY_PROGRESS'){
  const p=await get('PROFILE_TABLE_NAME',a.targetProfileId);
  if(!p || await get('CLAIM_TABLE_NAME','deleted-account:'+owner(p)))throw new Error('Perfil no disponible.');
  // El historial y los logros de perfiles privados nunca salen hacia un no amigo.
  if(!await visible(p))return {hidden:true};
  return leagueProgress(db,p.id,owner(p),owner(p)===sub);
 }
 if(a.action==='COMMUNITY_LEAGUE_PRIZES')return {prizes:await loadLeaguePrizes(db,env('SOCIAL_TABLE_NAME'),s3,env('PROFILE_BUCKET_NAME'))};
 if(a.action==='COMMUNITY_LEADERBOARD'){
  const league=typeof a.status==='string'?a.status:'ALL';
  const allowedLeagues=['ALL','Principiante','Ascendente','Maestro','Élite','Sin liga'];
  if(!allowedLeagues.includes(league))throw new Error('Liga inválida.');
  let profileKey,profiles:any[]=[];
  do{const page=await db.send(new ScanCommand({TableName:env('PROFILE_TABLE_NAME'),ProjectionExpression:'id,#owner,nickname,visibility,avatarPath',ExpressionAttributeNames:{'#owner':'owner'},ExclusiveStartKey:profileKey}));profiles.push(...(page.Items || []));profileKey=page.LastEvaluatedKey;}while(profileKey);
  const publicProfiles=profiles.filter(p=>p.visibility==='PUBLIC' && owner(p) && typeof p.nickname==='string');
  let tournamentKey,tournaments:any[]=[];
  do{const page=await db.send(new ScanCommand({TableName:env('TOURNAMENT_TABLE_NAME'),ProjectionExpression:'id,#status,participantIds,teams,judgeIds,rosterStatuses,winnerProfileId,createdAt,decidedAt,creationPaymentStatus,resultKind,entryFeeCents,entryPaymentStatuses,deletedAt',ExpressionAttributeNames:{'#status':'status'},ExclusiveStartKey:tournamentKey}));tournaments.push(...(page.Items || []));tournamentKey=page.LastEvaluatedKey;}while(tournamentKey);
  tournaments=tournaments.filter(t=>!t.deletedAt);
  const rows=publicProfiles.map(p=>{
   const score=scoreLeagueEvents(p.id,tournaments),rank=score.rank;
   const next=ranks[score.index+1];
   return {profileId:p.id,nickname:p.nickname,avatarPath:p.avatarPath || '',pp:score.pp,league:rank?.name || null,division:rank?.division || null,categoryIndex:rank?.categoryIndex ?? -1,divisionIndex:rank?score.index%3:-1,nextMinimum:next?.minimum || null};
  }).filter(row=>league==='ALL' || (league==='Sin liga'?row.league===null:row.league===league))
   .sort((left,right)=>right.categoryIndex-left.categoryIndex || right.divisionIndex-left.divisionIndex || right.pp-left.pp || left.nickname.localeCompare(right.nickname,'es'))
   .map((row,index)=>({...row,position:index+1}));
  let offset=0;
  if(a.cursor){try{if(typeof a.cursor!=='string' || a.cursor.length>256)throw Error();const parsed=JSON.parse(Buffer.from(a.cursor,'base64url').toString());if(parsed.league!==league || !Number.isInteger(parsed.offset) || parsed.offset<0)throw Error();offset=parsed.offset;}catch{throw new Error('Página inválida.');}}
  const pageRows=rows.slice(offset,offset+50),nextOffset=offset+pageRows.length;
  const cursor=nextOffset<rows.length?Buffer.from(JSON.stringify({league,offset:nextOffset})).toString('base64url'):null;
  return {rows:pageRows,cursor,total:rows.length,league};
 }
 if(a.action==='COMMUNITY_UPLOAD'){
  const types:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  if(!types[a.contentType] || !Number.isInteger(a.size) || a.size<1 || a.size>2097152)throw new Error('Usá JPG, PNG o WebP hasta 2 MB.');
  const path='profile-private/'+sub+'/'+randomUUID()+'.'+types[a.contentType];
  return {path,url:await getSignedUrl(s3,new PutObjectCommand({Bucket:env('PROFILE_BUCKET_NAME'),Key:path,ContentType:a.contentType,ContentLength:a.size}),{expiresIn:120})};
 }
 if(a.action==='COMMUNITY_AVATAR'){
  if(typeof a.path!=='string' || !/^(profile-pictures|profile-private)\//.test(a.path) || a.path.length>1024)throw new Error('Foto inválida.');
  let key,found:any;
  // Si conocemos el perfil, la lectura consistente evita esperar el índice.
  if(typeof a.targetProfileId==='string'){
    const direct=await get('PROFILE_TABLE_NAME',a.targetProfileId);
    if(direct?.avatarPath===a.path)found=direct;
  }
  if(!found){
    const indexed=await db.send(new QueryCommand({TableName:env('PROFILE_TABLE_NAME'),IndexName:'byAvatarPath',KeyConditionExpression:'avatarPath=:path',ExpressionAttributeValues:{':path':a.path},Limit:1}));
    found=indexed.Items?.[0];
  }
  // Respaldo sólo durante la propagación del índice después de guardar la foto.
  if(!found)do{const page=await db.send(new ScanCommand({TableName:env('PROFILE_TABLE_NAME'),ConsistentRead:true,FilterExpression:'avatarPath=:path',ExpressionAttributeValues:{':path':a.path},ExclusiveStartKey:key}));found=page.Items?.[0];key=page.LastEvaluatedKey;}while(!found && key);
  if(!found || await get('CLAIM_TABLE_NAME','deleted-account:'+owner(found)))throw new Error('Foto no disponible.');
  return {url:await getSignedUrl(s3,new GetObjectCommand({Bucket:env('PROFILE_BUCKET_NAME'),Key:a.path}),{expiresIn:60})};
 }
 if(a.action==='COMMUNITY_REPORTS'){
  if(!admin)throw new Error('Sólo el administrador revisa reclamos.');
  const r=await db.send(new QueryCommand({TableName:env('SOCIAL_TABLE_NAME'),KeyConditionExpression:'pk=:p',ExpressionAttributeValues:{':p':'JUDGE_REPORTS'},Limit:100,ExclusiveStartKey:a.cursor?{pk:'JUDGE_REPORTS',sk:a.cursor}:undefined,ScanIndexForward:false,ConsistentRead:true}));
  return {reports:r.Items || [],cursor:r.LastEvaluatedKey?.sk || null};
 }
 if(a.action==='COMMUNITY_REVIEW'){
  if(!admin || !['CONFIRMED','DISMISSED'].includes(a.status) || typeof a.reason!=='string' || a.reason.trim().length<5 || a.reason.length>500)throw new Error('Revisión inválida.');
  const report=await social('JUDGE_REPORTS',a.reportId);if(!report)throw new Error('Reclamo inexistente.');
  const now=new Date().toISOString();
  await db.send(new TransactWriteCommand({TransactItems:[
   {Update:{TableName:env('SOCIAL_TABLE_NAME'),Key:{pk:'JUDGE_REPORTS',sk:report.sk},UpdateExpression:'SET #s=:s,reviewReason=:r,reviewedBy=:by,reviewedAt=:now',ConditionExpression:'#s=:pending',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':s':a.status,':r':a.reason.trim(),':by':sub,':now':now,':pending':'PENDING'}}},
   {Update:{TableName:env('SOCIAL_TABLE_NAME'),Key:{pk:'JUDGE#'+report.judgeId,sk:'REPORT#'+report.id},UpdateExpression:'SET #s=:s',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':s':a.status}}}
  ]}));return {ok:true};
 }
 const t=await get('TOURNAMENT_TABLE_NAME',a.tournamentId);assertActiveTournament(t);
 if(!t || t.creationPaymentStatus==='REVERSED')throw new Error('Torneo no disponible.');
 if(['COMMUNITY_JUDGE_COMMENT_TARGETS','COMMUNITY_JUDGE_COMMENT'].includes(a.action)){
  const listing=a.action==='COMMUNITY_JUDGE_COMMENT_TARGETS';
  if(t.status!=='COMPLETED' || !t.judgeIds?.length){
   if(listing)return {judges:[]};
   throw new Error('Podés comentar después de finalizar el torneo.');
  }
  const people=await Promise.all(t.participantIds.map((id:string)=>get('PROFILE_TABLE_NAME',id)));
  const participantIndex=people.findIndex((profile:any)=>owner(profile)===sub);
  if(participantIndex<0 || t.rosterStatuses?.[participantIndex]!=='ACCEPTED'){
   if(listing)return {judges:[]};
   throw new Error('Sólo quienes participaron pueden dejar un comentario.');
  }
  const eligible=async(id:string)=>{
   const judgeIndex=t.judgeIds.indexOf(id);
   if(judgeIndex<0 || t.rosterStatuses?.[t.participantIds.length+judgeIndex]!=='ACCEPTED')return null;
   const judge=await get('PROFILE_TABLE_NAME',id);
   return judge && owner(judge)!==sub ? judge : null;
  };
  const commentKey='COMMENT#'+t.id+'#'+sub;
  if(listing){
   const judges=await Promise.all(t.judgeIds.map(async(id:string)=>{
    const judge=await eligible(id);
    if(!judge)return null;
    const previous=await social('JUDGE#'+id,commentKey);
    return {id,name:judge.nickname,submitted:Boolean(previous)};
   }));
   return {judges:judges.filter(Boolean)};
  }
  if(typeof a.judgeId!=='string' || !await eligible(a.judgeId))throw new Error('Elegí un juez de este torneo distinto de tu cuenta.');
  const comment=typeof a.reason==='string'?a.reason.trim():'';
  if(!comment || comment.length>500)throw new Error('Escribí un comentario de hasta 500 caracteres.');
  const pk='JUDGE#'+a.judgeId;
  try{
   await db.send(new TransactWriteCommand({TransactItems:[
    {ConditionCheck:{TableName:env('TOURNAMENT_TABLE_NAME'),Key:{id:t.id},ConditionExpression:'#s=:completed AND attribute_not_exists(deletedAt)',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':completed':'COMPLETED'}}},
    {Put:{TableName:env('SOCIAL_TABLE_NAME'),Item:{pk,sk:commentKey,tournamentId:t.id,tournamentName:t.name,comment,createdAt:new Date().toISOString()},ConditionExpression:'attribute_not_exists(pk)'}},
   ]}));
  }catch(error){
   if((error as Error).name==='TransactionCanceledException' && await social(pk,commentKey))throw new Error('Ya dejaste un comentario para este juez en este torneo.');
   throw error;
  }
  return {ok:true};
 }
 if(['COMMUNITY_RATE','COMMUNITY_REPORT'].includes(a.action)){
  if(typeof a.judgeId!=='string' || !t.judgeIds?.includes(a.judgeId))throw new Error('Elegí un juez de este torneo.');
  const judge=await get('PROFILE_TABLE_NAME',a.judgeId);if(owner(judge)===sub)throw new Error('El juez no puede valorarse ni reportarse a sí mismo.');
  const people=await Promise.all((t.participantIds || []).map((id:string)=>get('PROFILE_TABLE_NAME',id)));
  const index=people.findIndex(p=>owner(p)===sub);
  if(index<0 || t.rosterStatuses?.[index]!=='ACCEPTED')throw new Error('Sólo participantes confirmados pueden evaluar este evento.');
  const j=t.participantIds.length+t.judgeIds.indexOf(a.judgeId);
  if(t.rosterStatuses?.[j]!=='ACCEPTED')throw new Error('Ese juez no aceptó el cargo.');
  const now=new Date().toISOString();
  if(a.action==='COMMUNITY_RATE'){
   if(t.status!=='COMPLETED' || typeof a.positive!=='boolean')throw new Error('Podés valorar después de finalizar el torneo.');
   try{await db.send(new PutCommand({TableName:env('SOCIAL_TABLE_NAME'),Item:{pk:'JUDGE#'+a.judgeId,sk:'VOTE#'+t.id+'#'+sub,tournamentId:t.id,positive:a.positive,createdAt:now},ConditionExpression:'attribute_not_exists(pk)'}));}
   catch(e){if((e as Error).name==='ConditionalCheckFailedException')throw new Error('Ya valoraste a este juez en este evento.');throw e;}
   return {ok:true};
  }
  if(typeof a.reason!=='string' || a.reason.trim().length<10 || a.reason.length>1000)throw new Error('Explicá el reclamo entre 10 y 1000 caracteres.');
  const id=t.id+'#'+a.judgeId+'#'+sub,report={id,judgeId:a.judgeId,judgeName:judge?.nickname,tournamentId:t.id,tournamentName:t.name,reporterSub:sub,reason:a.reason.trim(),status:'PENDING',createdAt:now};
  try{await db.send(new TransactWriteCommand({TransactItems:[{Put:{TableName:env('SOCIAL_TABLE_NAME'),Item:{...report,pk:'JUDGE_REPORTS',sk:id},ConditionExpression:'attribute_not_exists(pk)'}},{Put:{TableName:env('SOCIAL_TABLE_NAME'),Item:{pk:'JUDGE#'+a.judgeId,sk:'REPORT#'+id,status:'PENDING'},ConditionExpression:'attribute_not_exists(pk)'}}]}));}
  catch(e){if((e as Error).name==='TransactionCanceledException')throw new Error('Ya hay un reclamo tuyo sobre este juez y evento.');throw e;}return {ok:true};
 }
 if(a.action==='COMMUNITY_TERMS'){
  const roster=[...t.participantIds,...(t.judgeIds || []),...(t.treasurerId?[t.treasurerId]:[])];
  const people=await Promise.all(roster.map(id=>isTournamentTestBot(id)?null:get('PROFILE_TABLE_NAME',id)));
  const judge=(t.judgeIds || []).some((_:string,i:number)=>{
   const index=t.participantIds.length+i;
   return t.rosterStatuses?.[index]==='ACCEPTED' && owner(people[index])===sub;
  });
  if((!judge && t.createdBySub!==sub) || t.status==='COMPLETED' || t.winnerProfileId)throw new Error('Sólo el organizador o un juez confirmado puede cambiar las reglas antes del inicio.');
  const termsChangedBy=judge?'JUDGE':'ORGANIZER';
  if(competitionHasBegun(t))throw new Error('El torneo ya comenzó; las condiciones están bloqueadas.');
  const description=String(a.description || '').trim(),conflicts=t.judgeIds.some((id:string)=>t.participantIds.includes(id))?'Un juez también participa.':'';
  if(description.length<10 || description.length>1000 || conflicts.length>500)throw new Error('Reglas entre 10 y 1000 caracteres; conflictos hasta 500.');
  if(t.clubRewards && (conflicts || t.judgeIds.some((id:string)=>t.participantIds.includes(id))))throw new Error('Las recompensas del club requieren jueces independientes.');
  const version=(t.termsVersion || 0)+1,now=new Date().toISOString(),invites:any[]=[];
  const statuses=roster.map(initialRosterStatus);
  for(let i=0;i<roster.length;i++){
   const id=roster[i],p=people[i];if(isTournamentTestBot(id))continue;
   if(!p)throw new Error('Una cuenta ya no está disponible.');
   invites.push({Put:{TableName:env('INVITATION_TABLE_NAME'),Item:{id:t.id+':'+i,tournamentId:t.id,tournamentName:t.name,profileId:id,recipientSub:owner(p),role:i<t.participantIds.length?'PARTICIPANT':id===t.treasurerId && i===roster.length-1?'TREASURER':'JUDGE',rosterIndex:i,status:'PENDING',entryFeeCents:i<t.participantIds.length?(t.entryFeeCents || 0):0,invitedBySub:sub,arbitrationMode:t.arbitrationMode,consentVersion:t.consentVersion || null,termsVersion:version,termsChangedBy,startsAt:t.startsAt,timeZone:t.timeZone,rulesSnapshot:description+'\nPremio: '+(t.prizeTitle || 'Sin anunciar')+' · Responsable: '+(t.prizeHolder || 'Sin declarar')+' · Financia: '+(t.prizeFunder || 'Sin declarar'),conflictsSnapshot:[t.judgeIds.some((id:string)=>t.participantIds.includes(id))?'Un juez también participa.':'',conflicts].filter(Boolean).join(' '),createdAt:now,updatedAt:now,__typename:'TournamentInvitation'}}});
  }
  await db.send(new TransactWriteCommand({TransactItems:[...invites,{Update:{TableName:env('TOURNAMENT_TABLE_NAME'),Key:{id:t.id},UpdateExpression:'SET description=:d,conflicts=:c,termsVersion=:v,rosterStatuses=:r,#s=:s,membershipRevision=:rev,updatedAt=:now,competitionState=:cs REMOVE #draw',ConditionExpression:'attribute_not_exists(deletedAt) AND attribute_not_exists(winnerProfileId) AND (attribute_not_exists(termsVersion) OR termsVersion=:old) AND (attribute_not_exists(membershipRevision) OR membershipRevision=:oldMr)',ExpressionAttributeNames:{'#s':'status','#draw':'draw'},ExpressionAttributeValues:{':cs':resetCompetition(t),':d':description,':c':conflicts,':v':version,':oldMr':t.membershipRevision || 0,':old':t.termsVersion || 0,':r':statuses,':s':initialTournamentStatus(statuses),':rev':(t.membershipRevision || 0)+1,':now':now}}}]}));return {ok:true};
 }
 throw new Error('Operación de comunidad inválida.');
}
