import {isTournamentTestBot} from './tournament-test-bots';

/** Estado público del encuentro. Nunca incluye pagos privados, teléfono ni correo. */
export const COUNTDOWN_MS=120000;
export function competitionState(t:any):any{try{return JSON.parse(t.competitionState || '{}');}catch{return {};}}
export const hasManualDraw=(t:any)=>Array.isArray(competitionState(t).manualOrder);
export const usesCompetition=(t:any)=>t?.competitionVersion===4;
export function attendanceReady(t:any){return t.participantIds?.length>0 && t.participantIds.every((_:string,index:number)=>t.rosterStatuses?.[index]==='ACCEPTED');}
export function pendingDrawApprovals(t:any,s=competitionState(t)):string[]{return (s.affected || []).filter((id:string)=>!isTournamentTestBot(id) && !(s.approvals || []).includes(id));}
export function competitionStart(t:any):number{const value=usesCompetition(t)?competitionState(t).startAt:t?.startsAt;const n=Date.parse(value);return Number.isFinite(n)?n:NaN;}
export function resetCompetition(t:any){const old=competitionState(t);return JSON.stringify({attendance:{},revision:(old.revision || 0)+1,changes:old.changes || [],affected:[],approvals:[],originalDraw:null,startAt:null,manualOrder:old.manualOrder});}
export function competitionHasBegun(t:any,now=Date.now()){const n=competitionStart(t);return Number.isFinite(n)&&now>=n;}
