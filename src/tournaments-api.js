import {communityAction,clubDirectory} from './community-api.js';
import { configureAmplify, getCurrentUser, profileClient } from './auth-client.js';

export async function tournamentClient() {
  if (!await configureAmplify()) throw new Error('No pudimos conectar con el club. Intentá de nuevo en unos momentos.');
  await getCurrentUser();
  return profileClient();
}
function resultData(result) {
  if (result.errors?.length) throw new Error(result.errors.map(error => error.message).join(' '));
  return result.data;
}
// Paginamos para no ocultar cuentas o torneos después de la primera página.
export async function registeredProfiles(options){return clubDirectory(options);}
export async function createClubTournament(values) {
  const client = await tournamentClient();
  const result = resultData(await client.mutations.createClubTournament(values));
  if (!result?.id) throw new Error('AWS no confirmó la solicitud de pago. Podés reintentar sin crear un duplicado.');
  return result;
}
export async function listClubTournaments() {
  const client = await tournamentClient();
  const tournaments = [];
  let nextToken;
  do {
    const result = await client.models.Tournament.list({ limit: 100, nextToken });
    tournaments.push(...(resultData(result) || []));
    nextToken = result.nextToken;
  } while (nextToken);
  return tournaments.filter(t=>!t.deletedAt && t.status!=='DELETED').sort((a,b) => b.createdAt.localeCompare(a.createdAt));
}
export async function getClubTournament(id, profileId) {
  return communityAction('ROOM',{tournamentId:id,...(profileId?{targetProfileId:profileId}:{})});
}


// La autorización del modelo limita estas lecturas al destinatario de Cognito.
async function readPendingInvitations(tournament) {
  const client = await tournamentClient();
  const user = await getCurrentUser();
  const invitations = [];
  let nextToken;
  do {
    const result = await client.models.TournamentInvitation.invitationsByRecipient({recipientSub:user.userId,status:{eq:'PENDING'}},{limit:100,nextToken,...(tournament && {filter:{tournamentId:{eq:tournament.id}}})});
    invitations.push(...(resultData(result) || [])); nextToken = result.nextToken;
  } while (nextToken);
  return invitations;
}
export async function pendingRoomInvitations(tournament) {
  return (await readPendingInvitations(tournament)).filter(i=>i.tournamentId===tournament.id &&
    (i.termsVersion || 0)===(tournament.termsVersion || 0) &&
    (!tournament.rosterStatuses || tournament.rosterStatuses[i.rosterIndex]==='PENDING'));
}
export async function pendingInvitations() {
  const invitations=await readPendingInvitations();
  // No mostrar invitaciones de torneos retirados aunque la campana estuviera abierta.
  const live=new Map(await Promise.all([...new Set(invitations.map(i=>i.tournamentId))].map(async id=>[id,await getClubTournament(id)])));
  return invitations.filter(i=>{const t=live.get(i.tournamentId);return t && (i.termsVersion || 0)===(t.termsVersion || 0) && (!t.rosterStatuses || t.rosterStatuses[i.rosterIndex]==='PENDING');}).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
}
export async function respondInvitation(invitationId, accept, acceptOrganizerDecision = false,acceptTerms=false,termsVersion=null) {
  const client = await tournamentClient();
  const values={invitationId,accept,acceptOrganizerDecision,acceptTerms,termsVersion};
  let response=await client.mutations.answerTournamentInvitation(values);
  if(accept && response.errors?.some(error=>error.message.includes('ENTRY_PAYMENT_REQUIRED'))){
    const payment=resultData(await client.mutations.prepareTournamentEntryPayment({invitationId,acceptOrganizerDecision,acceptTerms,termsVersion}));
    if(!payment?.id)throw new Error('No pudimos preparar tu inscripción.');
    if(payment.status==='APPROVED')response=await client.mutations.answerTournamentInvitation(values);
      else{location.href=(location.pathname.startsWith('/react')?'/react/pago':'/pago.html')+'?id='+encodeURIComponent(payment.id);return {id:invitationId,paymentRequired:true,status:'PENDING'};}
  }
  const result=resultData(response);
  if (!result?.id) throw new Error('No se pudo confirmar la respuesta. Actualizá para revisar su estado.');return result;
}

export async function ensureClubTournamentDraw(tournamentId) {
  const client = await tournamentClient();
  return resultData(await client.mutations.prepareTournamentDraw({ tournamentId }));
}

export async function recordClubDuelResult(tournamentId, winnerProfileId,resultReason='',resultKind='NORMAL',runnerUpProfileId=null,thirdPlaceProfileId=null,matchId=null) {
  const client = await tournamentClient();
  return resultData(await client.mutations.recordClubDuelResult({ tournamentId, winnerProfileId,resultReason,resultKind,runnerUpProfileId,thirdPlaceProfileId,...(matchId?{matchId}:{}) }));
}

// Los permisos del premio se validan en AWS, no por los botones visibles.
export async function saveTournamentPrize(values){const c=await tournamentClient();return resultData(await c.mutations.saveClubTournamentPrize(values));}
export async function preparePrizeUpload(values){const c=await tournamentClient();return resultData(await c.mutations.prepareClubPrizeUpload(values));}

// La señal despierta una relectura autorizada; el estado real siempre viene de AWS.
export async function watchTournamentLobby(tournamentId,onChange,onError){
 const client=await tournamentClient();
 return client.subscriptions.onTournamentLobby({tournamentId}).subscribe({next:()=>onChange(),error:onError});
}

// El reloj, la asistencia y la auditoría de posiciones se escriben sólo en AWS.
export async function tournamentCompetition(tournamentId,action,values={}){const c=await tournamentClient();return resultData(await c.mutations.tournamentCompetition({tournamentId,action,...values}));}
