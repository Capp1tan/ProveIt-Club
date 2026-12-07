// Sorteo del servidor: se persiste una sola vez al completar las confirmaciones.
import { randomInt } from 'node:crypto';
import {competitionState} from '../../../shared/competition';
import {buildBracket,type Player} from '../../../shared/tournament-bracket';
export function createDraw(tournament: any, fixedOrder?: Player[]) {
  let teams:any[]=[];try{teams=JSON.parse(tournament.teams || '[]');}catch{}
  const roster: Player[] = teams.length
    ? teams.map(team=>({id:team.id,name:team.name}))
    : tournament.participantIds.map((id: string,i: number) => ({ id, name: tournament.participantNames[i] }));
  const manualOrder=competitionState(tournament).manualOrder;
  let players=fixedOrder || roster;
  if(!fixedOrder && Array.isArray(manualOrder)){
    const byId=new Map(roster.map(player=>[player.id,player]));
    const ordered=manualOrder.map(id=>byId.get(id));
    if(ordered.length!==roster.length || new Set(manualOrder).size!==roster.length || ordered.some(player=>!player))throw new Error('La llave manual no coincide con los participantes.');
    players=ordered as Player[];
  }
  for (let i = fixedOrder || Array.isArray(manualOrder) ? 0 : players.length - 1; i > 0; i--) { const j = randomInt(i + 1); [players[i],players[j]] = [players[j],players[i]]; }
  return JSON.stringify({ version:1, createdAt:new Date().toISOString(), ...buildBracket(tournament.format,players) }, (key,value) => (key === 'left' || key === 'right') && value?.id && value?.name ? { playerId:value.id } : value);
}
