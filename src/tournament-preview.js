import { SWISS_MIN_COMPETITORS } from '../shared/tournament-swiss.ts';
import { buildBracket } from '../shared/tournament-bracket.ts';
import { bracketAvatar, bracketTeamMembers } from './bracket-person.js';
import { drawBoard } from './tournament-bracket.js';

const cleanups = new WeakMap();

export function renderTournamentPreview(root, {
  format, count, names = [], players = [], awaitingDraw = false, manual = false,
  interactive = false, activeSlot, onSelect, onSwap,
}) {
  cleanups.get(root)?.();
  const help = document.createElement('p');
  help.className = 'bracket-preview-note';
  if (format === 'DOUBLE_ELIMINATION' && count < 3) {
    help.textContent = 'La doble eliminación necesita al menos 3 competidores.';
    root.replaceChildren(help);
    return () => {};
  }

  if (format === 'SWISS' && count < SWISS_MIN_COMPETITORS) {
    help.textContent = 'El sistema suizo necesita al menos 4 competidores.';
    root.replaceChildren(help);
    return () => {};
  }

  const previousBoard = root.querySelector('.draw-board');
  const previousScroll = previousBoard?.scrollLeft || 0;
  const focused = document.activeElement;
  const focusedIndex = [...root.querySelectorAll('[data-preview-competitor]')].indexOf(focused);
  const roster = Array.from({ length: count }, (_, index) => players[index] || {
    id: `preview-empty-${index}`, name: names[index] || `Participante ${index + 1}`,
  });
  const byId = new Map(players.map((player) => [player.id, player]));
  const draw = buildBracket(format, roster);
  const firstRound = new Set(draw.rounds[0]?.matches.map(({ id }) => id));
  let draggedId;
  const playerButton = (id, name, matchId) => {
    const player = byId.get(id);
    const canMove = interactive && player && (format === 'ROUND_ROBIN' || firstRound.has(matchId));
    const details = document.createElement(canMove ? 'button' : 'span');
    details.className = 'bracket-preview-player';
    const nickname = document.createElement('span');
    nickname.textContent = name;
    nickname.className = 'bracket-preview-name';
    if (player && !player.vacant && !player.members) details.append(bracketAvatar(player));
    details.append(nickname);
    if (canMove) {
      details.type = 'button';
      details.dataset.previewCompetitor = id;
      details.draggable = true;
      details.setAttribute('aria-pressed', String(activeSlot === id));
      details.setAttribute('aria-label', `Mover a ${name}`);
      details.addEventListener('click', () => onSelect(id));
      details.addEventListener('dragstart', (event) => {
        draggedId = id;
        event.dataTransfer.setData('text/plain', name);
        event.dataTransfer.effectAllowed = 'move';
      });
      details.addEventListener('dragend', () => { draggedId = undefined; });
      details.addEventListener('dragover', (event) => {
        if (draggedId && draggedId !== id) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }
      });
      details.addEventListener('drop', (event) => {
        if (!draggedId) return;
        event.preventDefault();
        onSwap(draggedId, id);
        draggedId = undefined;
      });
    }
    if (!player?.members?.length) return details;
    const team = document.createElement('div');
    team.className = 'bracket-team';
    if (player.emblem) team.append(Object.assign(document.createElement('small'), { textContent: player.emblem, className: 'bracket-team-emblem' }));
    team.append(details, bracketTeamMembers(player.members));
    return team;
  };

  if (manual) {
    help.textContent = interactive
      ? 'Arrastrá una tarjeta sobre otra o tocá dos tarjetas para intercambiarlas. El torneo usará este orden al confirmar los cruces.'
      : 'Los cruces se confirmarán en el orden elegido por el organizador.';
  } else if (format === 'FREE_FOR_ALL') {
    help.textContent = 'Todos hacen la misma prueba. Al terminar, el organizador o el juez registra el podio según las reglas.';
  } else {
    help.textContent = awaitingDraw
      ? 'Vista de ejemplo. Los cruces se definirán en el sorteo.'
      : 'Vista de ejemplo con los invitados seleccionados. Los cruces se sortearán en la etapa final.';
  }

  const { section, cleanup } = drawBoard(draw, { preview: true, playerButton, compactByes: !manual });
  root.replaceChildren(help, section);
  section.querySelector('.draw-board').scrollLeft = previousScroll;
  if (focusedIndex >= 0) root.querySelectorAll('[data-preview-competitor]')[focusedIndex]?.focus({ preventScroll: true });
  const dispose = () => {
    cleanup();
    cleanups.delete(root);
  };
  cleanups.set(root, dispose);
  return dispose;
}
