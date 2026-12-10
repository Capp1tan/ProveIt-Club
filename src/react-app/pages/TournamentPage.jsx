import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { configureAmplify, getCurrentUser } from '../../auth-client.js';
import { communityAction } from '../../community-api.js';
import {swissRoundCount} from '../../../shared/tournament-swiss';
import {tournamentTeams as readTournamentTeams} from '../../../shared/tournament-teams';
import {isBotTestTournament,isTournamentTestBot} from '../../../shared/tournament-test-bots';
import { getClubTournament, registeredProfiles, pendingRoomInvitations, watchTournamentLobby, ensureClubTournamentDraw, recordClubDuelResult, tournamentCompetition } from '../../tournaments-api.js';
import { loadBadges, badgeElements, initializeAccess } from '../../badges.js';
import { createRealLobby } from '../../tournament-real-lobby.js';
import { attendancePanel, drawAudit, animateDraw, animateWinner, cancelDrawReveal } from '../../tournament-competition.js';
import { bracketAvatar, bracketTeamMembers } from '../../bracket-person.js';
import { drawBoard } from '../../tournament-bracket.js';
import { renderTournamentPreview } from '../../tournament-preview.js';
import { judgePanel, judgeComments } from '../../judge-ui.js';
import { prizePanel } from '../../tournament-prize.js';
import { mountChat } from '../../chat-ui.js';
import { deleteTournament } from '../../maintenance-api.js';
import { formats } from '../../tournament-formats.js';
import { scheduleLabel } from '../../tournament-schedule.js';
import { competitionStart, competitionState, hasManualDraw, usesCompetition } from '../../../shared/competition.ts';
import { resolveBracket } from '../../../shared/tournament-bracket.ts';
import { allEntriesPaid, canClaimTournamentChest, chestClaimDeadline, roomDeadline, roomIsClosed, tournamentIsLive, validatePodium } from '../../../shared/tournament-room.ts';
import './TournamentPage.css';
import '../../../site-theme.css';

const node = (tag, text = '', cls = '') => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; return el; };
const owner = (profile) => profile?.owner?.split('::')[0] || '';

function playerLink(id, name, profiles) {
  const profile = profiles.get(id);
  const bot = isTournamentTestBot(id);
  const link = node(bot ? 'span' : 'a', '', 'participant-trigger');
  if (!bot) {
    link.href = `/perfil/${encodeURIComponent(id)}`;
    link.setAttribute('aria-label', `Ver perfil de ${name}`);
  }
  const avatar = bracketAvatar({ id, name, avatarPath: profile?.avatarPath });
  const identity = node('span', '', 'bracket-player-copy');
  const nameLine = node('span', '', 'participant-name-line'); nameLine.append(node('span', name, 'participant-name'));
  const verified = badgeElements(owner(profile)).querySelector('[data-code="VERIFIED"]');
  if (verified) nameLine.append(verified);
  identity.append(nameLine);
  link.classList.add('bracket-player-entry');
  link.append(avatar, identity); return link;
}

function canDecideResult(t, profiles, user) {
  const isJudge = t.judgeIds?.some((id, i) => owner(profiles.get(id)) === user?.userId && (!t.rosterStatuses || t.rosterStatuses[t.participantIds.length + i] === 'ACCEPTED'));
  return t.arbitrationMode === 'ORGANIZER' ? user?.userId === t.createdBySub || user?.username === t.createdBySub : isJudge;
}

function needsBracketResultRepair(t) {
  if (t?.format !== 'SINGLE_ELIMINATION' || !t.winnerProfileId || !t.draw) return false;
  try {
    const draw = JSON.parse(t.draw), finalMatchId = draw.rounds?.at(-1)?.matches?.at(-1)?.id;
    return Boolean(finalMatchId && !draw.results?.[finalMatchId]);
  } catch { return false; }
}

