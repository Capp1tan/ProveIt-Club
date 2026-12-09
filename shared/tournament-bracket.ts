import {swissRound} from './tournament-swiss';

export type Player = { id: string; name: string };
type Slot = Player | {playerId:string} | { source: string; outcome: 'winner' | 'loser' } | null;
type Match = { id: string; left?: Slot; right?: Slot; entrants?: Player[] };
type Round = { name: string; group: string; matches: Match[] };
export function buildBracket(format:string,players:Player[]) {
  const rounds: Round[] = [];
  const pair = (slots: Slot[],prefix: string) => {
    const matches: Match[] = [];
    for (let i=0;i<slots.length;i+=2) matches.push({ id: prefix + '-' + (i/2+1), left: slots[i], right: slots[i+1] || null });
    return matches;
  };
  const advance = (match: Match, outcome: 'winner' | 'loser'): Slot => {
    if (!match.left || !match.right) return outcome === 'winner' ? (match.left || match.right || null) : null;
    return { source: match.id, outcome };
  };
  if (format === 'ROUND_ROBIN') {
    const circle: Slot[] = [...players]; if (circle.length % 2) circle.push(null);
    for (let r=0;r<circle.length-1;r++) {
      const matches: Match[] = [];
      for (let i=0;i<circle.length/2;i++) matches.push({ id: 'rr'+(r+1)+'-'+(i+1), left:circle[i],right:circle[circle.length-1-i] });
      rounds.push({ name:'Ronda '+(r+1),group:'Todos contra todos',matches });
      circle.splice(1,0,circle.pop()!);
    }
  } else if (format === 'SWISS') {
    rounds.push(swissRound({order:players, rounds:[]}, 1));
  } else if (format === 'DUEL') {
    rounds.push({ name:'Duelo',group:'Cruces',matches:pair(players,'r1') });
  } else if (format === 'FREE_FOR_ALL') {
    rounds.push({ name:'Prueba compartida',group:'Participantes',matches:[{ id:'prueba-1',entrants:players }] });
  } else {
    let size=2; while(size<players.length) size*=2;
    // Ubicar a los jugadores según un sembrado estándar distribuye los pases
    // libres por mitades distintas y evita que quienes descansan se crucen
    // antes de tiempo. Los puestos vacíos se resuelven como pases libres.
    const seedOrder=[1,2];
    while(seedOrder.length<size){
      const nextSize=seedOrder.length*2;
      seedOrder.splice(0,seedOrder.length,...seedOrder.flatMap(seed=>[seed,nextSize+1-seed]));
    }
    const slots: Slot[]=seedOrder.map(seed=>players[seed-1] || null);
    const upper: Match[][]=[];
    let current=slots;
    for(let r=1;current.length>1;r++) {
      const matches=pair(current,'w'+r); upper.push(matches);
      rounds.push({ name:current.length===2 ? 'Final' : 'Ronda '+r,group:format==='DOUBLE_ELIMINATION'?'Ganadores':'Eliminación directa',matches });
      current=matches.map(match=>advance(match,'winner'));
    }
    if(format==='DOUBLE_ELIMINATION') {
      let lower: Match[]=[];
      if(upper.length>1) {
        lower=pair(upper[0].map(match=>advance(match,'loser')),'l1');
        rounds.push({name:'Ronda 1',group:'Perdedores',matches:lower});
        let lowerRound=2;
        for(let u=1;u<upper.length;u++) {
          if(u>1) {
            lower=pair(lower.map(match=>advance(match,'winner')),'l'+lowerRound);
            rounds.push({name:'Ronda '+lowerRound++,group:'Perdedores',matches:lower});
          }
          const losers=upper[u].map(match=>advance(match,'loser')).reverse();
          lower=lower.map((match,i)=>({id:'l'+lowerRound+'-'+(i+1),left:advance(match,'winner'),right:losers[i]}));
          rounds.push({name:'Ronda '+lowerRound++,group:'Perdedores',matches:lower});
        }
      }
      const final=upper[upper.length-1][0];
      rounds.push({name:'Gran final',group:'Final',matches:[{id:'gf',left:advance(final,'winner'),right:lower.length?advance(lower[0],'winner'):advance(final,'loser')}]});
    }
  }
  return {order:players,format,rounds};
}

export type MatchDecision = {winnerId:string; kind:string; reason:string; decidedBySub:string; decidedAt:string};
type SavedSlot = Slot | {playerId:string};
type SavedMatch = Omit<Match,'left'|'right'> & {left?:SavedSlot;right?:SavedSlot};

// undefined means a previous match is unresolved; null is an actual bye.
export function resolveBracket(draw:{rounds:{name:string;matches:SavedMatch[]}[];results?:Record<string,MatchDecision>;roundRobinResults?:Record<string,0|1>}){
  const matches=new Map<string,{left:string|null|undefined;right:string|null|undefined;winner:string|null|undefined;loser:string|null|undefined;playable:boolean;recorded:boolean;round:string}>();
  const resolve=(slot:SavedSlot|undefined):string|null|undefined=>{
    if(!slot)return null;
    if('playerId' in slot)return slot.playerId;
    if('id' in slot)return slot.id;
    return matches.get(slot.source)?.[slot.outcome];
  };
  for(const round of draw.rounds){
    for(const match of round.matches){
      const left=resolve(match.left),right=resolve(match.right),result=draw.results?.[match.id];
      const leagueSlot=draw.roundRobinResults && Object.hasOwn(draw.roundRobinResults,match.id)?draw.roundRobinResults[match.id]:undefined;
      const recordedWinner=result?.winnerId ?? (leagueSlot===0?left:leagueSlot===1?right:undefined);
      const recorded=Boolean(recordedWinner);
      const ready=left!==undefined && right!==undefined;
      const winner=recordedWinner ?? (ready && (!left || !right)?left || right:undefined);
      const loser=recorded?(winner===left?right:left):ready && (!left || !right)?null:undefined;
      matches.set(match.id,{left,right,winner,loser,playable:Boolean(left && right && !recorded),recorded,round:round.name});
    }
  }
  return matches;
}
