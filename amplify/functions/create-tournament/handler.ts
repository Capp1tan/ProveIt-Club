// Esta función es la puerta de escritura. Las reglas se comprueban en AWS,
// aunque alguien intente saltarse el formulario del navegador.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';

import { read,fee,creationExemption,assertBillingAccess,isCreator,ensureCheckout,publicCheckout } from '../billing/common';
import { assertVerifiedPhone, assertActiveAccount } from '../lifecycle';
import { validateCover } from '../tournament-cover';
import { participantShareCents, tournamentCreationCostCents } from '../../../shared/tournament-pricing';

import { initialRosterStatus, initialTournamentStatus, isTournamentTestBot, tournamentTestBot } from '../../../shared/tournament-test-bots';

import {SWISS_MIN_COMPETITORS} from '../../../shared/tournament-swiss';

import {teamColor,type TournamentTeam} from '../../../shared/tournament-teams';

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const formats = new Set(['DUEL', 'ROUND_ROBIN', 'SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION', 'SWISS', 'FREE_FOR_ALL']);
type Arguments = {
  tournamentId: string; name: string; activity: string; format: string;
  payerMode?:string;
  description?: string | null; conflicts?:string; participantIds: string[]; judgeIds: string[];
  overview?:string;coverPath?:string;prizeImagePath?:string;participantLimit?:number;prizeExpected?:boolean;
  teams?:string;
  manualOrder?:string[];
  prizeType?:string;prizeTitle?:string;prizeDescription?:string;prizeHolder?:string;prizeFunder?:string;
  treasurerId?: string | null;
  arbitrationMode: string; startsAt: string; timeZone: string; acceptOrganizerDecision?: boolean;
};
export const handler = async (event: { arguments: Arguments; identity?: { sub?: string } }) => {
  const sub = event.identity?.sub;
  if (!sub) throw new Error('Iniciá sesión para crear un torneo.');
  await assertActiveAccount(sub);
  await assertVerifiedPhone(sub);
  const args = event.arguments;
  await assertBillingAccess(sub);
  if (/^[0-9a-f-]{36}$/i.test(args.tournamentId || '')) {
    const previous=await read('PAYMENT_TABLE_NAME',args.tournamentId);
    if(previous)return ensureCheckout(previous,sub);
    if(await read('TOURNAMENT_TABLE_NAME',args.tournamentId))throw new Error('Ese identificador ya corresponde a un torneo. Abrí un nuevo formulario.');
  }
  const pricing=await fee();
  if(!pricing.enabled)throw new Error('La creación de torneos está pausada temporalmente.');
  const text = (value: unknown, min: number, max: number, label: string) => {
    if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
      throw new Error(`${label}: usá entre ${min} y ${max} caracteres.`);
    }
    return value.trim();
  };
  if (!['ORGANIZER','JUDGES'].includes(args.arbitrationMode)) throw new Error('Elegí si el torneo tendrá juez.');
  const noJudge = args.arbitrationMode === 'ORGANIZER';
  const timestamp = Date.parse(args.startsAt);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== args.startsAt || timestamp <= Date.now()) throw new Error('Elegí una fecha y hora futuras válidas.');
  if (typeof args.timeZone !== 'string' || args.timeZone.length > 80) throw new Error('Zona horaria inválida.');
  try { new Intl.DateTimeFormat('es', { timeZone: args.timeZone }).format(new Date(timestamp)); }
  catch { throw new Error('Elegí una zona horaria válida.'); }
  const name = text(args.name, 3, 80, 'Nombre');
  const activity = text(args.activity, 2, 80, 'Actividad');
  const description = text(args.description ?? '',10,1000,'Reglas');
  const overview=text(args.overview ?? '',0,500,'Descripción');
  const conflicts='';
  if (!formats.has(args.format)) throw new Error('Elegí un formato válido.');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.tournamentId)) {
    throw new Error('Identificador de torneo inválido.');
  }
  const ids = (value: unknown, min: number, max: number, label: string): string[] => {
    if (!Array.isArray(value) || value.length < min || value.length > max || value.some(id => typeof id !== 'string' || !id || id.length > 128)) {
      throw new Error(`${label}: seleccioná entre ${min} y ${max} cuentas.`);
    }
    return value;
  };
  const participantIds = ids(args.participantIds, 2, 64, 'Participantes');
  const botTest = participantIds.some(isTournamentTestBot);
  if (botTest && !await isCreator(sub)) throw new Error('Solo el administrador puede invitar bots de prueba.');
  const freeEntries = botTest || pricing.freeEntries;
  let teams: TournamentTeam[]=[];
  if(args.teams){
    let parsed:any;try{parsed=JSON.parse(args.teams);}catch{throw new Error('La distribución de equipos no es válida.');}
    if(!Array.isArray(parsed) || parsed.length<2 || parsed.length>participantIds.length)throw new Error('Elegí al menos dos equipos, con un integrante como mínimo en cada uno.');
    teams=await Promise.all(parsed.map(async (team:any)=>{
      const name=typeof team?.name==='string'?team.name.trim():'';
      const memberIds=team?.memberIds;
      if(!name || name.length>40 || !Array.isArray(memberIds) || !memberIds.length || memberIds.some((id:any)=>typeof id!=='string' || !participantIds.includes(id)))throw new Error('Cada equipo necesita un nombre y al menos un integrante invitado.');
      const captainId=team.captainId || undefined;
      if(captainId && !memberIds.includes(captainId))throw new Error('El capitán debe pertenecer a su equipo.');
      const emblem=text(team.emblem ?? '',0,16,'Emblema');
      const imagePath=await validateCover(team.imagePath,sub,args.tournamentId);
      return {id:memberIds[0],name,memberIds,...(captainId?{captainId}:{}),...(emblem?{emblem}:{}),...(teamColor(team.color)?{color:team.color}:{}),...(imagePath?{imagePath}:{})};
    }));
    const teamMembers=teams.flatMap(team=>team.memberIds);
    if(new Set(teamMembers).size!==teamMembers.length || teamMembers.length!==participantIds.length || participantIds.some(id=>!teamMembers.includes(id)))throw new Error('Cada participante debe pertenecer a un solo equipo.');
  }
  const competitionCount=teams.length || participantIds.length;
  const competitorIds=teams.length?teams.map(team=>team.id):participantIds;
  const manualOrder=args.manualOrder;
  if(manualOrder!=null && (!Array.isArray(manualOrder) || manualOrder.length!==competitorIds.length ||
    new Set(manualOrder).size!==competitorIds.length || manualOrder.some(id=>!competitorIds.includes(id)) ||
    args.format==='FREE_FOR_ALL' || args.format==='SWISS'))throw new Error('Revisá las posiciones elegidas para la llave.');

  const payerMode=args.payerMode || 'PARTICIPANTS';
  if(!['ORGANIZER','PARTICIPANTS'].includes(payerMode))throw new Error('Elegí quién cubre el costo del torneo.');
  const participantLimit=args.participantLimit ?? participantIds.length;
  if(!Number.isInteger(participantLimit) || participantLimit<2 || participantLimit>64 || participantLimit!==participantIds.length)throw new Error('Completá todas las invitaciones del cupo elegido.');
  if(args.prizeExpected!==undefined && typeof args.prizeExpected!=='boolean')throw new Error('Indicá si se prevé un premio.');
  const prizeType=args.prizeType || 'OTHER';
  if(!['MONEY','SURPRISE','FOOD','TECH','CLOTHING','EXPERIENCE','OTHER'].includes(prizeType))throw new Error('Elegí un tipo de premio válido.');
  const prizeTitle=text(args.prizeTitle ?? '',0,120,'Premio'),prizeDescription=text(args.prizeDescription ?? '',0,1200,'Detalle del premio');
  const prizeHolder=text(args.prizeHolder ?? '',0,120,'Responsable del premio'),prizeFunder='';
  const prizeImagePath=await validateCover(args.prizeImagePath,sub,args.tournamentId);
  if(!args.prizeExpected && (prizeTitle || prizeDescription || prizeHolder || prizeFunder || prizeImagePath))throw new Error('El torneo está marcado sin premio. Revisá esa elección.');
  if(prizeTitle && (!prizeHolder))throw new Error('Indicá quién entrega el premio.');
  if(!prizeTitle && (prizeDescription || prizeHolder || prizeFunder))throw new Error('Agregá el nombre o importe del premio.');

  if (args.format === 'DUEL' && competitionCount !== 2) throw new Error(teams.length?'El enfrentamiento por equipos requiere exactamente dos equipos.':'El Duelo 1v1 requiere exactamente dos participantes.');
  if (args.format === 'SWISS' && competitionCount < SWISS_MIN_COMPETITORS) throw new Error('El sistema suizo necesita al menos 4 competidores.');
  if (args.format === 'DOUBLE_ELIMINATION' && competitionCount < 3) throw new Error('La doble eliminación necesita al menos 3 competidores.');
  const judgeIds = ids(args.judgeIds, noJudge ? 0 : 1, 16, 'Jueces');
  if (judgeIds.some(isTournamentTestBot)) throw new Error('Los bots solo pueden participar como jugadores.');
  if (noJudge && judgeIds.length) throw new Error('Un torneo sin juez no puede tener jueces seleccionados.');
  if(args.treasurerId)throw new Error('El juez también coordina el dinero. Actualizá el formulario para crear el torneo.');
  const treasurerId = null;
  const allIds = [...participantIds, ...judgeIds, ...(treasurerId ? ids([treasurerId], 1, 1, 'Tesorero') : [])];
  if (new Set(participantIds).size !== participantIds.length || new Set(judgeIds).size !== judgeIds.length) throw new Error('Cada persona debe tener un único rol en este torneo.');
  const profileTable = process.env.PROFILE_TABLE_NAME!;
  const tournamentTable = process.env.TOURNAMENT_TABLE_NAME!;
  // Lecturas consistentes por ID: no se aceptan nombres escritos a mano.
  const profiles = await Promise.all(allIds.map(async id => {
    const bot = tournamentTestBot(id);
    if (bot) return { ...bot, owner: bot.id };
    const result = await db.send(new GetCommand({ TableName: profileTable, Key: { id }, ConsistentRead: true }));
    const profile = result.Item;
    if (!profile?.nickname || typeof profile.owner !== 'string') throw new Error('Una cuenta seleccionada ya no tiene un perfil válido. Actualizá la lista.');
    return profile;
  }));
  const owners = profiles.map(profile => profile.owner.split('::')[0]);
  if(profiles.some((p,i)=>i<participantIds.length && profiles.slice(0,i).some(q=>q.owner.split('::')[0]===p.owner.split('::')[0])) || profiles.some((p,i)=>i>=participantIds.length && profiles.slice(participantIds.length,i).some(q=>q.owner.split('::')[0]===p.owner.split('::')[0])))throw new Error('No se puede repetir una cuenta dentro del mismo rol.');

  const hasDual=judgeIds.some(id=>participantIds.includes(id));
  const declaration=[hasDual?'Un juez también participa en el torneo.':'',conflicts].filter(Boolean).join(' ');
  for (const accountSub of new Set(owners.filter(owner => !isTournamentTestBot(owner)))) await assertVerifiedPhone(accountSub);
  const names = new Map(profiles.map(profile => [profile.id, profile.nickname]));
  const coverPath=await validateCover(args.coverPath,sub,args.tournamentId);
  const now = new Date().toISOString();
  const rosterStatuses = allIds.map(initialRosterStatus);
  const item = {
    id: args.tournamentId,competitionVersion:4,competitionState:JSON.stringify({attendance:{},revision:0,changes:[],affected:[],approvals:[],startAt:null,...(manualOrder?{manualOrder}:{})}),entryFeeCents:freeEntries?0:payerMode==='PARTICIPANTS'?participantShareCents(participantIds.length,pricing.standardAmountCents):0,entryPaymentStatuses:participantIds.map(id=>isTournamentTestBot(id)?'EXEMPT':'PENDING'),creationCostCents:tournamentCreationCostCents(participantIds.length),payerMode, termsVersion:1,conflicts:declaration,clubRewards:false,name, activity, description, format: args.format,teams:teams.length?JSON.stringify(teams):undefined,
    overview,coverPath,prizeImagePath,participantLimit,prizeExpected:args.prizeExpected ?? false,
    prizeType,prizeTitle,prizeDescription,prizeHolder,prizeFunder,prizeFundingStatus:prizeTitle?'CONFIRMED':'PENDING',prizeRevision:0,
    participantIds, participantNames: participantIds.map(id => names.get(id)),
    judgeIds, judgeNames: judgeIds.map(id => names.get(id)),
    treasurerId, treasurerName: treasurerId ? names.get(treasurerId) : null,
    arbitrationMode: args.arbitrationMode, startsAt: args.startsAt, timeZone: args.timeZone,
    consentVersion: noJudge ? 'NO_JUDGE_V1' : null, organizerConsentAt: noJudge ? now : null,
    createdBySub: sub, status: initialTournamentStatus(rosterStatuses), membershipRevision: 0,
    rosterStatuses, createdAt: now, updatedAt: now,
    __typename: 'Tournament',
  };
    const invites = profiles.map((profile, index) => ({
      id: args.tournamentId + ':' + index,termsVersion:1,conflictsSnapshot:declaration,
      tournamentId: args.tournamentId, tournamentName: name,
      recipientSub: owners[index], profileId: profile.id, rosterIndex: index,
      role: index < participantIds.length ? 'PARTICIPANT' : index < participantIds.length + judgeIds.length ? 'JUDGE' : 'TREASURER',
      status:'PENDING',entryFeeCents:index<participantIds.length?item.entryFeeCents:0,
      arbitrationMode: args.arbitrationMode, startsAt: args.startsAt, timeZone: args.timeZone,
      rulesSnapshot: description+(teams.length && index<participantIds.length?'\nEquipo asignado: '+teams.find(team=>team.memberIds.includes(profile.id))?.name+'\nEl organizador puede sortear los integrantes en la sala. Si cambia tu equipo, vas a confirmar la nueva asignación.':'' )+(args.prizeExpected?'\nPremio: '+(prizeTitle || 'Por definir')+(prizeDescription?' · '+prizeDescription:'')+' · Tipo: '+prizeType+' · Entrega: '+(prizeHolder || 'Sin declarar')+' · Financia: '+(prizeFunder || 'Sin declarar'):''), consentVersion: noJudge ? 'NO_JUDGE_V1' : null,
      consentAcceptedAt:null,
      invitedBySub: sub, createdAt: now, updatedAt: now, __typename: 'TournamentInvitation',
    })).filter(invite => !isTournamentTestBot(invite.profileId));
  const baseCreationCost=tournamentCreationCostCents(participantIds.length);
  const exemptionSource=botTest?'BOT_TEST':freeEntries?'FREE_CREATION':payerMode==='PARTICIPANTS'?'PARTICIPANTS_COVER_CREATION':(await creationExemption(sub)).source;
  const organizerPays=!exemptionSource;
  // El payload permite al webhook publicar el torneo sólo después de confirmar el pago.
  const receipt={id:args.tournamentId,kind:'CREATION',createdBySub:sub,tournamentName:name,status:organizerPays?'PENDING':'EXEMPT',amountCents:organizerPays?baseCreationCost:0,participantAmountCents:item.entryFeeCents,currency:'ARS',paymentMode:pricing.mode,paymentProvider:pricing.paymentProvider,payerMode,...(organizerPays && pricing.paymentProvider==='MERCADOPAGO_QR'?{qrExternalReference:args.tournamentId}:{}),
    exemptionSource:exemptionSource || undefined,payload:JSON.stringify({tournament:{...item,creationPaymentStatus:'APPROVED',paymentMode:pricing.mode},invites}),expiresAt:args.startsAt,createdAt:now,updatedAt:now,__typename:'TournamentPayment'};
  try{await db.send(new TransactWriteCommand({TransactItems:[
    {ConditionCheck:{TableName:process.env.CLAIM_TABLE_NAME!,Key:{id:'deleted-account:'+sub},ConditionExpression:'attribute_not_exists(id)'}},
    {Put:{TableName:process.env.PAYMENT_TABLE_NAME!,Item:receipt,ConditionExpression:'attribute_not_exists(id)'}},
    ...(!organizerPays?[{Put:{TableName:tournamentTable,Item:{...item,creationPaymentStatus:'EXEMPT',paymentMode:pricing.mode},ConditionExpression:'attribute_not_exists(id)'}},...invites.map(invite=>({Put:{TableName:process.env.INVITATION_TABLE_NAME!,Item:invite,ConditionExpression:'attribute_not_exists(id)'}}))]:[]),
  ]}));}catch(error){if((error as Error).name!=='TransactionCanceledException')throw error;await assertActiveAccount(sub);const previous=await read('PAYMENT_TABLE_NAME',args.tournamentId);if(previous)return ensureCheckout(previous,sub);throw new Error('No pudimos crear el torneo. Reintentá con el mismo formulario.');}
  return organizerPays?ensureCheckout(receipt,sub):publicCheckout(receipt);
};