function resultPanel(t, profiles, user, onSaved) {
  const shared = t.format === 'FREE_FOR_ALL';
  const card = node('section', '', 'tournament-panel react-result-panel');
  let tournamentTeams = []; try { tournamentTeams = JSON.parse(t.teams || '[]'); } catch {}
  const competitorNames = new Map(tournamentTeams.map((team) => [team.id, team.name]));
  if (needsBracketResultRepair(t)) return null;
  if (t.winnerProfileId) {
    card.append(node('h2', shared ? 'Podio de la prueba' : 'Resultado del torneo'), node('p', `🏆 ${t.winnerName || t.participantNames[t.participantIds.indexOf(t.winnerProfileId)] || 'Ganador'}`, 'duel-winner'));
    if (t.decidedAt) card.append(node('p', `Decisión registrada · ${scheduleLabel(t.decidedAt, t.timeZone)}`, 'field-help'));
    for (const [id, label] of [[t.runnerUpProfileId, '2.º puesto'], [t.thirdPlaceProfileId, '3.º puesto']]) if (id) { const i = t.participantIds.indexOf(id); const name = competitorNames.get(id) || t.participantNames[i]; if (name) card.append(node('p', `${label} · ${name}`)); }
    if (t.resultReason) card.append(node('p', `Motivo: ${t.resultReason}`));
    return card;
  }
  const canDecide = canDecideResult(t, profiles, user);
  if (!canDecide || !t.draw || !allEntriesPaid(t) || !tournamentIsLive(t)) return null;
  if (['SINGLE_ELIMINATION', 'SWISS'].includes(t.format)) return null;
  const competitors = tournamentTeams.length ? tournamentTeams.map((team) => ({ id: team.id, name: team.name })) : t.participantIds.map((id, index) => ({ id, name: t.participantNames[index] }));
  for (const competitor of competitors) competitorNames.set(competitor.id, competitor.name);
  const details = node('details', '', 'tournament-panel tournament-decision');
  const summary = node('summary', shared ? 'Registrar podio de la prueba' : 'Registrar decisión');
  if (shared) {
    details.open = true;
    details.classList.add('react-shared-podium');
  }
  details.append(summary);
  const form = node('form', '', 'duel-result-form'), winner = document.createElement('select'), kind = document.createElement('select'), reason = document.createElement('textarea'); winner.required = true;
  const matchByMatch = ['SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION'].includes(t.format);
  if (matchByMatch) summary.textContent = 'Registrar otra decisión';
  let bracket = null, available = null, finalMatchId = null, match = null;
  if (matchByMatch) {
    try { bracket = JSON.parse(t.draw); } catch {}
    if (!bracket?.rounds?.length) return null;
    available = [...resolveBracket(bracket)].filter(([, state]) => state.playable);
    if (!available.length) return null;
    finalMatchId = t.format === 'SINGLE_ELIMINATION'
      ? bracket.rounds.at(-1)?.matches.at(-1)?.id
      : bracket.rounds.flatMap((round) => round.matches).find((item) => item.id === 'gf-reset')?.id || bracket.rounds.flatMap((round) => round.matches).find((item) => item.id === 'gf')?.id;
    match = document.createElement('select');
    for (const [id, state] of available) {
      const option = node('option', `${state.round} · ${competitorNames.get(state.left)} vs. ${competitorNames.get(state.right)}`);
      option.value = id; match.append(option);
    }
    match.value = available[0][0]; match.required = true;
    const matchLabel = node('label', 'Encuentro pendiente'); matchLabel.append(match); form.append(matchLabel);
  }
  const placeholder = node('option', 'Elegí al ganador'); placeholder.value = ''; winner.append(placeholder);
  function updateWinnerChoices() {
    const keep = winner.value;
    winner.replaceChildren(placeholder.cloneNode(true));
    const state = matchByMatch ? available.find(([id]) => id === match.value)?.[1] : null;
    const ids = matchByMatch ? [state?.left, state?.right].filter(Boolean) : competitors.map((item) => item.id);
    ids.forEach((id) => { const option = node('option', competitorNames.get(id) || 'Competidor'); option.value = id; winner.append(option); });
    if (ids.includes(keep)) winner.value = keep;
  }
  updateWinnerChoices();
  match?.addEventListener('change', updateWinnerChoices);
  winner.dataset.resultWinner = '';
  const winnerLabel = node('label', shared ? 'Primer puesto' : 'Quién ganó'); winnerLabel.append(winner); form.append(winnerLabel);
  const second = document.createElement('select'), third = document.createElement('select');
  if (!matchByMatch && competitors.length > 2) for (const [select, label] of [[second, 'Segundo puesto (opcional)'], [third, 'Tercer puesto (opcional)']]) {
    const none = node('option', 'Sin definir'); none.value = ''; select.append(none);
    competitors.forEach(({ id, name }) => { const option = node('option', name); option.value = id; select.append(option); });
    const field = node('label', label); field.append(select); form.append(field);
  }
  if (shared) {
    const updatePodiumChoices = () => {
      for (const field of [second, third]) {
        const other = field === second ? third : second;
        for (const option of field.options) {
          option.disabled = Boolean(option.value && (option.value === winner.value || option.value === other.value));
        }
        if (field.selectedOptions[0]?.disabled) field.value = '';
      }
    };
    for (const field of [winner, second, third]) field.addEventListener('change', updatePodiumChoices);
  }
  const decisionKind = node('label', 'Tipo de decisión');
  for (const [value, label] of [['NORMAL', 'Resultado normal'], ['DISPUTED', 'Resultado discutido'], ['SANCTION', 'Sanción']]) { const option = node('option', label); option.value = value; kind.append(option); }
  decisionKind.append(kind); const reasonLabel = node('label', 'Motivo breve si hubo discusión o sanción'); reason.maxLength = 500; reason.rows = 3; reasonLabel.append(reason); form.append(decisionKind, reasonLabel);
  kind.addEventListener('change', () => { reason.required = kind.value !== 'NORMAL'; reason.minLength = reason.required ? 10 : 0; });
  const message = node('p', '', 'field-help'); message.setAttribute('role', 'status'); const save = node('button', shared ? 'Guardar podio' : matchByMatch ? 'Guardar ganador y avanzar' : 'Confirmar resultado', 'primary-button'); save.type = 'submit'; form.append(node('p', matchByMatch ? 'Elegí el encuentro pendiente y quién avanza. Los pases libres ya avanzan automáticamente.' : shared ? 'Cargá los puestos según el criterio acordado en las reglas. Con el primer puesto alcanza para cerrar la prueba.' : 'La decisión será definitiva y quedará registrada. Confirmala con los participantes antes de continuar.', 'field-help'), save, message);
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); if (!winner.value || save.disabled || (matchByMatch && !match.value)) return;
    try { validatePodium(competitors.map((item) => item.id), winner.value, second.value || null, third.value || null); }
    catch (cause) { message.textContent = cause.message; return; }
    const name = competitorNames.get(winner.value) || 'el ganador';
    const finalMatch = matchByMatch && match.value === finalMatchId;
    const confirmation = matchByMatch
      ? `¿Confirmar a ${name} como ganador de este encuentro?${finalMatch ? ' Esto finalizará el torneo.' : ' Avanzará a la siguiente ronda.'} La decisión no se podrá cambiar desde el sitio.`
      : `¿Confirmar a ${name} como ganador? Esta decisión quedará registrada y no se podrá cambiar desde el sitio.`;
    if (!window.confirm(confirmation)) return;
    save.disabled = true; message.textContent = 'Guardando resultado…';
    try {
      const saved = await recordClubDuelResult(t.id, winner.value, reason.value, kind.value, second.value || null, third.value || null, match?.value || null);
      if (matchByMatch) {
        const savedDraw = JSON.parse(saved?.draw || '{}');
        const accepted = finalMatch ? saved?.winnerProfileId === winner.value : savedDraw.results?.[match.value]?.winnerId === winner.value;
        if (!accepted) throw new Error('El servidor no confirmó el avance. Actualizá para revisar el estado.');
      } else if (!saved?.winnerProfileId) throw new Error('AWS no confirmó el resultado. Actualizá para revisar el estado.');
      onSaved();
    }
    catch (cause) { message.textContent = cause.message || 'No pudimos guardar el resultado.'; save.disabled = false; }
  });
  details.append(form); return details;
}

