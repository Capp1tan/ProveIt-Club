import {resolveBracket} from '../shared/tournament-bracket.ts';
import {connectBracket} from './bracket-lines.js';
const element=(tag,text='',className='')=>{const node=document.createElement(tag);node.textContent=text;node.className=className;return node;};
export function drawBoard(draw,{winnerId,playerButton,selfPlayer,preview=false,onChooseWinner,statusText,animateMatchIds=new Set()}={}) {
  const section=element('section','','tournament-panel'+(preview?' tournament-preview':'')); if(!preview)section.id='tournamentDraw';
  const header=element('header','','bracket-reveal-header');
  const status=element('h2',preview?'Vista previa de la llave':statusText || (winnerId?'Torneo finalizado':'Cruces sorteados'),'bracket-reveal-status');
  status.setAttribute('aria-live','polite');
  header.append(status);
  if(onChooseWinner){
    const hint=element('p','Como organizador, tocá la tarjeta de quien avanza. Su rival quedará marcado como eliminado.','bracket-organizer-hint');
    header.append(hint);
  }
  section.append(header);
  const players=new Map(draw.order.map(player=>[player.id,player]));
  const board=element('div','','draw-board');
  board.dataset.format=draw.format;
  board.setAttribute('role','region');board.setAttribute('aria-label',preview?'Vista previa desplazable de la llave':'Llave del torneo. Los nombres abren una vista previa de perfil.');board.tabIndex=0;
  const canvas=element('div','','draw-canvas'+(draw.format==='DUEL'?' draw-canvas-duel':draw.format==='FREE_FOR_ALL'?' draw-canvas-ffa':''));board.append(canvas);
  const links=[];
  const resolved=['SINGLE_ELIMINATION','DOUBLE_ELIMINATION'].includes(draw.format)?resolveBracket(draw):new Map();
  const slotNode=(slot,matchId,index)=>{
    const row=element('div','','draw-player');
    row.dataset.slot=String(index);
    if(slot?.source){
      links.push({source:slot.source,target:matchId,slot:index,outcome:slot.outcome});
      const id=resolved.get(slot.source)?.[slot.outcome];
      if(id!==undefined)slot=id?{playerId:id}:null;
    }
    if(!slot) {row.dataset.playerLabel='Pase libre';row.append(element('span','Descanso / pase libre'));return row;}
    const player=slot.playerId?players.get(slot.playerId):slot.name?slot:null;
    if(player) {
      row.dataset.playerLabel=player.name;
      row.dataset.playerId=player.id;
      row.append(playerButton?.(player.id,player.name,matchId) || element('span',player.name));
      if(selfPlayer?.(player.id)){row.classList.add('draw-self-slot');row.append(element('small','Vos','draw-self'));}
      const matchWinner=draw.results?.[matchId]?.winnerId;
      if(matchWinner){
        const advanced=matchWinner===player.id;
        row.dataset.winner=String(advanced);row.dataset.loser=String(!advanced);
        row.append(element('small',advanced?'Avanza':'Eliminado','bracket-result-status'));
        if(animateMatchIds.has(matchId))row.classList.add('draw-result-animating',advanced?'is-advancing':'is-eliminated');
      }else if(winnerId===player.id){row.dataset.winner='true';row.append(element('strong','Ganador','winner-tag'));}
    }
    else {row.append(element('span',(slot.outcome==='loser'?'Perdedor de ':'Ganador de ')+slot.source,'draw-placeholder'));}
    return row;
  };
  draw.rounds.forEach(round=>{
    const column=element('section','','draw-round');
    column.append(element('h3',round.group==='Perdedores' || round.group==='Ganadores'?'Llave de '+round.group.toLowerCase()+' · '+round.name:round.name));
    const matches=element('div','','round-matches');column.append(matches);
    round.matches.forEach(match=>{
      const card=element('article','','draw-match'+(draw.format==='DUEL'?' draw-duel-match':''));
      if(match.entrants)card.classList.add('draw-ffa-match');
      card.dataset.matchId=match.id;card.setAttribute('aria-label','Encuentro '+match.id);
      if(draw.format==='DUEL')card.append(slotNode(match.left,match.id,0),element('span','VS','draw-versus'),slotNode(match.right,match.id,1));
      else if(match.entrants) match.entrants.forEach((player,index)=>card.append(slotNode(player,match.id,index)));
      else card.append(slotNode(match.left,match.id,0),element('span','VS','draw-versus'),slotNode(match.right,match.id,1));
      const liveMatch=resolved.get(match.id);
      if(onChooseWinner && liveMatch?.playable && !draw.results?.[match.id]){
        card.classList.add('draw-match-interactive');
        for(const row of card.querySelectorAll('.draw-player[data-player-id]')){
          row.classList.add('draw-player-selectable');
          const playerId=row.dataset.playerId,player=players.get(playerId);
          row.setAttribute('role','button');row.tabIndex=0;
          row.setAttribute('aria-label',`Elegir a ${player?.name || 'este jugador'} para avanzar en ${round.name}`);
          row.querySelector('.participant-trigger')?.setAttribute('tabindex','-1');
          const choose=(event)=>{event.preventDefault();event.stopPropagation();onChooseWinner(match.id,playerId);};
          row.addEventListener('click',choose);
          row.addEventListener('keydown',(event)=>{if(event.key==='Enter'||event.key===' '){choose(event);}});
        }
      }
      matches.append(card);
    });canvas.append(column);
  });
  const winner=players.get(winnerId);
  const knockout=['DUEL','SINGLE_ELIMINATION','DOUBLE_ELIMINATION'].includes(draw.format);
  const finalMatch=draw.format==='DUEL'
    ? draw.rounds[0]?.matches[0]
    : draw.format==='DOUBLE_ELIMINATION'
      ? draw.rounds.flatMap(round=>round.matches).find(match=>match.id==='gf-reset') || draw.rounds.flatMap(round=>round.matches).find(match=>match.id==='gf')
      : draw.format==='SINGLE_ELIMINATION'
        ? draw.rounds.at(-1)?.matches.at(-1)
        : null;
  if(knockout && finalMatch){
    const duel=draw.format==='DUEL';
    const column=element('section','','draw-round draw-winner-round'+(duel?' draw-duel-winner-round':''));
    const winnerTitle=element('h3',duel?'Ganador del duelo':'Campeón del torneo');
    if(!duel)column.append(winnerTitle);
    const matches=element('div','','round-matches');
    const card=element('article','','draw-match');
    card.dataset.matchId='bracket-champion';
    const result=winner
      ? slotNode({playerId:winner.id},card.dataset.matchId,0)
      : element('div','Por definir','draw-player draw-placeholder');
    result.dataset.slot='0';
    if(winner){
      result.classList.add('bracket-champion');
      result.prepend(element('span','🏆','bracket-trophy'));
    }
    if(duel)card.append(winnerTitle);
    card.append(result);
    matches.append(card);
    column.append(matches);
    canvas.append(column);
    links.push({source:finalMatch.id,target:card.dataset.matchId,slot:0,outcome:'winner',joinPlayers:true,...(duel?{orientation:'vertical'}:{})});
  }
  if(preview && draw.format==='SWISS'){
    const column=element('section','','draw-round draw-upcoming-round');
    column.append(element('h3','Próxima ronda · por definir'));
    const matches=element('div','','round-matches');
    for(let index=0;index<Math.floor(draw.order.length/2);index++){
      const card=element('article','','draw-match draw-upcoming-match');
      card.append(element('div','Rival por definir','draw-player draw-placeholder'),element('span','VS','draw-versus'),element('div','Rival por definir','draw-player draw-placeholder'));
      matches.append(card);
    }
    column.append(matches);canvas.append(column);
  }
  // En una prueba compartida también mostramos el destino del resultado en la
  // llave real. Antes solo existía en la vista previa y el ganador quedaba
  // como un texto suelto debajo del tablero.
  if((preview && draw.format==='ROUND_ROBIN') || draw.format==='FREE_FOR_ALL'){
    const column=element('section','','draw-round draw-ranking-round');
    const isFfa=draw.format==='FREE_FOR_ALL';
    column.append(element('h3',isFfa?'Ganador del torneo':'Tabla de posiciones'));
    const matches=element('div','','round-matches'),card=element('article','','draw-match draw-ranking-match');
    card.dataset.matchId=isFfa?'bracket-champion':'preview-ranking';
    const places=isFfa?1:Math.min(draw.order.length,4);
    for(let index=0;index<places;index++){
      const champion=isFfa && winner;
      const row=champion
        ? slotNode({playerId:winner.id},card.dataset.matchId,index)
        : element('div',isFfa?'Por definir':`${index+1}.º puesto · Por definir`,'draw-player draw-placeholder');
      row.dataset.slot=String(index);card.append(row);
      if(champion){row.classList.add('bracket-champion');row.querySelector('.draw-self')?.remove();row.prepend(element('span','🏆','bracket-trophy'));}
      if(isFfa)links.push({source:draw.rounds[0]?.matches[0]?.id,target:card.dataset.matchId,slot:index,outcome:'winner',orientation:'ranking'});
    }
    matches.append(card);column.append(matches);canvas.append(column);
  }
  section.append(board);
  board.scrollLeft=0;
  if(!preview)requestAnimationFrame(()=>{if(board.isConnected)board.scrollLeft=0;});
  if(winner && !knockout && draw.format!=='FREE_FOR_ALL'){
    const champion=element('p','','bracket-champion');
    const trophy=element('span','🏆','bracket-trophy');
    trophy.setAttribute('aria-hidden','true');
    champion.append(trophy,element('strong','Ganador: '+winner.name));
    section.append(champion);
  }
  if(draw.format==='SWISS')section.append(element('p','La próxima ronda debería definirse según los resultados. La cantidad de rondas y las reglas de emparejamiento todavía están pendientes de definir.','tournament-notice'));
  if(draw.format==='DOUBLE_ELIMINATION' && winnerId && !draw.results)section.append(element('p','Este torneo guardó solo el resultado general.','field-help'));
  return {section,cleanup:connectBracket(canvas,links)};
}
