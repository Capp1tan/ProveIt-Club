import {teamColor} from '../shared/tournament-teams.ts';
import { swissStandings, swissRoundCount } from '../shared/tournament-swiss.ts';
import { resolveBracket } from '../shared/tournament-bracket.ts';
import { connectBracket } from './bracket-lines.js';
import './bracket-board.css';

const slotIdentity = (slot) => slot?.source ? slot.source + ':' + slot.outcome : slot?.playerId || slot?.id;

const element = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

export function drawBoard(draw, {
  winnerId, playerButton, selfPlayer, preview = false, onChooseWinner,
  statusText, teamStyles, draggableWinners = false, compactByes = true, animateMatchIds = new Set(),
} = {}) {
  const section = element('section', '', 'tournament-panel club-bracket' + (preview ? ' tournament-preview' : ''));
  if (!preview) section.id = 'tournamentDraw';

  const header = element('header', '', 'bracket-reveal-header');
  const shared = draw.format === 'FREE_FOR_ALL';
  const status = element('h2', shared ? (preview ? 'Vista previa de la prueba' : statusText || 'Prueba compartida') : preview ? (draw.format === 'SWISS' ? 'Vista previa de la primera ronda' : 'Vista previa de la llave') : statusText || (winnerId ? 'Torneo finalizado' : 'Cruces sorteados'), 'bracket-reveal-status');
  status.setAttribute('aria-live', 'polite');
  header.append(status);
  if (onChooseWinner && !shared) header.append(element('p', draggableWinners ? 'Arrastrá al equipo ganador a la próxima casilla. Con teclado, activá su tarjeta.' : 'Tocá la tarjeta del ganador para registrar el resultado.', 'bracket-organizer-hint'));
  section.append(header);

  const players = new Map(draw.order.map((player) => [player.id, { ...player, color: teamStyles?.get(player.id)?.color || player.color }]));
  const board = element('div', '', 'draw-board');
  board.dataset.format = draw.format;
  board.setAttribute('role', 'region');
  board.setAttribute('aria-label', shared ? 'Participantes de la prueba' : preview ? 'Vista previa de la llave' : 'Llave del torneo');
  board.tabIndex = 0;
  const tree = ['DUEL', 'SINGLE_ELIMINATION'].includes(draw.format);
  const double = draw.format === 'DOUBLE_ELIMINATION';
  if (compactByes && draw.format === 'SINGLE_ELIMINATION') {
    const byeCount = draw.rounds[0]?.matches.filter(match => Boolean(match.left) !== Boolean(match.right)).length || 0;
    if (byeCount) section.append(element('p', byeCount + ' competidores pasan directo a la siguiente ronda.', 'bracket-route-guide'));
  }
  const swiss = draw.format === 'SWISS';
  const league = draw.format === 'ROUND_ROBIN';
  const canvas = element('div', '', 'draw-canvas');
  if (tree || double) {
    canvas.classList.add('club-bracket-aligned');
    const columnCount = tree ? draw.rounds.length + 1 : Math.max(2, ...['Ganadores', 'Perdedores', 'Final'].map(
      (group) => draw.rounds.filter((round) => round.group === group).length + (group === 'Final' ? 1 : 0),
    ));
    canvas.style.setProperty('--bracket-columns', String(columnCount));
  }
  if (double) canvas.classList.add('club-bracket-double');
  if (league || swiss) canvas.classList.add('club-bracket-league');
  if (shared) canvas.classList.add('club-bracket-shared');
  board.append(canvas);

  const links = [];
  const laneOf = (round) => round.group === 'Ganadores' ? 'upper' : round.group === 'Perdedores' ? 'lower' : 'final';
  const references = new Map();
  const laneCounts = {upper:0, lower:0, final:0};
  if (double) {
    for (const round of draw.rounds) {
      const lane = laneOf(round);
      const number = ++laneCounts[lane];
      round.matches.forEach((match, index) => references.set(match.id, {
        lane, label: (lane === 'upper' ? 'G' : lane === 'lower' ? 'P' : 'F') + number + '.' + (index + 1),
      }));
    }
    section.append(element('p', 'Primera derrota: bajás a Perdedores. Las referencias G, P y F indican de qué cruce viene cada jugador.', 'bracket-route-guide'));
  }
  if (swiss) section.append(element('p', 'Ronda ' + draw.rounds.length + ' de ' + swissRoundCount(draw.order.length) + ' · 1 punto por victoria o pase libre.', 'bracket-route-guide'));
  const resolved = resolveBracket(draw);
  const rounds = draw.rounds.flatMap((round) => round.matches);
  const lastMatch = double
    ? rounds.find((match) => match.id === 'gf-reset') || rounds.find((match) => match.id === 'gf')
    : rounds.at(-1);

  const slotNode = (slot, matchId, index) => {
    const row = element('div', '', 'draw-player');
    row.dataset.slot = String(index);
    if (slot?.source) {
      if (slot.outcome === 'winner') row.dataset.advanceFrom = slot.source;
      const source = resolved.get(slot.source);
      const id = source?.[slot.outcome];
      const sourceSlot = id === source?.left ? 0 : 1;
      const previous = references.get(slot.source);
      if (double && previous && references.get(matchId)?.lane !== previous.lane) {
        const label = (slot.outcome === 'loser' ? 'Perdedor de ' : 'Ganador de ') + previous.label;
        row.append(element('small', label, 'bracket-transfer'));
      } else {
        links.push({ source: slot.source, target: matchId, slot: index, outcome: slot.outcome, sourceSlot: id ? sourceSlot : undefined });
      }
      if (id !== undefined) slot = id ? { playerId: id } : null;
    }
    if (!slot) {
      row.classList.add('draw-placeholder');
      row.append(element('span', 'Pase libre'));
      return row;
    }
    const player = slot.playerId ? players.get(slot.playerId) : slot.name ? slot : null;
    if (!player) {
      row.classList.add('draw-placeholder');
      row.append(element('span', 'Por definir'));
      return row;
    }

    const color = teamColor(player.color);
    if (color) row.style.setProperty('--team-accent', color);
    row.dataset.playerLabel = player.name;
    row.title = player.name;
    row.dataset.playerId = player.id;
    row.append(playerButton?.(player.id, player.name, matchId) || element('span', player.name, 'participant-name'));
    if (selfPlayer?.(player.id)) row.append(element('small', 'Vos', 'draw-self'));
    const result = resolved.get(matchId);
    const matchWinner = result?.recorded ? result.winner
      : draw.format === 'DUEL' && matchId === lastMatch?.id ? winnerId : null;
    if (matchWinner) {
      const advanced = matchWinner === player.id;
      row.dataset.winner = String(advanced);
      row.dataset.loser = String(!advanced);
      if (advanced) {
        const check = element('span', '✓', 'bracket-win-mark');
        check.setAttribute('role', 'img');
        check.setAttribute('aria-label', 'Ganó el encuentro');
        row.append(check);
      } else row.append(element('span', 'Perdió el encuentro', 'bracket-status-label'));
      if (animateMatchIds.has(matchId)) row.classList.add('draw-result-animating', advanced ? 'is-advancing' : 'is-eliminated');
    }
    return row;
  };

  function selectable(row, match, name) {
    const id = row.dataset.playerId;
    if (!id) return;
    const profile = row.querySelector('a.participant-trigger');
    if (profile) {
      const avatarAndName = element('span', '', profile.className);
      avatarAndName.append(...profile.childNodes);
      profile.replaceWith(avatarAndName);
    }
    const control = element('button', '', 'bracket-winner-button');
    control.type = 'button';
    control.setAttribute('aria-label', `Elegir a ${name} como ganador`);
    control.addEventListener('click', () => onChooseWinner(match.id, id, control));
    row.classList.add('draw-player-selectable');
    row.append(control);
    if (draggableWinners) {
      row.draggable = true;
      row.addEventListener('dragstart', event => {
        drag = { matchId: match.id, id, control };
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', name);
        board.querySelectorAll('[data-advance-from]').forEach(target => {
          target.classList.toggle('draw-drop-target', target.dataset.advanceFrom === match.id);
        });
      });
      row.addEventListener('dragend', clearDrag);
    }
  }

  let drag;
  function clearDrag() {
    drag = undefined;
    board.querySelectorAll('.draw-drop-target').forEach(target => target.classList.remove('draw-drop-target'));
  }
  if (draggableWinners) {
    board.addEventListener('dragover', event => {
      if (drag && event.target.closest('[data-advance-from]')?.dataset.advanceFrom === drag.matchId) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }
    });
    board.addEventListener('drop', event => {
      if (!drag || event.target.closest('[data-advance-from]')?.dataset.advanceFrom !== drag.matchId) return;
      event.preventDefault();
      const selected = drag;
      clearDrag();
      void onChooseWinner(selected.matchId, selected.id, selected.control);
    });
  }

  let upper = 0, lower = 0, finalColumn = 0;
  draw.rounds.forEach((round, roundIndex) => {
    const column = element('section', '', 'draw-round');
    if (double) {
      const lane = laneOf(round);
      column.dataset.bracketLane = lane;
      column.style.gridColumn = String(lane === 'upper' ? ++upper : lane === 'lower' ? ++lower : ++finalColumn);
    }
    const preliminary = compactByes && draw.format === 'SINGLE_ELIMINATION' && roundIndex === 0 && round.matches.some(match => !match.left || !match.right);
    const title = preliminary ? 'Preliminares' : tree && draw.format === 'SINGLE_ELIMINATION' && round.matches.length === 4 ? 'Cuartos de final'
      : tree && draw.format === 'SINGLE_ELIMINATION' && round.matches.length === 2 ? 'Semifinales'
      : round.name;
    if (double && round.group !== 'Final') column.append(element('small', round.group, 'bracket-lane-label'));
    column.append(element('h3', shared ? 'Participantes' : title));
    const matches = element('div', '', 'round-matches');
    column.append(matches);

    for (const [matchIndex, match] of round.matches.entries()) {
      if (compactByes && draw.format === 'SINGLE_ELIMINATION' && roundIndex === 0 && (!match.left || !match.right)) continue;
      const card = element('article', '', 'draw-match');
      card.dataset.matchId = match.id;
      card.setAttribute('aria-label', 'Encuentro ' + match.id);
      if (double) card.append(element('small', references.get(match.id).label, 'bracket-match-reference'));
      if (match.entrants) {
        card.classList.add('draw-ffa-match');
        match.entrants.forEach((player, index) => card.append(slotNode(player, match.id, index)));
      } else {
        for (const [index, original] of [match.left, match.right].entries()) {
          const priorRound = draw.rounds[roundIndex - 1];
          const sameLane = priorRound?.group === round.group;
          const inheritedIndex = (tree && priorRound) || (double && sameLane && laneOf(round) !== 'final')
            ? priorRound.matches.length > round.matches.length ? matchIndex * 2 + index
              : index === 0 ? matchIndex : -1
            : -1;
          const priorMatch = priorRound?.matches[inheritedIndex];
          const inherited = priorMatch && (!priorMatch.left || !priorMatch.right) && slotIdentity(priorMatch.left || priorMatch.right);
          const autoAdvance = inherited && inherited === slotIdentity(original) && !(compactByes && draw.format === 'SINGLE_ELIMINATION' && roundIndex === 1);
          const slot = autoAdvance ? { source: priorMatch.id, outcome: 'winner' } : original;
          card.append(slotNode(slot, match.id, index));
        }
      }
      if (onChooseWinner && !winnerId && resolved.get(match.id)?.playable) {
        for (const row of card.querySelectorAll('.draw-player[data-player-id]')) selectable(row, match, row.dataset.playerLabel);
      }
      matches.append(card);
    }
    canvas.append(column);
  });

  const winner = players.get(winnerId);
  if (league || swiss) {
    const scores = new Map(draw.order.map((player) => [player.id, 0]));
    for (const result of resolved.values()) {
      if (result.recorded) scores.set(result.winner, (scores.get(result.winner) || 0) + 1);
    }
    const column = element('section', '', 'draw-round club-bracket-standings');
    column.append(element('h3', swiss ? 'Clasificación' : 'Victorias por jugador'));
    const matches = element('div', '', 'round-matches');
    const card = element('article', '', 'draw-match');
    const ordered = swiss ? swissStandings(draw) : [...draw.order].sort((a, b) => scores.get(b.id) - scores.get(a.id)).map((player) => ({player, points:scores.get(player.id)}));
    ordered.forEach(({player, points, tiebreak}, index) => {
      const row = slotNode(player, 'bracket-standings', index);
      const score = element('small', swiss ? points + ' pt · ' + tiebreak + ' desemp.' : String(points), 'bracket-wins');
      if (swiss) score.title = 'Desempate: suma de puntos de tus rivales';
      row.append(score);
      card.append(row);
    });
    matches.append(card);
    column.append(matches);
    canvas.append(column);
  }

  if (lastMatch && (tree || double || ((league || swiss) && winner))) {
    const column = element('section', '', 'draw-round draw-winner-round');
    if (double) { column.dataset.bracketLane = 'final'; column.style.gridColumn = String(finalColumn + 1); }
    column.append(element('h3', 'Campeón'));
    const matches = element('div', '', 'round-matches');
    const card = element('article', '', 'draw-match');
    card.dataset.matchId = 'bracket-champion';
    const result = winner ? slotNode(winner, card.dataset.matchId, 0) : element('div', 'Por definir', 'draw-player draw-placeholder');
    result.dataset.slot = '0';
    result.dataset.advanceFrom = lastMatch.id;
    if (winner) {
      result.classList.add('bracket-champion');
      const check = element('span', '✓', 'bracket-win-mark');
      check.setAttribute('role', 'img');
      check.setAttribute('aria-label', 'Campeón');
      result.append(check);
    }
    card.append(result);
    if (winner) card.append(element('p', 'Ganó el torneo', 'club-bracket-winner-label'));
    matches.append(card);
    column.append(matches);
    canvas.append(column);
    if (tree || double) {
      const final = resolved.get(lastMatch.id);
      const sourceSlot = winner ? winner.id === final?.left ? 0 : winner.id === final?.right ? 1 : undefined : undefined;
      links.push({ source: lastMatch.id, target: card.dataset.matchId, slot: 0, outcome: 'winner', sourceSlot, gold: true });
    }
  }

  if (draw.format === 'SWISS' && preview) section.append(element('p', 'Los rivales de la próxima ronda se definen según los resultados.', 'field-help'));
  section.append(board);
  return { section, cleanup: tree || double ? connectBracket(canvas, links, animateMatchIds) : () => {} };
}