function chestClaimPanel(t, profileId) {
  if (!profileId) return null;
  const closesAt = t.roomClosed ? t.chestClaimUntil : canClaimTournamentChest(t, profileId) ? chestClaimDeadline(t) : null;
  if (!Number.isFinite(closesAt)) return null;
  const section = node('section', '', 'tournament-panel react-chest-claim');
  section.append(node('h2', 'Cofre del torneo'));
  const message = node('p', 'Verificando tu reclamo…', 'field-help'); message.setAttribute('role', 'status');
  const claim = node('button', 'Reclamar cofre', 'primary-button'); claim.type = 'button'; claim.disabled = true;
  const inventory = node('a', 'Ir al inventario ↗', 'react-chest-inventory-link'); inventory.href = '/perfil'; inventory.hidden = true;
  let claimSettled = false;
  section.append(node('p', 'Tenés 24 horas desde el resultado para reclamarlo. Una vez guardado en tu inventario, podés abrirlo cuando quieras.', 'field-help'), message, claim, inventory);
  const expired = Date.now() >= closesAt;
  if (expired) {
    message.textContent = 'El plazo para reclamar ya cerró. Si lo reclamaste, encontrás el cofre y las recompensas en el inventario de tu perfil.';
    claim.hidden = true; inventory.hidden = true;
  } else {
    claim.disabled = false;
    const timer = node('small', `Disponible hasta ${new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(closesAt)}.`);
    section.append(timer);
    void communityAction('CHEST_STATUS', { tournamentId: t.id, targetProfileId: profileId }).then((status) => {
      if (!section.isConnected || claimSettled) return;
      if (status.claimed) { message.textContent = 'Cofre reclamado y guardado en tu inventario.'; claim.hidden = true; inventory.hidden = false; }
      else if (status.expired) { message.textContent = 'El plazo para reclamar ya cerró.'; claim.hidden = true; }
      else { message.textContent = 'Todavía no reclamaste el cofre.'; }
    }).catch(() => { if (section.isConnected) message.textContent = 'Podés reclamarlo ahora; el servidor comprobará el plazo.'; });
    claim.addEventListener('click', async () => {
      if (claim.disabled) return;
      claim.disabled = true; message.textContent = 'Guardando el cofre en tu inventario…';
      try {
        const result = await communityAction('CHEST_CLAIM', { tournamentId: t.id, targetProfileId: profileId });
        claimSettled = true;
        message.textContent = result.alreadyClaimed ? 'Este cofre ya está guardado en tu inventario.' : 'Cofre reclamado y guardado en tu inventario.';
        claim.hidden = true; inventory.hidden = false;
      } catch (error) { message.textContent = error.message || 'No pudimos reclamar el cofre.'; claim.disabled = Date.now() >= closesAt; }
    });
  }
  return section;
}

