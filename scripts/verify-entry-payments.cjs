// Prueba integral aislada: base de datos en memoria y Mercado Pago simulado.
// NO lee credenciales reales, NO usa la red, NO crea cobros o torneos del club.
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('node:crypto');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
for(const key of ['TOURNAMENT_TABLE_NAME','PAYMENT_TABLE_NAME','INVITATION_TABLE_NAME','CLAIM_TABLE_NAME','ACCOUNT_TABLE_NAME','PROFILE_TABLE_NAME','BILLING_SETTINGS_TABLE_NAME'])process.env[key]=key;
Object.assign(process.env,{MERCADOPAGO_MODE:'live',MERCADOPAGO_ACCESS_TOKEN:'TEST_ONLY_NO_NETWORK',MERCADOPAGO_WEBHOOK_SECRET:'TEST_ONLY_SIGNATURE',AWS_REGION:'us-east-1'});
const {DynamoDBDocumentClient}=require('@aws-sdk/lib-dynamodb'),tables=new Map(),calls=[],payments=new Map();let checks=0;
const table=name=>{if(!tables.has(name))tables.set(name,new Map());return tables.get(name);},key=k=>JSON.stringify(k),read=(name,id)=>table(name).get(key({id})),put=(name,row)=>table(name).set(key({id:row.id}),structuredClone(row));
function condition(c,item){
 let text=c.ConditionExpression || 'true';const values=c.ExpressionAttributeValues || {},names=c.ExpressionAttributeNames || {},get=attr=>item?.[names[attr] || attr];
 text=text.replace(/attribute_(not_)?exists\(([#\w]+)\)/g,(_,not,attr)=>String(not?get(attr)===undefined:get(attr)!==undefined));
 text=text.replace(/([#\w]+)\s*(<>|<=|>=|=|<|>)\s*(:\w+)/g,(_,attr,op,key)=>{const a=get(attr),b=values[key];return String(a!==undefined && ({'=':a===b,'<>':a!==b,'<':a<b,'>':a>b,'<=':a<=b,'>=':a>=b})[op]);});
 text=text.replace(/\bAND\b/g,'&&').replace(/\bOR\b/g,'||');
 if(!/^[truefals()\s&|]+$/.test(text))throw new Error('Condición de prueba no soportada: '+text);
 return Function('return ('+text+')')();
}

function update(c){const rows=table(c.TableName),k=key(c.Key),item=structuredClone(rows.get(k) || {...c.Key}),values=c.ExpressionAttributeValues || {},names=c.ExpressionAttributeNames || {};
 const expr=c.UpdateExpression || '';for(const match of expr.matchAll(/([#a-zA-Z][\w#]*)\s*=\s*(:\w+)/g))item[names[match[1]] || match[1]]=structuredClone(values[match[2]]);
 if(expr.includes('REMOVE '))for(const attr of expr.split('REMOVE ')[1].split(','))delete item[names[attr.trim()] || attr.trim()];rows.set(k,item);return item;
}
DynamoDBDocumentClient.prototype.send=async function(command){const c=command.input,type=command.constructor.name;
 if(type==='GetCommand')return {Item:structuredClone(table(c.TableName).get(key(c.Key)))};
 if(type==='UpdateCommand'){if(!condition(c,table(c.TableName).get(key(c.Key))))throw Object.assign(new Error('condition'),{name:'ConditionalCheckFailedException'});return {Attributes:update(c)};}
 if(type==='TransactWriteCommand'){
  for(const operation of c.TransactItems){const v=operation.Put || operation.Update || operation.ConditionCheck,item=operation.Put?read(v.TableName,v.Item.id):table(v.TableName).get(key(v.Key));if(!condition(v,item))throw Object.assign(new Error('transaction condition'),{name:'TransactionCanceledException'});}
  for(const operation of c.TransactItems){if(operation.Put)put(operation.Put.TableName,operation.Put.Item);if(operation.Update)update(operation.Update);}return {};
 }
 throw new Error('Operación de prueba no prevista: '+type);
};
global.fetch=async(url,options={})=>{url=String(url);if(!url.startsWith('https://api.mercadopago.com/'))throw new Error('RED BLOQUEADA');calls.push({url,method:options.method,body:options.body?JSON.parse(options.body):null});let result;
 if(url.endsWith('/users/me'))result={id:99,site_id:'MLA',tags:[]};
 else if(url.endsWith('/checkout/preferences'))result={id:'pref-'+calls.length,init_point:'https://www.mercadopago.com.ar/checkout/test-no-network'};
 else if(url.includes('/checkout/preferences/'))result={};
 else if(url.includes('/v1/payments/'))result=payments.get(url.split('/').at(-1));
 if(!result)throw new Error('Respuesta de prueba no prevista');return {ok:true,status:200,json:async()=>structuredClone(result)};
};
const expect=(value,expected)=>{assert.deepEqual(value,expected);checks++;};
(async()=>{
 const {community:leaderboard}=require('../amplify/functions/community.ts');
 const teamEvent={id:'team-result',status:'COMPLETED',createdAt:'2026-11-01T12:00:00Z',decidedAt:'2026-11-01T13:00:00Z',participantIds:['a','b','c','d'],rosterStatuses:Array(4).fill('ACCEPTED'),winnerProfileId:'team-a',teams:JSON.stringify([{id:'team-a',memberIds:['a','b']},{id:'team-b',memberIds:['c','d']}])};
 const teamProfiles=teamEvent.participantIds.map(id=>({id,nickname:id,owner:id+'::'+id,visibility:'PUBLIC'}));
 const teamRanking=await leaderboard({send:async({input})=>{
  if(!input.ProjectionExpression)return {};
  const rows=input.TableName==='PROFILE_TABLE_NAME'?teamProfiles:[teamEvent];
  const fields=input.ProjectionExpression.split(',').map(field=>input.ExpressionAttributeNames?.[field] || field);
  return {Items:rows.map(row=>Object.fromEntries(fields.map(field=>[field,row[field]])))};
 }},'spectator',{action:'COMMUNITY_LEADERBOARD'});
 expect(teamRanking.rows.map(row=>[row.profileId,row.pp]),[['a',35],['b',35],['c',25],['d',25]]);
 const {leagueProgress}=require('../amplify/functions/leagues.ts');
 const singleEvent=(id,rival,decidedAt)=>({...teamEvent,id,name:id,decidedAt,participantIds:['a',rival],rosterStatuses:['ACCEPTED','ACCEPTED'],winnerProfileId:'a',teams:undefined});
 const limitEvents=[
  singleEvent('one','b','2026-11-01T20:00:00Z'),singleEvent('two','c','2026-11-01T21:00:00Z'),
  singleEvent('three','d','2026-11-01T22:00:00Z'),singleEvent('repeated','b','2026-11-01T23:01:00Z'),
  singleEvent('daily-limited','e','2026-11-01T23:59:59Z'),singleEvent('next-day','f','2026-11-02T00:00:00Z'),
 ];
 const progressDb={send:async()=>({Items:structuredClone(limitEvents)})};
 const ownProgress=await leagueProgress(progressDb,'a',undefined,true);
 expect(ownProgress.pp,140);
 expect(ownProgress.history.filter(event=>event.ppDailyLimit).map(event=>event.id),['daily-limited']);
 expect((await leagueProgress(progressDb,'a')).history.some(event=>Object.hasOwn(event,'ppDailyLimit')),false);
 const {participantShareCents,participationPricing}=require('../shared/tournament-pricing.ts');
 const assertShare=(players,minimum,amount)=>expect(participantShareCents(players,minimum),amount);
 assertShare(3,0,33334);
 assertShare(10,0,10000);
 assertShare(11,0,18182);
 assertShare(20,0,10000);
 assertShare(21,0,23810);
 assertShare(64,0,7813);
 assertShare(11,20000,20000);
 assertShare(11,undefined,50000);
 expect(participationPricing({amountCents:0},'LIVE').standardAmountCents,0);
 expect(participationPricing({amountCents:-1},'LIVE').standardAmountCents,50000);
 const {handler:create}=require('../amplify/functions/create-tournament/handler.ts'),{respond}=require('../amplify/functions/respond-invitation/handler.ts'),{prepareEntry}=require('../amplify/functions/billing/entry.ts'),{reconcilePayment}=require('../amplify/functions/billing/common.ts'),{entryCheckoutId,assertEntryPaid}=require('../amplify/functions/billing/entry-policy.ts'),{allEntriesPaid}=require('../shared/tournament-room.ts');
 const webhook=require('../amplify/functions/payment-webhook/handler.ts').handler;
 const subs=['payer-a','payer-b','organizer'],ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 put('BILLING_SETTINGS_TABLE_NAME',{id:'participation',enabled:true,freeEntries:false});
 subs.forEach(sub=>put('ACCOUNT_TABLE_NAME',{id:sub,phoneNumber:'+5491111111111'}));ids.forEach((id,i)=>put('PROFILE_TABLE_NAME',{id,nickname:'Jugador '+i,owner:subs[i]+'::'+subs[i]}));
 const chestTournamentId='10000000-0000-4000-8000-000000000004';
 const decidedAt=Date.parse('2026-11-01T13:00:00Z');
 put('TOURNAMENT_TABLE_NAME',{id:chestTournamentId,name:'Torneo del cofre',status:'COMPLETED',winnerProfileId:ids[0],participantIds:ids,rosterStatuses:['ACCEPTED','ACCEPTED'],decidedAt:new Date(decidedAt).toISOString(),draw:'{}'});
 const chests=new Map();
 const claimDb={send:async command=>{
  const {TableName,Key,Item}=command.input;
  if(command.constructor.name==='GetCommand')return {Item:Key.pk?chests.get(key(Key)):read(TableName,Key.id)};
  if(command.constructor.name==='PutCommand'){chests.set(key({pk:Item.pk,sk:Item.sk}),Item);return {};}
  throw new Error('Operación de cofre inesperada');
 }};
 const action=(action,sub,profileId)=>leaderboard(claimDb,sub,{action:'COMMUNITY_'+action,tournamentId:chestTournamentId,targetProfileId:profileId});
 const realNow=Date.now;
 try{
  Date.now=()=>decidedAt+86400000-1;
  const room=await action('ROOM',subs[0],ids[0]);expect(room.roomClosed,true);expect(room.chestClaimUntil,decidedAt+86400000);expect(room.draw,undefined);
  expect((await action('ROOM','other-account',ids[0])).chestClaimUntil,null);
  await assert.rejects(()=>action('CHEST_CLAIM','other-account',ids[0]),/propios cofres/);checks++;
  expect((await action('CHEST_STATUS',subs[0],ids[0])).expired,false);
  expect((await action('CHEST_CLAIM',subs[0],ids[0])).alreadyClaimed,false);
  expect((await action('CHEST_CLAIM',subs[0],ids[0])).alreadyClaimed,true);
  expect(chests.size,1);
  Date.now=()=>decidedAt+86400000;
  expect((await action('CHEST_STATUS',subs[1],ids[1])).expired,true);
  await assert.rejects(()=>action('CHEST_CLAIM',subs[1],ids[1]),/cerró el plazo/);checks++;
  expect((await action('ROOM',subs[0],ids[0])).chestClaimUntil,null);
  expect([...chests.values()][0].status,'AVAILABLE');
 }finally{Date.now=realNow;}
 const tid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',args={tournamentId:tid,name:'Torneo de prueba local',activity:'Duelo',description:'Reglas de prueba suficientes',format:'DUEL',participantIds:ids,judgeIds:[],arbitrationMode:'ORGANIZER',startsAt:new Date(Date.now()+3600000).toISOString(),timeZone:'America/Argentina/Buenos_Aires'};
 {
 const {tournamentTestBots}=require('../shared/tournament-test-bots.ts');
 const {changeCompetition}=require('../amplify/functions/respond-invitation/competition.ts');
 const {scoreLeagueEvents}=require('../amplify/functions/leagues.ts');
 const {chestClaimDeadline}=require('../shared/tournament-room.ts');
 const {homeActivity,latestChampion}=require('../shared/home-activity.ts');
 const bots=tournamentTestBots.slice(0,4).map(bot=>bot.id);
 const botArgs={...args,tournamentId:crypto.randomUUID(),participantIds:bots,format:'SINGLE_ELIMINATION',manualOrder:bots};
 const createBotTest=(sub,arguments_={})=>create({identity:{sub},arguments:{...botArgs,...arguments_}});
 await assert.rejects(()=>createBotTest(subs[0]),/administrador/);checks++;
 expect(read('TOURNAMENT_TABLE_NAME',botArgs.tournamentId),undefined);
 put('CLAIM_TABLE_NAME',{id:'creator',accountSub:'organizer'});
 const directoryDb={send:async command=>{
  if(command.constructor.name==='GetCommand')return {Item:command.input.Key.id==='creator'?read('CLAIM_TABLE_NAME','creator'):undefined};
  if(command.constructor.name==='ScanCommand')return {Items:[]};
  throw Error('Operación de directorio inesperada');
 }};
 expect((await leaderboard(directoryDb,'organizer',{action:'COMMUNITY_DIRECTORY',status:'INCLUDE_TEST_BOTS'})).profiles.length,64);
 expect((await leaderboard(directoryDb,subs[0],{action:'COMMUNITY_DIRECTORY',status:'INCLUDE_TEST_BOTS'})).profiles,[]);
 expect((await leaderboard(directoryDb,'organizer',{action:'COMMUNITY_DIRECTORY'})).profiles,[]);
 await assert.rejects(()=>createBotTest('organizer',{judgeIds:[bots[0]],arbitrationMode:'JUDGES'}),/sólo|solo pueden participar/);checks++;
 const botReceipt=await createBotTest('organizer',{payerMode:'ORGANIZER'});
 const botRoom=read('TOURNAMENT_TABLE_NAME',botArgs.tournamentId);
 expect([botReceipt.status,botReceipt.amountCents,botRoom.entryFeeCents,botRoom.status],['EXEMPT',0,0,'CHECK_IN']);
 expect(botRoom.participantNames,['bot 1','bot 2','bot 3','bot 4']);
 expect(botRoom.rosterStatuses,Array(4).fill('ACCEPTED'));
 expect(botRoom.entryPaymentStatuses,Array(4).fill('EXEMPT'));
 expect(read('INVITATION_TABLE_NAME',botRoom.id+':0'),undefined);
 const at=Date.parse(botRoom.startsAt);
 const draw=changeCompetition(botRoom,'organizer',[],{action:'DRAW_SCHEDULE'},at);
 expect(JSON.parse(draw.draw).order.map(player=>player.id),bots);
 const swapped=changeCompetition(draw,'organizer',[],{action:'SWAP',fromProfileId:bots[0],toProfileId:bots[3],drawRevision:1,reason:'Prueba de intercambio'},at+1000);
 expect(swapped.status,'READY');
 expect(JSON.parse(swapped.draw).order.map(player=>player.id),[bots[3],bots[1],bots[2],bots[0]]);
 const savedClock=Date.now;
 try{
  put('TOURNAMENT_TABLE_NAME',swapped);
  Date.now=()=>at+125000;
  const result=async (sub,winnerProfileId,matchId)=>respond({identity:{sub},arguments:{tournamentId:swapped.id,winnerProfileId,matchId}});
  await assert.rejects(()=>result(subs[0],bots[3],'w1-1'),/organizador|juez/i);checks++;
  await result('organizer',bots[3],'w1-1');
  await result('organizer',bots[2],'w1-2');
  const ended=await result('organizer',bots[3],'w2-1');
  expect(ended.winnerName,'bot 4');
  expect(ended.status,'COMPLETED');
  expect(homeActivity([ended]),[]);
  expect(latestChampion([ended]),null);
 }finally{Date.now=savedClock;}
 const mixedId=crypto.randomUUID();
 await createBotTest('organizer',{tournamentId:mixedId,participantIds:[bots[0],ids[0]],format:'DUEL',manualOrder:undefined});
 const mixed=read('TOURNAMENT_TABLE_NAME',mixedId);
 expect(mixed.rosterStatuses,['ACCEPTED','PENDING']);
 expect(read('INVITATION_TABLE_NAME',mixedId+':1').entryFeeCents,0);
 await respond({identity:{sub:subs[0]},arguments:{invitationId:mixedId+':1',accept:true,acceptTerms:true,termsVersion:1,acceptOrganizerDecision:true}});
 const acceptedMixed=read('TOURNAMENT_TABLE_NAME',mixedId);
 expect(acceptedMixed.status,'CHECK_IN');
 const finishedMixed={...acceptedMixed,status:'COMPLETED',winnerProfileId:ids[0],decidedAt:new Date().toISOString()};
 expect(chestClaimDeadline(finishedMixed),null);
 expect(scoreLeagueEvents(ids[0],[finishedMixed]).pp,0);
 expect(calls.length,0);
 const unevenId=crypto.randomUUID(),allBots=tournamentTestBots.slice(0,10).map(bot=>bot.id);
 const uneven=[{name:'Norte',memberIds:allBots.slice(0,3),captainId:allBots[0],emblem:'N'},{name:'Sur',memberIds:allBots.slice(3),captainId:allBots[3]}];
 const unevenArgs={...botArgs,tournamentId:unevenId,format:'DUEL',participantIds:allBots,participantLimit:10,teams:JSON.stringify(uneven),manualOrder:[allBots[3],allBots[0]]};
 await assert.rejects(()=>create({identity:{sub:'organizer'},arguments:{...unevenArgs,teams:JSON.stringify([{...uneven[0],captainId:allBots[3]},uneven[1]])}}),/capitán/);checks++;
 const unevenReceipt=await create({identity:{sub:'organizer'},arguments:unevenArgs});
 expect(unevenReceipt.status,'EXEMPT');
 const ready=read('TOURNAMENT_TABLE_NAME',unevenId);
 expect(ready.participantLimit,10);
 expect(JSON.parse(ready.teams).map(team=>[team.memberIds.length,team.captainId]),[[3,allBots[0]],[7,allBots[3]]]);
 expect(JSON.parse(ready.teams)[0].emblem,'N');
 const now=Date.parse(ready.startsAt);
 const teamsDraw=changeCompetition(ready,'organizer',[],{action:'DRAW_ROSTER'},now,undefined,()=>0);
 const revised=JSON.parse(teamsDraw.teams);
 expect(revised.map(team=>team.memberIds.length),[3,7]);
 expect(revised.map(team=>team.captainId),[allBots[0],allBots[3]]);
 expect(revised.flatMap(team=>team.memberIds).sort(),[...allBots].sort());
 assert.notDeepEqual(revised.map(team=>team.memberIds),uneven.map(team=>team.memberIds));checks++;
 expect(JSON.parse(teamsDraw.draw).order.map(player=>player.id),unevenArgs.manualOrder);
 expect(teamsDraw.status,'READY');
 expect(changeCompetition(teamsDraw,'organizer',[],{action:'DRAW_ROSTER'},now),teamsDraw);
 table('CLAIM_TABLE_NAME').delete(key({id:'creator'}));
 }
 const receipt=await create({identity:{sub:'organizer'},arguments:args});expect(receipt.status,'EXEMPT');expect(receipt.amountCents,0);expect(calls.length,0);expect(read('TOURNAMENT_TABLE_NAME',tid).entryFeeCents,50000);
 const retry=await create({identity:{sub:'organizer'},arguments:args});expect(retry.id,receipt.id);expect(calls.length,0);
 await assert.rejects(()=>respond({identity:{sub:subs[0]},arguments:{invitationId:tid+':0',accept:true,acceptTerms:true,termsVersion:1,acceptOrganizerDecision:true}}),/ENTRY_PAYMENT_REQUIRED/);checks++;expect(read('TOURNAMENT_TABLE_NAME',tid).rosterStatuses,['PENDING','PENDING']);
 const values=index=>({invitationId:tid+':'+index,acceptTerms:true,termsVersion:1,acceptOrganizerDecision:true});
 await assert.rejects(()=>prepareEntry('intruder',values(0)),/pertenece/);checks++;expect(calls.length,0);
 await assert.rejects(()=>prepareEntry(subs[0],{...values(0),acceptTerms:false}),/condiciones/);checks++;expect(calls.length,0);
 const first=await prepareEntry(subs[0],values(0));expect(first.amountCents,50000);expect(first.kind,'ENTRY');expect(calls.find(c=>c.body?.items)?.body.items[0].unit_price,500);expect(first.id,entryCheckoutId(tid,ids[0]));
 const preferencesBefore=calls.filter(c=>c.body?.items).length;await prepareEntry(subs[0],values(0));expect(calls.filter(c=>c.body?.items).length,preferencesBefore);
 const payment=(id,invoice)=>({id,external_reference:invoice,collector_id:99,live_mode:true,currency_id:'ARS',transaction_amount:500,transaction_amount_refunded:0,status:'approved',metadata:{proveit_checkout:invoice}});
 payments.set('1001',payment('1001',first.id));
 const noSignature=await webhook({requestContext:{http:{method:'POST'}},headers:{},queryStringParameters:{'data.id':'1001'},body:JSON.stringify({type:'payment',data:{id:'1001'}})});expect(noSignature.statusCode,401);expect(read('PAYMENT_TABLE_NAME',first.id).status,'PENDING');
 const timestamp='1793188800',requestId='test-request',signature=crypto.createHmac('sha256','TEST_ONLY_SIGNATURE').update(`id:1001;request-id:${requestId};ts:${timestamp};`).digest('hex');
 const approved=await webhook({requestContext:{http:{method:'POST'}},headers:{'x-signature':`ts=${timestamp},v1=${signature}`,'x-request-id':requestId},queryStringParameters:{'data.id':'1001'},body:JSON.stringify({type:'payment',data:{id:'1001'}})});expect(approved.statusCode,200);expect(read('PAYMENT_TABLE_NAME',first.id).status,'APPROVED');expect(read('TOURNAMENT_TABLE_NAME',tid).rosterStatuses,['ACCEPTED','PENDING']);expect(read('TOURNAMENT_TABLE_NAME',tid).draw,undefined);
 const second=await prepareEntry(subs[1],values(1));assert.notEqual(first.id,second.id);checks++;
 payments.set('1002',{...payment('1002',second.id),transaction_amount:499});await reconcilePayment('1002');expect(read('PAYMENT_TABLE_NAME',second.id).status,'PENDING');
 payments.set('1002',payment('1002',second.id));await reconcilePayment('1002');const complete=read('TOURNAMENT_TABLE_NAME',tid);expect(complete.status,'CHECK_IN');expect(allEntriesPaid(complete),true);assert.ok(!complete.draw);checks++;
 const revision=complete.membershipRevision;await reconcilePayment('1001');expect(read('TOURNAMENT_TABLE_NAME',tid).membershipRevision,revision);expect(calls.filter(c=>c.body?.items).length,2);
 assert.throws(()=>assertEntryPaid(complete,{role:'PARTICIPANT',profileId:ids[1]},read('PAYMENT_TABLE_NAME',first.id),subs[1],'LIVE'),/corresponde/);checks++;
 // Nuevas condiciones conservan el pago y requieren una aceptación nueva, sin checkout.
 complete.termsVersion=2;complete.rosterStatuses=['PENDING','ACCEPTED'];complete.membershipRevision++;delete complete.draw;complete.status='AWAITING_RESPONSES';put('TOURNAMENT_TABLE_NAME',complete);const invite=read('INVITATION_TABLE_NAME',tid+':0');invite.status='PENDING';invite.termsVersion=2;put('INVITATION_TABLE_NAME',invite);
 await reconcilePayment('1001');expect(read('TOURNAMENT_TABLE_NAME',tid).rosterStatuses[0],'PENDING');
 await respond({identity:{sub:subs[0]},arguments:{invitationId:invite.id,accept:true,acceptTerms:true,termsVersion:2,acceptOrganizerDecision:true}});expect(read('TOURNAMENT_TABLE_NAME',tid).rosterStatuses[0],'ACCEPTED');expect(calls.filter(c=>c.body?.items).length,2);
 payments.set('1001',{...payment('1001',first.id),status:'refunded',transaction_amount_refunded:500});await reconcilePayment('1001');expect(read('PAYMENT_TABLE_NAME',first.id).status,'REVERSED');expect(allEntriesPaid(read('TOURNAMENT_TABLE_NAME',tid)),false);
 payments.set('1002',{...payment('1002',second.id),transaction_amount_refunded:100});await reconcilePayment('1002');expect(read('PAYMENT_TABLE_NAME',second.id).status,'REVERSED');expect(read('TOURNAMENT_TABLE_NAME',tid).entryPaymentStatuses[1],'REVERSED');
 await assert.rejects(()=>respond({identity:{sub:'organizer'},arguments:{tournamentId:tid}}),/pagos/);checks++;
 // Torneo previo sin tarifa individual: continúa sin cobro retroactivo.
 const old=structuredClone(read('TOURNAMENT_TABLE_NAME',tid));delete old.competitionVersion;delete old.competitionState;delete old.entryFeeCents;delete old.entryPaymentStatuses;expect(allEntriesPaid(old),true);
 old.id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';old.rosterStatuses=['PENDING','ACCEPTED'];old.status='AWAITING_RESPONSES';delete old.draw;put('TOURNAMENT_TABLE_NAME',old);put('INVITATION_TABLE_NAME',{...invite,id:old.id+':0',tournamentId:old.id,status:'PENDING'});
 await respond({identity:{sub:subs[0]},arguments:{invitationId:old.id+':0',accept:true,acceptTerms:true,termsVersion:2,acceptOrganizerDecision:true}});expect(read('TOURNAMENT_TABLE_NAME',old.id).status,'READY');
 // El cargo de juez no genera cobro; sigue pendiente el pago de ambos jugadores.
 const judgeId='33333333-3333-4333-8333-333333333333',judgedId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';put('PROFILE_TABLE_NAME',{id:judgeId,nickname:'Juez de prueba',judgeEnabled:true,owner:'organizer::organizer'});
 await create({identity:{sub:'organizer'},arguments:{...args,tournamentId:judgedId,arbitrationMode:'JUDGES',judgeIds:[judgeId]}});
 await respond({identity:{sub:'organizer'},arguments:{invitationId:judgedId+':2',accept:true,acceptTerms:true,termsVersion:1}});expect(read('TOURNAMENT_TABLE_NAME',judgedId).rosterStatuses,['PENDING','PENDING','ACCEPTED']);expect(calls.filter(c=>c.body?.items).length,2);
 // Cambiar reglas o premio invalida asistencia y sorteo, no los pagos acreditados.
 const {changeCompetition}=require('../amplify/functions/respond-invitation/competition.ts'),{competitionState}=require('../shared/competition.ts'),{prizeAction}=require('../amplify/functions/respond-invitation/prize.ts'),{community}=require('../amplify/functions/community.ts');
 const db=DynamoDBDocumentClient.from(new (require('@aws-sdk/client-dynamodb').DynamoDBClient)({}));
 // La confirmación de un pago habilita el sorteo sin un segundo check-in.
 const scheduledAt=Date.parse(complete.startsAt);
 const paidTournament={...complete,rosterStatuses:['ACCEPTED','ACCEPTED'],competitionState:'{}'};
 assert.throws(()=>changeCompetition(paidTournament,'organizer',[],{action:'DRAW_SCHEDULE'},scheduledAt-1),/hora programada/);checks++;
 const paidDraw=changeCompetition(paidTournament,'organizer',[],{action:'DRAW_SCHEDULE'},scheduledAt);
 expect(Date.parse(competitionState(paidDraw).drawnAt),scheduledAt);
 expect(paidDraw.status,'READY');
 const resetId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';let draft={...structuredClone(complete),id:resetId,startsAt:new Date(Date.now()-1000).toISOString(),rosterStatuses:['ACCEPTED','ACCEPTED'],entryPaymentStatuses:['APPROVED','APPROVED'],competitionState:'{}',competitionVersion:4,prizeRevision:0};delete draft.draw;
 for(let i=0;i<2;i++)draft=changeCompetition(draft,subs[i],[ids[i]],{action:'ATTENDANCE',ready:true});put('TOURNAMENT_TABLE_NAME',draft);
 await assert.rejects(()=>prizeAction(db,subs[0],{tournamentId:resetId,prizeTitle:'Una cena',prizeHolder:'Organizador',prizeFundingStatus:'CONFIRMED',prizeRevision:0}),/organizador/);checks++;
 const prize=await prizeAction(db,'organizer',{tournamentId:resetId,prizeTitle:'Una cena',prizeHolder:'Organizador',prizeFundingStatus:'CONFIRMED',prizeRevision:0});
 expect(prize.draw,undefined);expect(competitionState(prize).attendance,{});expect(competitionState(prize).startAt,null);expect(prize.entryPaymentStatuses,['APPROVED','APPROVED']);expect(prize.status,'AWAITING_RESPONSES');expect(prize.prizeFundingStatus,'CONFIRMED');
 // Reconstituir la presencia únicamente en esta base ficticia para probar otro cambio.
 draft={...prize,rosterStatuses:['ACCEPTED','ACCEPTED']};for(let i=0;i<2;i++)draft=changeCompetition(draft,subs[i],[ids[i]],{action:'ATTENDANCE',ready:true});put('TOURNAMENT_TABLE_NAME',draft);
 await community(db,'organizer',{action:'COMMUNITY_TERMS',tournamentId:resetId,description:'Nuevas reglas aceptadas explícitamente'});
 const changed=read('TOURNAMENT_TABLE_NAME',resetId);expect(changed.draw,undefined);expect(competitionState(changed).startAt,null);expect(changed.entryPaymentStatuses,['APPROVED','APPROVED']);expect(changed.rosterStatuses,['PENDING','PENDING']);
 changed.competitionState=JSON.stringify({startAt:new Date(Date.now()-1).toISOString()});put('TOURNAMENT_TABLE_NAME',changed);
 await assert.rejects(()=>prizeAction(db,'organizer',{tournamentId:resetId,prizeTitle:'Otro premio',prizeHolder:'Organizador',prizeFundingStatus:'PENDING',prizeRevision:1}),/antes de comenzar/);checks++;
 await assert.rejects(()=>community(db,'organizer',{action:'COMMUNITY_TERMS',tournamentId:resetId,description:'Cambio después de empezar el torneo'}),/bloqueadas/);checks++;
 const judged=read('TOURNAMENT_TABLE_NAME',judgedId);
 const judgeSub='judge-reviewer';
 put('PROFILE_TABLE_NAME',{...read('PROFILE_TABLE_NAME',judgeId),owner:judgeSub+'::judge'});
 const change={action:'COMMUNITY_TERMS',tournamentId:judgedId,description:'El jurado actualizó las reglas del encuentro'};
 await assert.rejects(()=>community(db,subs[0],change),/juez confirmado/);checks++;
 await community(db,judgeSub,change);
 expect(read('TOURNAMENT_TABLE_NAME',judgedId).rosterStatuses,['PENDING','PENDING','PENDING']);
 for(let i=0;i<judged.rosterStatuses.length;i++){
  const invitation=read('INVITATION_TABLE_NAME',judgedId+':'+i);
  expect(invitation.termsChangedBy,'JUDGE');
  expect(invitation.termsVersion,judged.termsVersion+1);
 }
 await assert.rejects(()=>community(db,judgeSub,change),/juez confirmado/);checks++;
 // La operación pública devuelve una señal mínima y persiste con revisión en la tabla.
 const {handler:resolver}=require('../amplify/functions/respond-invitation/handler.ts');
 const liveId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',live={...draft,id:liveId,competitionState:'{}',membershipRevision:0,rosterStatuses:['ACCEPTED','ACCEPTED'],status:'CHECK_IN'};delete live.draw;put('TOURNAMENT_TABLE_NAME',live);
 await assert.rejects(()=>resolver({fieldName:'tournamentCompetition',identity:{sub:'organizer'},arguments:{tournamentId:liveId,action:'ATTENDANCE',ready:true}}),/propia/);checks++;
 const signal=await resolver({fieldName:'tournamentCompetition',identity:{sub:subs[0]},arguments:{tournamentId:liveId,action:'ATTENDANCE',ready:true}});expect(signal.tournamentId,liveId);expect(Object.keys(signal).sort(),['changedAt','id','status','tournamentId']);expect(read('TOURNAMENT_TABLE_NAME',liveId).membershipRevision,1);
 const signal2=await resolver({fieldName:'tournamentCompetition',identity:{sub:subs[1]},arguments:{tournamentId:liveId,action:'ATTENDANCE',ready:true}});expect(signal2.status,'CHECK_IN');expect(read('TOURNAMENT_TABLE_NAME',liveId).membershipRevision,2);expect(read('TOURNAMENT_TABLE_NAME',liveId).draw,null);
 const drawn=await resolver({fieldName:'tournamentCompetition',identity:{sub:'organizer'},arguments:{tournamentId:liveId,action:'DRAW_SCHEDULE'}});
 expect(drawn.status,'READY');assert.ok(read('TOURNAMENT_TABLE_NAME',liveId).draw);checks++;
 // Gratuidad global: sólo el administrador puede activarla; no se abre MP.
 const {handler:billing}=require('../amplify/functions/billing/handler.ts');put('CLAIM_TABLE_NAME',{id:'creator',accountSub:'organizer'});
 const {handler:adminConsole}=require('../amplify/functions/admin-console/handler.ts');
 const {handler:clubAccount}=require('../amplify/functions/club-account/handler.ts');
 const adminActions=['ACCESS','USERS','USER','AVATAR','MESSAGES','RECORD','FEATURE_TOURNAMENT','SET_CREATION_EXEMPTION','GALLERY_LIST','GALLERY_UPLOAD','GALLERY_SAVE','GALLERY_DELETE','LEAGUE_PRIZE_LIST','LEAGUE_PRIZE_UPLOAD','LEAGUE_PRIZE_SAVE','LEAGUE_PRIZE_REMOVE'];
 const ordinaryAccount={sub:subs[0],username:'organizer'};
 for(const action of adminActions){
  await assert.rejects(()=>adminConsole({identity:ordinaryAccount,arguments:{action}}),/exclusivo del administrador/);checks++;
 }
 await assert.rejects(()=>adminConsole({arguments:{action:'ACCESS'}}),/Iniciá sesión/);checks++;
 expect(JSON.parse(await adminConsole({identity:{sub:'organizer'},arguments:{action:'ACCESS'}})).allowed,true);
 for(const fieldName of ['setClubPhoneOptional','manageClubBadge']){
  await assert.rejects(()=>clubAccount({fieldName,identity:ordinaryAccount,arguments:{profileId:ids[0],phoneOptional:true,code:'VERIFIED',enabled:true}}),/Sólo el Creador/);checks++;
 }
 for(const action of ['COMMUNITY_REPORTS','COMMUNITY_REVIEW']){
  await assert.rejects(()=>community(db,subs[0],{action,status:'CONFIRMED',reason:'Prueba aislada'}),/administrador|Revisión inválida/);checks++;
 }
 await assert.rejects(()=>billing({fieldName:'setTournamentFee',identity:{sub:subs[0]},arguments:{amountCents:50000,enabled:true,freeEntries:true}}),/Sólo/);checks++;
 const free=await billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:70000,enabled:true,freeEntries:true}});expect(free.freeEntries,true);expect(free.participantAmountCents,0);expect(free.standardAmountCents,70000);
 const freeId='ffffffff-ffff-4fff-8fff-ffffffffffff',beforeFree=calls.length;await create({identity:{sub:'organizer'},arguments:{...args,tournamentId:freeId}});expect(read('TOURNAMENT_TABLE_NAME',freeId).entryFeeCents,0);
 for(let i=0;i<2;i++)await respond({identity:{sub:subs[i]},arguments:{invitationId:freeId+':'+i,accept:true,acceptTerms:true,termsVersion:1,acceptOrganizerDecision:true}});
 expect(read('TOURNAMENT_TABLE_NAME',freeId).rosterStatuses,['ACCEPTED','ACCEPTED']);expect(calls.length,beforeFree);expect(allEntriesPaid(read('TOURNAMENT_TABLE_NAME',freeId)),true);
 const paidAgain=await billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:70000,enabled:true,freeEntries:false}});expect(paidAgain.participantAmountCents,70000);expect(read('TOURNAMENT_TABLE_NAME',freeId).entryFeeCents,0);expect(read('TOURNAMENT_TABLE_NAME',tid).entryFeeCents,50000);
 expect((await billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:0,enabled:true}})).standardAmountCents,0);
 await assert.rejects(()=>billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:-1,enabled:true}}),/mínimo/);checks++;
 await billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:70000,enabled:true}});
 put('CLAIM_TABLE_NAME',{id:'creation-exempt:granted-organizer',enabled:true,revision:1});
 const getFee=sub=>billing({fieldName:'getTournamentFee',identity:{sub},arguments:{}});
 expect((await getFee('granted-organizer')).exemptionSource,'ADMIN');
 expect((await getFee('organizer')).exemptionSource,'CREATOR');
 expect((await getFee('other-organizer')).exempt,false);
 const exemptTournamentId='10000000-0000-4000-8000-000000000001';
 const checkoutCount=calls.length;
 const exemptReceipt=await create({identity:{sub:'granted-organizer'},arguments:{...args,payerMode:'ORGANIZER',tournamentId:exemptTournamentId}});
 expect(exemptReceipt.status,'EXEMPT');expect(exemptReceipt.amountCents,0);expect(calls.length,checkoutCount);
 expect(read('TOURNAMENT_TABLE_NAME',exemptTournamentId).entryFeeCents,0);
 expect(read('INVITATION_TABLE_NAME',exemptTournamentId+':0').status,'PENDING');
 const sharedTournamentId='10000000-0000-4000-8000-000000000002';
 await create({identity:{sub:'granted-organizer'},arguments:{...args,payerMode:'PARTICIPANTS',tournamentId:sharedTournamentId}});
 expect(read('TOURNAMENT_TABLE_NAME',sharedTournamentId).entryFeeCents,70000);
 put('CLAIM_TABLE_NAME',{id:'creation-exempt:granted-organizer',enabled:false,revision:2});
 const chargedTournamentId='10000000-0000-4000-8000-000000000003';
 const chargedReceipt=await create({identity:{sub:'granted-organizer'},arguments:{...args,payerMode:'ORGANIZER',tournamentId:chargedTournamentId}});
 expect(chargedReceipt.status,'PENDING');expect(chargedReceipt.amountCents,100000);
 expect(read('TOURNAMENT_TABLE_NAME',chargedTournamentId),undefined);
 expect((await create({identity:{sub:'granted-organizer'},arguments:{...args,payerMode:'ORGANIZER',tournamentId:exemptTournamentId}})).status,'EXEMPT');
 const preserve=await billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:70000,enabled:true,freeEntries:true}});expect(preserve.freeEntries,true);
 await billing({fieldName:'setTournamentFee',identity:{sub:'organizer'},arguments:{amountCents:70000,enabled:true}});expect(read('BILLING_SETTINGS_TABLE_NAME','participation').freeEntries,true);
 process.env.MERCADOPAGO_MODE='test';await require('../amplify/functions/billing/common.ts').assertBillingAccess(subs[0]);checks++;process.env.MERCADOPAGO_MODE='live';
 // Torneo finalizado: eliminación individual, texto obligatorio y permisos del servidor.
 const {handler:maintenance}=require('../amplify/functions/maintenance/handler.ts');const playedId='abababab-abab-4bab-8bab-abababababab';put('TOURNAMENT_TABLE_NAME',{...read('TOURNAMENT_TABLE_NAME',freeId),id:playedId,status:'COMPLETED',winnerProfileId:ids[0],createdBySub:'another-organizer'});
 await assert.rejects(()=>maintenance({fieldName:'deleteClubTournament',identity:{sub:'organizer'},arguments:{tournamentId:playedId}}),/ELIMINAR/);checks++;
 await assert.rejects(()=>maintenance({fieldName:'deleteClubTournament',identity:{sub:subs[0]},arguments:{tournamentId:playedId,confirmation:'ELIMINAR'}}),/organizador/);checks++;
 expect(read('TOURNAMENT_TABLE_NAME',playedId).status,'COMPLETED');
 expect(await maintenance({fieldName:'deleteClubTournament',identity:{sub:'organizer'},arguments:{tournamentId:playedId,confirmation:'ELIMINAR'}}),true);expect(read('TOURNAMENT_TABLE_NAME',playedId).status,'DELETED');expect(read('TOURNAMENT_TABLE_NAME',freeId).status,'CHECK_IN');

 // El QR vence a los cinco minutos y un reintento simultáneo no crea dos órdenes.
 const qrId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const issued=new Date().toISOString(), deadline=new Date(Date.now()+60*60_000).toISOString();
 Object.assign(process.env,{MERCADOPAGO_QR_ACCESS_TOKEN:'TEST_ONLY_QR',MERCADOPAGO_QR_POS_ID:'fake'});
 put('PAYMENT_TABLE_NAME',{id:qrId,createdBySub:'organizer',kind:'CREATION',status:'PENDING',payload:'{}',tournamentName:'Prueba de QR',paymentProvider:'MERCADOPAGO_QR',paymentMode:'LIVE',amountCents:100000,currency:'ARS',createdAt:issued,updatedAt:issued,expiresAt:deadline,qrExternalReference:qrId});
 const orders=new Map();
 const operations=[];
 global.fetch=async(url,options={})=>{
   const path=new URL(url).pathname;
   if(path==='/v1/orders' && options.method==='POST'){
     const body=JSON.parse(options.body);
     const id='ORD'+String(orders.size+1).padStart(15,'0');
     const order={id,external_reference:body.external_reference,currency:'ARS',total_amount:body.total_amount,status:'created',created_date:issued,type_response:{qr_data:'fixture '+id}};
     orders.set(id,order);
     operations.push({action:'create',body});
     return {ok:true,json:async()=>structuredClone(order)};
   }
   const [,orderId,action]=path.match(/^\/v1\/orders\/(ORD\d+)(?:\/(cancel))?$/) || [];
   const order=orders.get(orderId);
   assert.ok(order,'Unexpected simulated provider request');
   if(action==='cancel'){order.status='canceled';operations.push({action,orderId});}
   return {ok:true,json:async()=>structuredClone(order)};
 };
 const refresh=(renewQr)=>billing({fieldName:'checkTournamentPayment',identity:{sub:'organizer'},arguments:{checkoutId:qrId,renewQr}});
 const qrFirst=await refresh(false);
 expect(Date.parse(qrFirst.qrExpiresAt)-Date.parse(issued),300000);
 expect(operations[0].body.expiration_time,'PT5M');
 expect((await refresh(true)).qrPayload,qrFirst.qrPayload);
 expect(orders.size,1);
 const expiredRequest=read('PAYMENT_TABLE_NAME',qrId);
 put('PAYMENT_TABLE_NAME',{...expiredRequest,qrExpiresAt:new Date(Date.now()-1000).toISOString()});
 await Promise.all([refresh(true),refresh(true)]);
 expect(orders.size,2);
 expect(operations.map(({action})=>action),['create','cancel','create']);
 expect(operations[2].body.total_amount,operations[0].body.total_amount);
 assert.notEqual(operations[2].body.external_reference,operations[0].body.external_reference);checks++;
 expect(read('PAYMENT_TABLE_NAME',qrId).qrExternalReference,operations[2].body.external_reference);

 console.log(`${checks} comprobaciones de inscripción correctas. Todos los cobros, tablas y webhooks fueron simulados sin red.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