export default function TournamentPage() {
  const { status: authStatus, user, profile } = useAuth();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate); navigateRef.current = navigate;
  const [params] = useSearchParams(); const id = params.get('id');
  const [phase, setPhase] = useState('loading'); const [error, setError] = useState('');
  const host = useRef(null);
  const title = useMemo(() => 'Torneo — ProveIt Club', []);

  useEffect(() => {
    if (!host.current || authStatus !== 'signed-in') return undefined;
    document.body.classList.add('proveit-theme');
    let alive = true, refreshBusy = false, refreshAgain = false, stopped = false, subscription, retryTimer, pollTimer, clockTimer, claimDeadlineTimer, pendingInvites = [], connected = false;
    let renderedLive = false;
    let teamImages, teamImagesUntil = 0;
    let currentUser = null, currentTournament = null, profiles = new Map(), cleanupChat, chatNode = null, chatRoomId = '', boardCleanup, boardNode, lastVersion = '', previousWinner = '', matchSaving = false;
    const container = host.current; container.replaceChildren();
    const peopleButton = (profileId, name) => playerLink(profileId, name, profiles);
    const viewerProfileId = () => profile?.id || Array.from(profiles.values()).find((person) => owner(person) === currentUser?.userId)?.id;
    const previewService = { button: peopleButton, setProfiles() {}, dismiss() {}, lock() {} };
    const realLobby = createRealLobby({ profilePreview: previewService, getUser: () => currentUser, getConnection: () => connected, onChanged: () => refresh(true) });

    let closeDrawReplay;
    function cleanupDraw() { closeDrawReplay?.(); cancelDrawReveal(); boardCleanup?.(); boardCleanup = null; }
    function closeChat() { cleanupChat?.(); cleanupChat = null; chatNode?.remove(); chatNode = null; chatRoomId = ''; }

    async function connect() {
      if (stopped || subscription || document.hidden || !id) return;
      try {
        subscription = await watchTournamentLobby(id, () => void refresh(true), () => {
          subscription?.unsubscribe(); subscription = null; connected = false; clearTimeout(retryTimer); retryTimer = setTimeout(() => void connect(), 15_000);
        }); connected = true;
      } catch { clearTimeout(retryTimer); retryTimer = setTimeout(() => void connect(), 15_000); }
    }

    function render(t, { invitations = [], invitationError = false } = {}) {
      if (!alive || !container.isConnected) return;
      clearTimeout(claimDeadlineTimer);
      const previousBoard = boardNode?.querySelector('.draw-board');
      const savedScroll = previousBoard?.scrollLeft || 0;
      const keepBracketFocus = previousBoard?.contains(document.activeElement);
      cleanupDraw();
      boardNode = null;
      if (t.roomClosed || roomIsClosed(t)) {
        closeChat(); container.replaceChildren(); const closed = node('section', '', 'tournament-panel room-closed');
        closed.append(node('h1', 'La sala está cerrada'), node('p', t.name || 'Torneo finalizado'), node('p', 'El chat cierra cinco minutos después del resultado.'));
        const history = node('a', 'Ir a mi historial ↗', 'primary-button react-history-link'); history.href = '/perfil'; closed.append(history); container.append(closed);
        const chest = chestClaimPanel(t, viewerProfileId());
        if (chest) {
          container.append(chest);
          claimDeadlineTimer = setTimeout(() => void refresh(true), Math.max(50, t.chestClaimUntil - Date.now() + 50));
        }
        setPhase('closed'); return;
      }
      const pendingResultRepair = needsBracketResultRepair(t);
      const winnerJustRecorded = Boolean(t.winnerProfileId && currentTournament?.id === t.id && !currentTournament.winnerProfileId);
      const drawJustCreated = Boolean(t.draw && currentTournament?.id === t.id && !currentTournament.draw);
      const animateMatchIds = new Set();
      if (t.draw && currentTournament?.id === t.id && currentTournament.draw) {
        try {
          const previous = JSON.parse(currentTournament.draw), next = JSON.parse(t.draw);
          const before = { ...previous.results, ...previous.roundRobinResults };
          const after = { ...next.results, ...next.roundRobinResults };
          for (const matchId of Object.keys(after)) if (!Object.hasOwn(before, matchId)) animateMatchIds.add(matchId);
        } catch {}
      }
      currentTournament = t;
      renderedLive = tournamentIsLive(t);
      const roomClosesAt = t.roomClosesAt ?? roomDeadline(t);
      if (t.status === 'COMPLETED' && Number.isFinite(roomClosesAt) && Date.now() < roomClosesAt) claimDeadlineTimer = setTimeout(() => void refresh(true), Math.max(50, roomClosesAt - Date.now() + 50));
      if (chatRoomId !== t.id) { closeChat(); chatNode = node('section', '', 'react-tournament-chat'); chatNode.setAttribute('aria-label', 'Chat del torneo'); chatNode.id = 'reactTournamentChat'; cleanupChat = mountChat(chatNode, { roomType: 'TOURNAMENT', roomId: t.id }); chatRoomId = t.id; }
      container.replaceChildren();
      const shared = t.format === 'FREE_FOR_ALL';
      const format = formats.find((item) => item.id === t.format);
      const statuses = t.rosterStatuses || Array(t.participantIds.length + t.judgeIds.length + (t.treasurerId ? 1 : 0)).fill('ACCEPTED');
      const savedDraw = Boolean(t.draw && (usesCompetition(t) || t.status === 'READY' || t.status === 'COMPLETED'));
      const ready = Boolean(t.rosterStatuses?.length && t.rosterStatuses.every((value) => value === 'ACCEPTED') && allEntriesPaid(t) && t.creationPaymentStatus !== 'REVERSED');
      const bracketFocus = ready && (savedDraw || usesCompetition(t));
      const hero = node('header', '', 'tournament-cover react-tournament-cover'), copy = node('div', '', 'tournament-cover-content');
      copy.append(node('p', pendingResultRepair ? 'RESULTADO INCOMPLETO · CONTINUÁ LA LLAVE' : t.winnerProfileId ? 'TORNEO FINALIZADO' : savedDraw ? (shared ? 'TODOS CONFIRMADOS · PRUEBA PREPARADA' : hasManualDraw(t) ? 'TODOS CONFIRMADOS · CRUCES ELEGIDOS' : 'TODOS CONFIRMADOS · SORTEO GUARDADO') : 'SALA DE ESPERA', 'eyebrow'), node('h1', t.name), node('p', t.activity));
      if (isBotTestTournament(t)) copy.append(node('p', 'Torneo de prueba · Sin cargos ni premios del club', 'field-help'));
      if (t.overview) copy.append(node('p', t.overview, 'lobby-overview'));
      hero.append(copy);
      if (t.coverPath) void import('../../tournament-cover.js').then(({ tournamentCoverUrl }) => tournamentCoverUrl(t.id)).then((url) => { if (url && hero.isConnected) { const image = node('img'); image.alt = `Portada de ${t.name}`; image.src = url; hero.prepend(image); } }).catch(() => {});
      const lobby = realLobby.render(t, { bracketFocus, invitations, invitationError });
      const drawTools = node('footer', '', 'react-draw-tools');
      const controls = attendancePanel(t, { sub: currentUser?.userId, profiles, positionTools: drawTools, onChanged: () => refresh(true) });
      const decision = resultPanel(t, profiles, currentUser, () => void refresh(true));
      const tournamentTeams = readTournamentTeams(t.teams);
      const formatName = tournamentTeams.length && t.format === 'DUEL' ? 'Duelo por equipos' : format?.name || t.format;
      const teamSummary = tournamentTeams.length ? `${tournamentTeams.length} equipos · ${t.participantIds.length} jugadores` : '';
      const info = node('section', '', 'react-tournament-info');
      const rules = node('div', '', 'react-tournament-rules');
      rules.id = 'reglas-torneo';
      rules.append(node('h3', 'Reglas y formato'));
      if (!bracketFocus) rules.append(node('p', [formatName, teamSummary].filter(Boolean).join(' · ')));
      if (format && formatName === format.name) rules.append(node('p', format.description));
      rules.append(node('p', t.description || 'El organizador todavía no agregó reglas.', 'react-room-rules-text'));
      const conditions = node('div', '', 'react-tournament-conditions');
      conditions.append(node('h3', 'Condiciones del torneo'));
      const judges = t.judgeNames?.filter(Boolean) || [];
      const arbitration = t.judgeIds?.length
        ? [judges.length ? `Jurado · ${judges.join(', ')}` : 'Jurado designado', t.termsVersion ? `Versión ${t.termsVersion}` : ''].filter(Boolean).join(' · ')
        : 'El organizador registra el resultado.';
      conditions.append(node('p', arbitration));
      if (t.judgeIds?.some(id => t.participantIds.includes(id))) {
        conditions.append(node('p', 'Un integrante del jurado también compite.', 'arbitration-warning'));
      }
      const canEditRules = currentUser?.userId === t.createdBySub || t.judgeIds?.some((judgeId, index) => owner(profiles.get(judgeId)) === currentUser?.userId && statuses[t.participantIds.length + index] === 'ACCEPTED');
      if (canEditRules || t.judgeIds?.length) {
        const panel = judgePanel(t, { canEditRules, inline: true, onChanged: () => refresh(true) });
        if (panel.childElementCount) {
          const actions = node('details');
          actions.append(node('summary', t.judgeIds?.length ? 'Opciones del jurado' : 'Editar condiciones'), panel);
          conditions.append(actions);
        }
      }
      info.append(rules, conditions);
      let replayOriginal;
      if (bracketFocus) {
        const stage = node('section', '', 'tournament-bracket-stage react-bracket-stage'), heading = node('header', '', 'bracket-stage-heading');
        if (Date.now() >= teamImagesUntil && tournamentTeams.some((team) => team.imagePath)) {
          teamImagesUntil = Date.now() + 90_000;
          teamImages = communityAction('TEAM_IMAGE_URLS', { tournamentId: t.id }).then(({images}) => images).catch(() => {
            teamImagesUntil = 0;
            return {};
          });
        }
        const teamsById = new Map(tournamentTeams.map((team) => [team.id, team]));
        const competitor = (id) => {
          const profile = profiles.get(id);
          return { id, name: profile?.nickname || t.participantNames[t.participantIds.indexOf(id)] || 'Integrante', avatarPath: profile?.avatarPath };
        };
        const teamButton = (profileId, name) => {
          const team = teamsById.get(profileId);
          if (!team) return peopleButton(profileId, name);
          const item = node('div', '', 'bracket-team');
          const heading = node('div', '', 'bracket-team-heading');
          const title = node('strong', name, 'bracket-team-name');
          title.title = name;
          if (team.emblem) heading.append(node('span', team.emblem, 'bracket-team-emblem'));
          if (team.imagePath && teamImages) void teamImages.then((images) => {
            if (images[team.id] && heading.isConnected) {
              const image = node('img', '', 'bracket-team-logo');
              image.alt = ''; image.src = images[team.id];
              image.addEventListener('error', () => image.remove(), { once: true });
              heading.prepend(image);
            }
          });
          heading.append(title);
          item.append(heading, bracketTeamMembers(team.memberIds.map(id => ({ ...competitor(id), captain: id === team.captainId }))));
          return item;
        };
        if (accessRef.current?.isCreator === true) {
          replayOriginal = (original) => {
            if (closeDrawReplay || !drawTools.isConnected) return;
            const dialog = node('dialog', '', 'react-draw-replay');
            dialog.setAttribute('aria-label', 'Repetición del sorteo original');
            const close = node('button', 'Cerrar repetición', 'format-choice');
            close.type = 'button';
            const board = drawBoard(original, { playerButton: teamButton, teamStyles: teamsById, statusText: 'Sorteo original' });
            board.section.id = 'tournamentDrawReplay';
            board.section.classList.add('tournament-preview');
            dialog.append(close, board.section);
            closeDrawReplay = () => {
              closeDrawReplay = undefined;
              if (board.section.dataset.revealing) cancelDrawReveal();
              board.cleanup();
              if (dialog.open) dialog.close();
              dialog.remove();
            };
            close.addEventListener('click', () => dialog.close());
            dialog.addEventListener('close', () => { if (dialog.isConnected) closeDrawReplay?.(); }, { once: true });
            drawTools.append(dialog);
            dialog.showModal();
            animateDraw(t, board.section, currentUser?.userId, { replay: true });
          };
        }
        heading.append(node('h2', t.name), node('p', [t.activity, formatName, teamSummary].filter(Boolean).join(' · ')), info);
        stage.append(heading);
        if (shared) {
          const how = node('section', '', 'react-shared-explainer');
          how.append(
            node('strong', 'Una prueba, un podio'),
            node('p', 'Todos hacen la misma prueba con el criterio acordado en las reglas. Por ejemplo, en una carrera gana el menor tiempo.'),
            node('p', t.winnerProfileId ? 'Los puestos confirmados se muestran debajo de los participantes.'
              : 'Al terminar, el organizador o el juez registra el primer puesto. También puede cargar segundo y tercero.'),
          );
          const rules = node('a', 'Ver reglas de la prueba ↓');
          rules.href = '#reglas-torneo';
          how.append(rules);
          stage.append(how);
        }
        if (!savedDraw && controls) stage.append(controls);
        if (savedDraw) {
          let parsed; try { parsed = JSON.parse(t.draw); } catch {}
          const repairWindowOpen = pendingResultRepair && !roomIsClosed(t) && Number.isFinite(competitionStart(t)) && Date.now() >= competitionStart(t) && allEntriesPaid(t) && t.rosterStatuses?.length && t.rosterStatuses.every((state) => state === 'ACCEPTED');
          const interactiveDecision = parsed && (tournamentIsLive(t) || repairWindowOpen)
            && canDecideResult(t, profiles, currentUser) && allEntriesPaid(t);
          const knockout = ['SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION'].includes(t.format);
          const byMatch = knockout || t.format === 'ROUND_ROBIN' || t.format === 'SWISS';
          const finalMatchId = t.format === 'SINGLE_ELIMINATION' ? parsed?.rounds.at(-1)?.matches.at(-1)?.id
            : t.format === 'DOUBLE_ELIMINATION'
              ? (parsed?.rounds.some((round) => round.matches.some((match) => match.id === 'gf-reset')) ? 'gf-reset' : 'gf')
              : null;
          const teamAdvance = teamsById.size > 0 && (knockout || t.format === 'DUEL');
          const resultActions = node('div', '', 'react-bracket-result-actions');
          const chooseWinner = interactiveDecision && !shared ? async (matchId, winnerProfileId, button, publishFinal = false) => {
            if (matchSaving) return;
            const closesTournament = !byMatch || matchId === finalMatchId;
            const name = parsed.order.find((player) => player.id === winnerProfileId)?.name || 'este competidor';
            const closesSwiss = t.format === 'SWISS' && parsed.rounds.length >= swissRoundCount(parsed.order.length)
              && [...resolveBracket(parsed).values()].filter((match) => match.playable).length === 1;
            if (closesSwiss && !window.confirm('¿Guardar el último resultado y cerrar el torneo con la clasificación final?')) return;
            if (closesTournament && teamAdvance && !publishFinal) {
              const publish = node('button', 'Publicar campeón', 'primary-button');
              const cancel = node('button', 'Deshacer selección', 'format-choice');
              publish.type = cancel.type = 'button';
              publish.addEventListener('click', async () => {
                cancel.disabled = true;
                try { await chooseWinner(matchId, winnerProfileId, publish, true); }
                finally { cancel.disabled = false; }
              });
              cancel.addEventListener('click', () => { resultActions.replaceChildren(); button.focus({ preventScroll: true }); });
              const slot = stage.querySelector('[data-match-id="bracket-champion"] [data-slot="0"]');
              if (slot) {
                slot.textContent = name;
                slot.dataset.pendingChampion = 'true';
              }
              cancel.addEventListener('click', () => {
                if (slot) {
                  slot.textContent = 'Por definir';
                  delete slot.dataset.pendingChampion;
                }
              }, { once: true });
              resultActions.replaceChildren(node('p', name + ' como campeón · pendiente de publicación'), publish, cancel);
              publish.focus();
              return;
            }
            if (closesTournament && !teamAdvance && !window.confirm(`¿Confirmar a ${name} como ganador del torneo?`)) return;
            matchSaving = true;
            button.disabled = true;
            try {
              const saved = await recordClubDuelResult(t.id, winnerProfileId, '', 'NORMAL', null, null, byMatch ? matchId : null);
              const confirmed = closesTournament ? saved?.winnerProfileId === winnerProfileId
                : resolveBracket(JSON.parse(saved?.draw || '{}')).get(matchId)?.winner === winnerProfileId;
              if (!confirmed) throw new Error('No pudimos confirmar el resultado. Actualizá la sala e intentá de nuevo.');
              setError('');
              await refresh(true);
            } catch (cause) { setError(cause?.message || 'No pudimos guardar el resultado.'); }
            finally { matchSaving = false; button.disabled = false; }
          } : undefined;
          if (parsed) { const board = drawBoard(parsed, { winnerId: pendingResultRepair ? null : t.winnerProfileId, statusText: shared ? (t.winnerProfileId ? 'Prueba finalizada' : tournamentIsLive(t) ? 'Prueba en curso' : 'Prueba preparada') : pendingResultRepair ? 'Resultado incompleto · continuá la llave' : hasManualDraw(t) && !t.winnerProfileId ? 'Cruces elegidos' : undefined, playerButton: teamButton, selfPlayer: (profileId) => (teamsById.get(profileId)?.memberIds || [profileId]).some((memberId) => owner(profiles.get(memberId)) === currentUser?.userId), onChooseWinner: chooseWinner, teamStyles: teamsById, draggableWinners: teamAdvance && Boolean(chooseWinner), animateMatchIds }); boardCleanup = board.cleanup; boardNode = board.section; stage.append(board.section); }
          if (interactiveDecision && teamAdvance) {
            const latest = Object.entries(parsed.results || {}).reverse().find(([, result]) => result.decidedBySub === currentUser.userId);
            if (latest) {
              const [matchId, result] = latest;
              const undo = node('button', 'Deshacer último avance', 'format-choice');
              undo.type = 'button';
              undo.addEventListener('click', async () => {
                if (matchSaving) return;
                matchSaving = true;
                undo.disabled = true;
                try {
                  await tournamentCompetition(t.id, 'UNDO_MATCH', { fromProfileId: matchId, reason: result.decidedAt });
                  await refresh(true);
                } catch (cause) { setError(cause.message); }
                finally { matchSaving = false; undo.disabled = false; }
              });
              stage.append(undo);
            }
            stage.append(resultActions);
          }
          if (shared && decision) stage.append(decision);
          if (lobby.childElementCount) container.append(lobby);
          container.append(stage);
          const currentBoard = boardNode?.querySelector('.draw-board');
          if (currentBoard) {
            currentBoard.scrollLeft = savedScroll;
            if (keepBracketFocus) currentBoard.focus({ preventScroll: true });
          }
          if (boardNode && winnerJustRecorded) animateWinner(boardNode, t.winnerProfileId);
          else if (boardNode && drawJustCreated && (competitionState(t).rosterDraw || (!shared && !hasManualDraw(t)))) void animateDraw(t, boardNode, currentUser?.userId);
          if (controls) stage.append(controls);
            } else {
          const preview = node('div', '', 'bracket-stage-preview'); preview.append(node('h3', shared ? 'Prueba por preparar' : hasManualDraw(t) ? 'Llave elegida' : 'Llave por sortear'));
          const model = node('div');
          const competitors = teamsById.size
            ? tournamentTeams.map(({ id, name, memberIds, captainId, emblem, color }) => ({ id, name, emblem, color, members: memberIds.map(memberId => ({ ...competitor(memberId), captain: memberId === captainId })) }))
            : t.participantIds.map(competitor);
          const manualOrder = competitionState(t).manualOrder;
          const ordered = manualOrder ? manualOrder.map(id => competitors.find(item => item.id === id)).filter(Boolean) : competitors;
          const dispose = renderTournamentPreview(model, { format: t.format, count: competitors.length, players:ordered, awaitingDraw: !manualOrder, manual:Boolean(manualOrder) }); boardCleanup = dispose; preview.append(model); stage.append(preview); if (lobby.childElementCount) container.append(lobby); container.append(stage);
        }
      } else { container.append(lobby, info); if (controls) container.append(controls); }
      if (t.prizeTitle || t.prizeExpected === true) {
        const canEditPrize = t.arbitrationMode === 'ORGANIZER' ? currentUser?.userId === t.createdBySub : (t.judgeIds || []).some((judgeId, index) => ['ACCEPTED'].includes(statuses[t.participantIds.length + index]) && owner(profiles.get(judgeId)) === currentUser?.userId);
        container.append(prizePanel(t, { canEdit: canEditPrize, onSaved: () => void refresh(true) }));
      }
      if (savedDraw && !shared) {
        try { const audit = drawAudit(t, { onReplay: replayOriginal }); if (audit) drawTools.prepend(audit); } catch {}
      }
      if (decision && !decision.isConnected) container.append(decision);
      const chestClaim = chestClaimPanel(t, viewerProfileId()); if (chestClaim) container.append(chestClaim);
      if (t.status === 'COMPLETED') container.append(judgeComments(t.id));
      if (chatRoomId === t.id && chatNode) container.append(chatNode);
      if (accessRef.current?.isCreator || currentUser?.userId === t.createdBySub) {
        const remove = node('button', 'Eliminar torneo', 'danger-button'); remove.type = 'button'; remove.addEventListener('click', async () => { remove.disabled = true; try { if (await deleteTournament(t.id, { name: t.name })) navigateRef.current('/torneos', { replace: true }); else remove.disabled = false; } catch (cause) { setError(cause.message); remove.disabled = false; } }); container.append(remove);
      }
      if (drawTools.childElementCount) container.append(drawTools);
      for (const control of container.querySelectorAll('[data-draw-schedule]')) control.disabled = Date.now() < Date.parse(t.startsAt);
      previousWinner = t.winnerProfileId || '';
      setPhase(t.winnerProfileId ? 'done' : t.draw ? (shared ? (renderedLive ? 'shared-live' : 'shared-ready') : 'ready') : 'waiting');
    }

    const accessRef = { current: null };
    async function refresh(force = false) {
      if (!alive || stopped || !id || document.hidden) return;
      if (refreshBusy) { refreshAgain = true; return; }
      refreshBusy = true;
      try {
        let t = await getClubTournament(id, viewerProfileId());
        if (!t) throw new Error('Este torneo fue eliminado o ya no está disponible.');
        if (!usesCompetition(t) && !t.draw && t.rosterStatuses?.length && t.rosterStatuses.every((state) => state === 'ACCEPTED') && currentUser?.userId === t.createdBySub) t = await ensureClubTournamentDraw(id) || t;
        const version = `${t.updatedAt || ''}:${t.draw || ''}:${t.winnerProfileId || ''}:${t.rosterStatuses?.join(',') || ''}:${t.roomClosed || roomIsClosed(t)}:${t.chestClaimUntil || ''}:${tournamentIsLive(t)}`;
        const revealing = container.querySelector('#tournamentDraw[data-revealing]');
        if (revealing && version === lastVersion) return;
        if (version !== lastVersion) {
          let invitations = [], invitationError = false;
          if (!t.winnerProfileId && t.status !== 'COMPLETED' && t.rosterStatuses?.includes('PENDING')) try { invitations = await pendingRoomInvitations(t); } catch { invitationError = true; }
          if (!alive || stopped) return;
          render(t, { invitations, invitationError }); lastVersion = invitationError ? '' : version;
        }
        setError('');
      } catch (cause) { if (alive) setError(cause?.message || 'No pudimos cargar este torneo.'); }
      finally { refreshBusy = false; if (refreshAgain) { refreshAgain = false; setTimeout(() => void refresh(), 200); } }
    }

    async function initialize() {
      try {
        if (!id) throw new Error('El enlace no incluye un torneo.');
        if (!await configureAmplify()) throw new Error('No pudimos conectar con AWS. Recargá para intentar de nuevo.');
        currentUser = await getCurrentUser();
        accessRef.current = await initializeAccess();
        await Promise.all([loadBadges().catch(() => {}), registeredProfiles().then((items) => { profiles = new Map(items.map((profile) => [profile.id, profile])); }).catch(() => {})]);
        if (!alive) return;
        await refresh(true); if (!alive) return;
        await connect();
        pollTimer = setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
        clockTimer = setInterval(() => {
          realLobby.clock();
          if (currentTournament && tournamentIsLive(currentTournament) !== renderedLive) void refresh();
          if (currentTournament) for (const control of container.querySelectorAll('[data-draw-schedule]')) {
            control.disabled = control.closest('[data-competition-busy]') !== null || Date.now() < Date.parse(currentTournament.startsAt);
          }
        }, 1000);
      } catch (cause) { if (alive) { setError(cause?.name === 'UserUnAuthenticatedException' ? 'Ingresá con tu cuenta para abrir este torneo.' : cause?.message || 'No pudimos abrir el torneo.'); setPhase('error'); } }
    }
    const onVisible = () => { if (!document.hidden) { realLobby.clock(); void connect(); void refresh(true); } };
    const onInvitation = () => void refresh(true);
    document.addEventListener('visibilitychange', onVisible); window.addEventListener('proveit:invitation-updated', onInvitation);
    void initialize();
    return () => {
      alive = false; stopped = true; clearTimeout(retryTimer); clearTimeout(claimDeadlineTimer); clearInterval(pollTimer); clearInterval(clockTimer); subscription?.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('proveit:invitation-updated', onInvitation);
      cleanupDraw(); closeChat(); realLobby.destroy(); container.replaceChildren();
      document.body.classList.remove('proveit-theme');
    };
  }, [id, authStatus, user?.userId, profile?.id]);

  useEffect(() => { document.title = title; }, [title]);

  if (authStatus !== 'signed-in' && authStatus !== 'checking') return <main className="react-tournament-page"><section className="react-tournament-notice"><h1>Ingresá para abrir el torneo</h1><p>La sala consulta confirmaciones y datos según los permisos de tu cuenta.</p><Link className="react-primary" to="/ingresar">Ingresar ↗</Link></section></main>;
  return <main className="react-tournament-page"><div className="react-tournament-heading"><Link to="/torneos">← Torneos</Link>{phase !== 'loading' && <span data-phase={phase}>{phase === 'done' ? 'Finalizado' : phase === 'ready' ? 'Cruces listos' : phase === 'shared-live' ? 'Prueba en curso' : phase === 'shared-ready' ? 'Prueba preparada' : phase === 'waiting' ? 'Sala de espera' : 'Torneo'}</span>}</div>{error && <p className="react-tournament-error" role="alert">{error} {phase === 'error' && <button type="button" onClick={() => window.dispatchEvent(new Event('proveit:invitation-updated'))}>Reintentar</button>}</p>}{phase === 'loading' && <p role="status">Cargando torneo…</p>}<div ref={host} className="react-tournament-content" /></main>;
}
