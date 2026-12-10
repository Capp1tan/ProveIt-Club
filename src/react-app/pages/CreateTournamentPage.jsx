import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {SWISS_MIN_COMPETITORS, swissRoundCount} from '../../../shared/tournament-swiss';
import { formats, formatImage } from '../../tournament-formats.js';
import { avatarUrl } from '../../auth-client.js';
import { registeredProfiles, createClubTournament, tournamentClient } from '../../tournaments-api.js';
import { prepareCover, uploadTournamentCover } from '../../tournament-cover.js';
import { editCover } from '../../cover-editor.js';
import { money, tournamentFee } from '../../billing-api.js';
import { localToUtc, scheduleLabel, zoneLabel } from '../../tournament-schedule.js';
import { participantShareCents, tournamentCreationCostCents } from '../../../shared/tournament-pricing.ts';
import {isTournamentTestBot} from '../../../shared/tournament-test-bots';
import {teamColors, teamColor} from '../../../shared/tournament-teams';
import { useAuth } from '../auth/AuthProvider.jsx';
import '../../../tournament.css';
import './CreateTournamentPage.css';

const MAX_PLAYERS = 64;
const MAX_JUDGES = 16;
const UUID = /^[a-f0-9-]{36}$/i;
const statusError = (error) => error?.name === 'UserUnAuthenticatedException' ? 'Ingresá a tu cuenta para crear torneos.' : error?.message || 'No pudimos completar la operación.';

function makeDraftKey(userId) { return `proveit:tournament-draft:v2:${userId}`; }
function owner(profile) { return profile?.owner?.split('::')[0] || (isTournamentTestBot(profile?.id) ? profile.id : ''); }
function localDateValue() {
  const date = new Date(Date.now() + 3 * 60_000);
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 16);
}

function ProfileAvatar({ profile }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let alive = true;
    if (profile.avatarPath) void avatarUrl(profile.avatarPath, { profileId: profile.id }).then((url) => { if (alive) setImage(url || ''); }).catch(() => {});
    return () => { alive = false; };
  }, [profile.id, profile.avatarPath]);
  return <span className="react-create-avatar">{image ? <img src={image} alt="" loading="lazy" /> : Array.from(profile.nickname || '?')[0]?.toUpperCase()}</span>;
}

function TeamLogoPreview({ file }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url && <img className="react-create-team-logo" src={url} alt="Vista previa del logo del equipo" />;
}

function ChoiceCards({ legend, value, options, onChange, disabled=false }) {
  const group = useId();
  return <fieldset className="react-create-choice" disabled={disabled}><legend>{legend}</legend><div>{options.map(([key, label]) => <label key={key} className={value === key ? 'is-selected' : ''}><input type="radio" name={group} checked={value === key} onChange={() => onChange(key)} /><span>{label}</span></label>)}</div></fieldset>;
}

function CompetitionFormats({ selected, onSelect, count, teamMode, locked }) {
  return <details open className="react-create-disclosure react-create-format-options">
    <summary>02 · Formato de competencia</summary>
    <div className="react-create-disclosure-body">
      <div className="react-create-formats">{formats.map((option) => {
        const duel = option.id === 'DUEL';
        const name = duel && teamMode ? 'Duelo por equipos' : option.name;
        const units = teamMode ? 'equipos' : 'participantes';
        const reason = locked ? 'Publicación pendiente'
          : duel && count !== 2 ? 'Requiere 2 ' + units
          : option.minParticipants > count ? 'Mínimo ' + option.minParticipants + ' ' + units : '';
        return <button type="button" key={option.id} className="react-create-format" aria-pressed={selected === option.id}
          aria-label={reason ? name + '. ' + reason : name} disabled={Boolean(reason)} onClick={() => onSelect(option.id)}>
          <span dangerouslySetInnerHTML={{ __html: formatImage(option.id) }} />
          <b>{name}</b>{reason && <small>{reason}</small>}
        </button>;
      })}</div>
    </div>
  </details>;
}

function CompetitionFormatGuide({ selected, count, teamMode }) {
  const format = formats.find((item) => item.id === selected);
  return <aside className="react-create-format-guide" aria-live="polite">
    <h3>{selected === 'DUEL' && teamMode ? 'Duelo por equipos' : format.name}</h3>
    <p>{selected === 'DUEL' && teamMode ? 'Dos equipos compiten entre sí. El juez o el organizador registra al ganador.' : format.description}</p>
    <p>{selected === 'DUEL' && teamMode ? 'Cada integrante confirma su invitación.' : format.example}</p>
    <p>{selected === 'SWISS' && count >= SWISS_MIN_COMPETITORS ? 'Con tu cupo se juegan ' + swissRoundCount(count) + ' rondas. ' + format.detail : format.detail}</p>
  </aside>;
}

export default function CreateTournamentPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requestedBot = params.get('bot');
  const { status: authStatus, user, profile } = useAuth();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [step, setStep] = useState(1);
  const [fields, setFields] = useState({ name: '', activity: '', overview: '', description: '', count: 2, arbitrationMode: 'JUDGES', payerMode:'PARTICIPANTS', prizeExpected: false, prizeTitle: '', prizeHolder: '', startsLocal: localDateValue() });
  const [startsEdited, setStartsEdited] = useState(false);
  const [pairingMode, setPairingMode] = useState('RANDOM');
  const [manualSlots, setManualSlots] = useState([]);
  const [activeSlot, setActiveSlot] = useState(null);
  const [selectedFormat, setSelectedFormat] = useState('DUEL');
  const [teamMode, setTeamMode] = useState(false);
  const [teamCountSetting, setTeamCountSetting] = useState(2);
  const [teamAssignments, setTeamAssignments] = useState({});
  const [teamNames, setTeamNames] = useState([]);
  const [teamCaptains, setTeamCaptains] = useState({});
  const [teamEmblems, setTeamEmblems] = useState({});
  const [teamPalette, setTeamPalette] = useState({});
  const [teamFiles, setTeamFiles] = useState({});
  const [participants, setParticipants] = useState([]);
  const [judges, setJudges] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [cover, setCover] = useState(null);
  const [coverUrl, setCoverUrl] = useState('');
  const [coverWorking, setCoverWorking] = useState(false);
  const [prizeFile, setPrizeFile] = useState(null);
  const [fee, setFee] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const tournamentId = useRef(crypto.randomUUID());
  const coverInput = useRef(null);
  const prizeInput = useRef(null);
  const coverAbort = useRef(null);
  const stageOne = useRef(null);
  const stageTwo = useRef(null);
  const bracketPreview = useRef(null);
  const cache = useRef(null);

  const noJudge = fields.arbitrationMode === 'ORGANIZER';
  const capacity = Number(fields.count);
  const teamCount = teamMode ? Math.min(teamCountSetting, capacity) : 0;
  const competitionCount = teamMode ? teamCount : capacity;
  const botTest = participants.some(isTournamentTestBot);
  const hasTestBots = profiles.some((person) => isTournamentTestBot(person.id));
  const organizerExempt = fields.payerMode === 'ORGANIZER' && fee?.exempt;
  const selectedPeople = useMemo(() => profiles.filter((item) => participants.includes(item.id)), [profiles, participants]);
  const teamRoster = useMemo(() => teamMode ? Array.from({ length: teamCount }, (_, index) => ({
    name: teamNames[index] || `Equipo ${index + 1}`,
    members: selectedPeople.filter((person) => Number(teamAssignments[person.id]) === index),
  })) : [], [teamMode, teamCount, teamNames, teamAssignments, selectedPeople]);
  const manualSupported = !['FREE_FOR_ALL', 'SWISS'].includes(selectedFormat);
  const manual = manualSupported && pairingMode === 'MANUAL';
  const previewPlayers = useMemo(() => {
    const people = new Map(selectedPeople.map((person) => [person.id, person]));
    const competitors = teamMode
      ? teamRoster.map((team, index) => ({
        id: 'team-' + index, name: team.name, emblem: teamEmblems[index], color: teamPalette[index],
        members: team.members.map(({id,nickname,avatarPath}) => ({id,name:nickname,avatarPath,captain:id===teamCaptains[index]})),
      }))
      : participants.map((id, index) => ({ id, name: people.get(id)?.nickname || `Invitado ${index + 1}`, avatarPath: people.get(id)?.avatarPath }));
    if (!manual) return competitors;
    const byId = new Map(competitors.map((competitor) => [competitor.id, competitor]));
    const slots = Array.from({ length: competitionCount }, (_, index) => byId.get(manualSlots[index]));
    const placed = new Set(slots.filter(Boolean).map(({ id }) => id));
    const unplaced = competitors.filter(({ id }) => !placed.has(id));
    return slots.map((competitor, index) => competitor ?? unplaced.shift() ?? {
      id: `vacant-${index}`, name: 'Cupo por invitar', vacant: true,
    });
  }, [teamMode, teamRoster, teamCaptains, teamEmblems, teamPalette, participants, selectedPeople, manual, manualSlots, competitionCount]);

  const swapSlots = useCallback((from, to) => {
    if (from === to) return;
    const order = previewPlayers.map(({ id }) => id);
    const left = order.indexOf(from);
    const right = order.indexOf(to);
    if (left === -1 || right === -1) return;
    [order[left], order[right]] = [order[right], order[left]];
    setManualSlots(order);
    setActiveSlot(null);
  }, [previewPlayers]);

  const filteredPeople = useMemo(() => {
    const query = peopleQuery.trim().toLocaleLowerCase('es');
    return profiles.filter((item) => !query || item.nickname.toLocaleLowerCase('es').includes(query));
  }, [profiles, peopleQuery]);

  useEffect(() => {
    if (!cover) { setCoverUrl(''); return undefined; }
    const url = URL.createObjectURL(cover.blob);
    setCoverUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  useEffect(() => () => coverAbort.current?.abort(), []);

  const setField = useCallback((key, value) => setFields((current) => ({ ...current, [key]: value })), []);

  useEffect(() => {
    if (authStatus !== 'signed-in' || !user?.userId) return;
    let alive = true;
    const request = () => {
      try {
        const raw = sessionStorage.getItem(makeDraftKey(user.userId));
        const draft = raw ? JSON.parse(raw) : null;
        if (!alive) return;
        if (!draft) {
          setDraftReady(true);
          void tournamentFee().then((pricing) => { if (alive) setFee(pricing); }).catch((cause) => { if (alive) { setNotice(statusError(cause)); setError(true); } });
          return;
        }
        if (typeof draft.name === 'string') setField('name', draft.name);
        if (typeof draft.activity === 'string') setField('activity', draft.activity);
        if (typeof draft.overview === 'string') setField('overview', draft.overview);
        if (typeof draft.description === 'string') setField('description', draft.description);
        if (Number.isInteger(draft.participantLimit) && draft.participantLimit >= 2 && draft.participantLimit <= MAX_PLAYERS) setField('count', draft.participantLimit);
        if (['JUDGES', 'ORGANIZER'].includes(draft.arbitrationMode)) setField('arbitrationMode', draft.arbitrationMode);
        if (['ORGANIZER','PARTICIPANTS'].includes(draft.payerMode)) setField('payerMode',draft.payerMode);
        setField('prizeExpected', draft.prizeExpected === true || draft.prizeExpected === 'yes');
        for (const key of ['prizeTitle', 'prizeHolder']) if (typeof draft[key] === 'string') setField(key, draft[key]);
        const edited = draft.startsEdited ?? (draft.step === 2 && typeof draft.startsLocal === 'string');
        setStartsEdited(edited);
        setField('startsLocal', (edited || draft.pendingRequest) && typeof draft.startsLocal === 'string' ? draft.startsLocal : localDateValue());
        setPairingMode(draft.pairingMode === 'MANUAL' ? 'MANUAL' : 'RANDOM');
        if (Array.isArray(draft.manualSlots)) setManualSlots([...new Set(draft.manualSlots.filter((id) => typeof id === 'string'))]);
        if (formats.some((item) => item.id === draft.format)) setSelectedFormat(draft.format);
        if (UUID.test(draft.tournamentId || '')) tournamentId.current = draft.tournamentId;
        if (Array.isArray(draft.participants)) setParticipants(draft.participants.filter((id) => typeof id === 'string'));
        if (Array.isArray(draft.judges)) setJudges(draft.judges.filter((id) => typeof id === 'string'));
        if (draft.teamMode === true) setTeamMode(true);
        if (Number.isInteger(draft.teamCountSetting) && draft.teamCountSetting >= 2 && draft.teamCountSetting <= MAX_PLAYERS) setTeamCountSetting(draft.teamCountSetting);
        if (draft.teamAssignments && typeof draft.teamAssignments === 'object') setTeamAssignments(draft.teamAssignments);
        if (Array.isArray(draft.teamNames)) setTeamNames(draft.teamNames);
        if (draft.teamCaptains && typeof draft.teamCaptains === 'object') setTeamCaptains(draft.teamCaptains);
        if (draft.teamPalette && typeof draft.teamPalette === 'object') setTeamPalette(draft.teamPalette);
        if (draft.teamEmblems && typeof draft.teamEmblems === 'object') setTeamEmblems(draft.teamEmblems);
        if (typeof draft.coverPath === 'string' && draft.coverPath.startsWith(`tournament-covers/${user.userId}/${draft.tournamentId}/`)) cache.current = { ...(cache.current || {}), coverPath: draft.coverPath };
        if (draft.pendingRequest?.tournamentId === draft.tournamentId) setRetryRequest(draft.pendingRequest);
        if (draft.step === 2) setStep(2);
      } catch { /* Si un borrador está incompleto, el formulario sigue disponible. */ }
      if (alive) setDraftReady(true);
      void tournamentFee().then((pricing) => { if (alive) setFee(pricing); }).catch((cause) => { if (alive) { setNotice(statusError(cause)); setError(true); } });
    };
    setDraftReady(false);
    request();
    return () => { alive = false; };
  }, [authStatus, user?.userId, setField]);

  useEffect(() => {
    if (authStatus !== 'signed-in' || step !== 2) return undefined;
    let alive = true;
    setPeopleLoading(true);
    registeredProfiles({ includeTestBots: true }).then((items) => {
      if (!alive) return;
      setProfiles(items.filter((item) => item.accountComplete));
      const bot = items.find((item) => item.id === requestedBot && isTournamentTestBot(item.id));
      if (bot) setPeopleQuery((current) => current || bot.nickname);
      setPeopleLoading(false);
    }).catch((cause) => {
      if (alive) { setNotice(statusError(cause)); setError(true); setPeopleLoading(false); }
    });
    return () => { alive = false; };
  }, [authStatus, user?.userId, step, requestedBot]);

  useEffect(() => {
    if (!user?.userId || !draftReady) return;
    try {
      sessionStorage.setItem(makeDraftKey(user.userId), JSON.stringify({
        name: fields.name, activity: fields.activity, overview: fields.overview, description: fields.description,
        participantLimit: capacity, arbitrationMode: fields.arbitrationMode, prizeExpected: fields.prizeExpected,
        prizeTitle: fields.prizeTitle, prizeHolder: fields.prizeHolder, startsLocal: fields.startsLocal, startsEdited, pairingMode, manualSlots,
        participants, judges, format: selectedFormat, teamMode, teamCountSetting, teamAssignments, teamNames, teamCaptains, teamEmblems, teamPalette, step, tournamentId: tournamentId.current,
        coverPath: cache.current?.coverPath || '', pendingRequest: retryRequest,
      }));
    } catch { /* El borrador es de sesión y nunca guarda teléfonos, correos ni imágenes originales. */ }
  }, [user?.userId, draftReady, fields, capacity, participants, judges, selectedFormat, teamMode, teamCountSetting, teamAssignments, teamNames, teamCaptains, teamEmblems, teamPalette, startsEdited, pairingMode, manualSlots, step, retryRequest]);

  useEffect(() => {
    if (noJudge && judges.length) setJudges([]);
  }, [noJudge, judges.length]);

  useEffect(() => {
    if (!teamMode) return;
    setTeamAssignments((current) => Object.fromEntries(
      Object.entries(current).filter(([id,index]) => participants.includes(id) && index >= 0 && index < teamCount),
    ));
  }, [teamMode, teamCount, participants]);

  useEffect(() => {
    if (formats.find((format) => format.id === selectedFormat)?.minParticipants > competitionCount) setSelectedFormat('ROUND_ROBIN');
    if (competitionCount !== 2 && selectedFormat === 'DUEL') setSelectedFormat(competitionCount >= 3 ? 'ROUND_ROBIN' : 'SINGLE_ELIMINATION');
  }, [competitionCount, selectedFormat]);

  useEffect(() => {
    if (step === 1) stageOne.current?.focus({ preventScroll: true });
    if (step === 2) stageTwo.current?.focus({ preventScroll: true });
  }, [step]);

  const schedulePreview = useMemo(() => {
    try {
      const utc = localToUtc(fields.startsLocal, zone);
      if (Date.parse(utc) <= Date.now()) return 'Elegí una fecha y hora futuras.';
      return scheduleLabel(utc, zone);
    } catch { return 'Elegí una fecha futura y válida.'; }
  }, [fields.startsLocal, zone]);
  const selectedFormatLabel = selectedFormat === 'DUEL' && teamMode ? 'Duelo por equipos' : formats.find((item) => item.id === selectedFormat)?.name;

  const showNotice = (message, isError = false) => { setNotice(message); setError(isError); };

  const persistDraftNow = () => {
    if (!user?.userId) return;
    try { sessionStorage.setItem(makeDraftKey(user.userId), JSON.stringify({ ...fields, startsEdited, pairingMode, manualSlots, participantLimit: capacity, participants, judges, format: selectedFormat, teamMode, teamCountSetting, teamAssignments, teamNames, teamCaptains, teamEmblems, teamPalette, step, tournamentId: tournamentId.current, coverPath: cache.current?.coverPath || '', pendingRequest: retryRequest })); } catch {}
  };

  async function chooseCover(file) {
    if (!file || coverWorking || saving) return;
    const abort = new AbortController();
    coverAbort.current?.abort();
    coverAbort.current = abort;
    setCoverWorking(true);
    try {
      const result = await editCover(file, cover?.framing || {}, abort.signal);
      if (result && !abort.signal.aborted) setCover({ ...result, sourceName: file.name });
    } catch (cause) { showNotice(statusError(cause), true); }
    finally { if (coverAbort.current === abort) { coverAbort.current = null; setCoverWorking(false); } }
  }

  function toggleSelection(role, id) {
    const target = role === 'participant' ? participants : judges;
    const setter = role === 'participant' ? setParticipants : setJudges;
    if (target.includes(id)) {
      setter(target.filter((item) => item !== id));
      if (role === 'participant') moveMember(id, '');
    }
    else {
      const limit = role === 'participant' ? capacity : MAX_JUDGES;
      if (target.length >= limit) return;
      const selectedOwners = profiles.filter((item) => target.includes(item.id)).map(owner);
      const candidate = profiles.find((item) => item.id === id);
      if (selectedOwners.includes(owner(candidate))) {
        showNotice('No podés elegir dos perfiles de la misma cuenta para el mismo rol.', true);
        return;
      }
      if (role === 'participant' && teamMode) {
        const counts = Array(teamCount).fill(0);
        for (const member of target) {
          if (teamAssignments[member] != null) counts[teamAssignments[member]]++;
        }
        moveMember(id, String(counts.indexOf(Math.min(...counts))));
      }
      setter([...target, id]);
    }
    showNotice('');
  }

  function moveMember(id, index) {
    setTeamAssignments((current) => {
      const next = { ...current };
      if (index === '') delete next[id];
      else next[id] = Number(index);
      return next;
    });
    setTeamCaptains((current) => Object.fromEntries(Object.entries(current).filter(
      ([team, captain]) => captain !== id || (index !== '' && Number(team) === Number(index)),
    )));
  }

  function changeTeamCount(value) {
    const next = Number(value);
    setTeamCountSetting(next);
    setTeamCaptains((current) => Object.fromEntries(Object.entries(current).filter(([index]) => Number(index) < next)));
  }

  function validateFirstStep() {
    if (fields.name.trim().length < 3) return showNotice('El nombre del torneo debe tener al menos 3 caracteres.', true), false;
    if (fields.activity.trim().length < 2) return showNotice('Indicá el juego o la actividad.', true), false;
    if (fields.description.trim().length < 10) return showNotice('Escribí reglas de al menos 10 caracteres.', true), false;
    if (!Number.isInteger(capacity) || capacity < 2 || capacity > MAX_PLAYERS) return showNotice('Elegí entre 2 y 64 participantes.', true), false;
    if (coverWorking) return showNotice('Esperá a que termine de prepararse la imagen.', true), false;
    showNotice('');
    return true;
  }

  function prepareEncounter() {
    if (!validateFirstStep()) return;
    if (!startsEdited && !retryRequest) setField('startsLocal', localDateValue());
    setStep(2);
  }

  async function publish(event) {
    event.preventDefault();
    if (saving) return;
    if (step === 1) {
      prepareEncounter();
      return;
    }
    if (!fee || !fee.enabled) return showNotice(fee ? 'La creación de torneos está pausada temporalmente.' : 'No pudimos confirmar la tarifa. Reintentá antes de publicar.', true);
    if (!retryRequest && !validateFirstStep()) { setStep(1); return; }
    if (selectedFormat === 'SWISS' && competitionCount < SWISS_MIN_COMPETITORS) return showNotice('El sistema suizo necesita al menos 4 competidores.', true);
    if (selectedFormat === 'DOUBLE_ELIMINATION' && competitionCount < 3) return showNotice('La doble eliminación necesita al menos 3 competidores.', true);
    if (!retryRequest && participants.length !== capacity) return showNotice(`Elegí exactamente ${capacity} participantes. Seleccionaste ${participants.length}.`, true);
    if (!retryRequest && selectedFormat === 'DUEL' && competitionCount !== 2) return showNotice(teamMode ? 'El enfrentamiento por equipos necesita exactamente dos equipos.' : 'El Duelo 1v1 necesita exactamente 2 participantes.', true);
    if (!retryRequest && teamMode) {
      if (participants.some((id) => teamAssignments[id] == null || teamAssignments[id] >= teamCount)
        || teamRoster.some((team) => !team.members.length || !team.name.trim())) {
        return showNotice('Asigná a todos los invitados y dejá al menos un integrante en cada equipo.', true);
      }
    }
    if (!retryRequest && !noJudge && !judges.length) return showNotice('Elegí al menos un juez o cambiá el torneo a «Sin juez».', true);
    if (!retryRequest && fields.prizeExpected && (!fields.prizeTitle.trim() || !fields.prizeHolder.trim())) return showNotice('Completá el nombre del premio y quién lo entrega.', true);

    let startsAt = retryRequest?.startsAt;
    if (!retryRequest) {
      try { startsAt = localToUtc(fields.startsLocal, zone); if (Date.parse(startsAt) <= Date.now()) throw new Error('Elegí una fecha y hora futuras.'); }
      catch (cause) { return showNotice(cause.message, true); }
    }

    setSaving(true);
    let attemptedPublication = Boolean(retryRequest);
    try {
      let coverPath = retryRequest?.coverPath || cache.current?.coverPath || null;
      if (!retryRequest && cover && !coverPath) {
        showNotice('Subiendo la portada…');
        coverPath = await uploadTournamentCover(tournamentId.current, cover.blob);
        cache.current = { ...(cache.current || {}), coverPath };
      }
      let prizeImagePath = retryRequest?.prizeImagePath || null;
      if (!retryRequest && fields.prizeExpected && prizeFile) {
        showNotice('Preparando la imagen del premio…');
        prizeImagePath = await uploadTournamentCover(tournamentId.current, await prepareCover(prizeFile));
      }
      let request = retryRequest;
      if (!request) {
        let teams = null;
        if (teamMode) {
          teams = [];
          for (const [index, team] of teamRoster.entries()) {
            const memberIds = participants.filter((id) => teamAssignments[id] === index);
            const captainId = memberIds.includes(teamCaptains[index]) ? teamCaptains[index] : undefined;
            const emblem = teamEmblems[index]?.trim();
            let imagePath;
            if (teamFiles[index]) {
              showNotice('Subiendo el logo de ' + team.name + '…');
              imagePath = await uploadTournamentCover(tournamentId.current, await prepareCover(teamFiles[index]));
            }
            teams.push({ name: team.name.trim(), memberIds, captainId, emblem, imagePath, color: teamPalette[index] });
          }
        }
        const manualOrder = manual
          ? previewPlayers.filter(({ vacant }) => !vacant).map(({ id }) => teams ? teams[Number(id.slice(5))].memberIds[0] : id)
          : undefined;
        request = {
          tournamentId: tournamentId.current,
          payerMode: fields.payerMode,
          name: fields.name.trim(), activity: fields.activity.trim(), overview: fields.overview.trim(), description: fields.description.trim(),
          conflicts: '', format: selectedFormat, participantIds: participants, judgeIds: noJudge ? [] : judges, ...(teams ? { teams: JSON.stringify(teams) } : {}),
          participantLimit: capacity, arbitrationMode: fields.arbitrationMode, startsAt, timeZone: zone,
          ...(manualOrder ? { manualOrder } : {}),
          prizeExpected: fields.prizeExpected,
          ...(fields.prizeExpected ? { prizeType: 'OTHER', prizeTitle: fields.prizeTitle.trim(), prizeDescription: '', prizeHolder: fields.prizeHolder.trim(), prizeFunder: '', prizeImagePath } : {}),
          coverPath, treasurerId: null,
        };
        setRetryRequest(request);
        try { sessionStorage.setItem(makeDraftKey(user.userId), JSON.stringify({ ...fields, startsEdited, pairingMode, manualSlots, participantLimit: capacity, participants, judges, format: selectedFormat, teamMode, teamCountSetting, teamAssignments, teamNames, teamCaptains, teamEmblems, teamPalette, step, tournamentId: tournamentId.current, coverPath, pendingRequest: request })); } catch {}
      }
      showNotice(botTest ? 'Creando torneo de prueba…' : fee.freeEntries || organizerExempt ? 'Creando torneo y enviando invitaciones…' : fields.payerMode==='ORGANIZER' ? 'Preparando el pago de creación. Todavía no se realizó ningún cobro.' : 'Creando torneo y preparando las invitaciones…');
      attemptedPublication = true;
      const result = await createClubTournament(request);
      try { sessionStorage.removeItem(makeDraftKey(user.userId)); } catch {}
      if (result.status === 'EXEMPT') navigate(`/torneo?id=${encodeURIComponent(result.id)}`, { replace: true });
      else navigate(`/pago?id=${encodeURIComponent(result.id)}`, { replace: true });
    } catch (cause) {
      let known = Boolean(retryRequest);
      if (attemptedPublication && !known) {
        try {
          const client = await tournamentClient();
          const result = await client.models.TournamentPayment.get({ id: tournamentId.current });
          known = Boolean(result.data?.id);
        } catch { known = true; }
      }
      if (!known) setRetryRequest(null);
      showNotice(`${statusError(cause)}${known ? ' El reintento conservará la misma solicitud para evitar duplicados.' : ''}`, true);
    } finally { setSaving(false); }
  }

  const clearDraft = () => {
    if (!user?.userId || saving) return;
    if (!window.confirm('¿Empezar otro torneo? El borrador actual se eliminará de esta sesión.')) return;
    try { sessionStorage.removeItem(makeDraftKey(user.userId)); } catch {}
    tournamentId.current = crypto.randomUUID();
    cache.current = null;
    setRetryRequest(null); setFields({ name: '', activity: '', overview: '', description: '', count: 2, arbitrationMode: 'JUDGES', payerMode:'PARTICIPANTS', prizeExpected: false, prizeTitle: '', prizeHolder: '', startsLocal: localDateValue() });
    setStartsEdited(false); setPairingMode('RANDOM'); setManualSlots([]); setActiveSlot(null);
    setParticipants([]); setJudges([]); setSelectedFormat('DUEL'); setTeamMode(false); setTeamCaptains({}); setTeamEmblems({}); setTeamPalette({}); setTeamFiles({}); setTeamCountSetting(2); setTeamAssignments({}); setTeamNames([]); setCover(null); setPrizeFile(null); setStep(1); showNotice('Borrador nuevo listo.');
  };

  useEffect(() => {
    if (step !== 2) return undefined;
    const node = bracketPreview.current;
    if (!node) return undefined;
    let live = true;
    let cleanup;
    void import('../../tournament-preview.js').then(({ renderTournamentPreview }) => {
      if (live) cleanup = renderTournamentPreview(node, {
        format: selectedFormat,
        count: competitionCount,
        players: previewPlayers,
        manual,
        interactive: manual && !retryRequest && !saving,
        activeSlot,
        onSelect: (id) => {
          if (!previewPlayers.some((player) => player.id === activeSlot) || activeSlot === id) setActiveSlot(activeSlot === id ? null : id);
          else swapSlots(activeSlot, id);
        },
        onSwap: swapSlots,
      });
    });
    return () => { live = false; cleanup?.(); };
  }, [step, selectedFormat, competitionCount, previewPlayers, manual, retryRequest, saving, activeSlot, swapSlots]);

  if (authStatus === 'checking') return <main className="react-create-shell"><div className="react-create-surface"><p role="status">Comprobando tu cuenta…</p></div></main>;
  if (authStatus !== 'signed-in') return <main className="react-create-shell"><div className="react-create-surface"><p className="react-eyebrow">PROVEIT CLUB</p><h1>Entrá para crear tu torneo</h1><p>Tu sesión se verifica con el servicio del club antes de publicar.</p><Link className="react-primary" to="/ingresar">Ir a ingresar ↗</Link></div></main>;

  return (
    <main className="react-create-shell">
      <form className={"react-create-surface" + (step === 2 ? " react-create-surface-wide" : "")} onSubmit={publish}>
        <header className="react-create-header"><div><p className="react-eyebrow">NUEVA COMPETENCIA</p><h1 ref={stageOne} tabIndex={-1}>Crear torneo</h1></div>{retryRequest && <span className="react-save-state">Solicitud preparada</span>}</header>
        <ol className="react-create-steps" aria-label="Etapas de creación">{['El desafío', 'Preparar el encuentro'].map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined} data-complete={index + 1 < step}><span>0{index + 1}</span>{label}</li>)}</ol>

        {step === 1 ? <section className="react-create-stage" aria-labelledby="react-create-stage-one">
          <h2 id="react-create-stage-one" className="react-create-sr-only">Datos del torneo</h2>
          <div className="react-create-grid">
            <div className="react-create-fields">
              <label><span>Nombre del torneo <b className="react-create-required" aria-hidden="true">*</b></span><input required minLength={3} maxLength={80} value={fields.name} onChange={(event) => setField('name', event.target.value)} placeholder="Copa del viernes" disabled={Boolean(retryRequest)} /></label>
              <label><span>Juego o actividad <b className="react-create-required" aria-hidden="true">*</b></span><input required minLength={2} maxLength={80} value={fields.activity} onChange={(event) => setField('activity', event.target.value)} placeholder="LoL, tenis, fútbol, trivia…" disabled={Boolean(retryRequest)} /></label>
              <label>Descripción <small>opcional</small><textarea maxLength={500} rows={2} value={fields.overview} onChange={(event) => setField('overview', event.target.value)} placeholder="Un encuentro para competir y compartir." disabled={Boolean(retryRequest)} /></label>
              <label><span>Reglas <b className="react-create-required" aria-hidden="true">*</b></span><textarea required minLength={10} maxLength={1000} rows={4} value={fields.description} onChange={(event) => setField('description', event.target.value)} placeholder="Cómo se compite, cómo se gana y qué pasa si hay empate." disabled={Boolean(retryRequest)} /></label>
              <ChoiceCards legend="Modalidad" value={teamMode ? 'teams' : 'individual'} onChange={(value) => setTeamMode(value === 'teams')} disabled={Boolean(retryRequest)} options={[[ 'individual', 'Individual' ], [ 'teams', 'Por equipos' ]]} />
              {teamMode && <p className="react-create-help">Vas a definir los equipos en la siguiente etapa.</p>}
              <ChoiceCards legend="¿El torneo cuenta con jurado?" value={fields.arbitrationMode} onChange={(value) => setField('arbitrationMode', value)} options={[[ 'JUDGES', 'Sí, invito juez' ], [ 'ORGANIZER', 'No, decido yo' ]]} />
              {noJudge && <p className="react-create-hint">Sin juez, el organizador decide el resultado final. Los invitados verán esta condición antes de confirmar.</p>}
              <ChoiceCards legend="¿Se prevé un premio?" value={fields.prizeExpected ? 'yes' : 'no'} onChange={(value) => setField('prizeExpected', value === 'yes')} options={[[ 'yes', 'Sí' ], [ 'no', 'No' ]]} />
            </div>
            <aside className="react-create-poster-area"><label>Imagen promocional <small>opcional</small></label><button type="button" className="react-create-poster" onClick={() => coverInput.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void chooseCover(event.dataTransfer.files[0]); }} disabled={Boolean(retryRequest)} aria-label="Elegir portada del torneo">
                {coverUrl ? <img src={coverUrl} alt="Vista previa de la portada" /> : <span className="react-create-poster-empty"><b>↗</b><span>Hacé clic o arrastrá una imagen.</span></span>}
                <span className="react-create-poster-gradient" /><span className="react-create-poster-caption"><small>{fields.activity || 'TU PRÓXIMO DESAFÍO'}</small><strong>{fields.name || 'El nombre lo ponés vos.'}</strong></span>
              </button><input ref={coverInput} type="file" className="react-create-file-hidden" accept="image/jpeg,image/png,image/webp" onChange={(event) => void chooseCover(event.target.files?.[0])} /><div className="react-create-image-tools"><button type="button" onClick={() => coverInput.current?.click()} disabled={Boolean(retryRequest) || coverWorking}>{coverWorking ? 'Preparando…' : cover ? 'Cambiar imagen' : 'Agregar imagen'}</button>{cover && <button type="button" onClick={() => setCover(null)} disabled={Boolean(retryRequest)}>Quitar</button>}</div><p>Recomendado: <b>1080 × 1920 px · 9:16</b>, como una historia de Instagram. También podés adaptar fotos horizontales o cuadradas.</p><p>JPG, PNG o WebP · hasta 5 MB. Podés mover y ajustar el encuadre.</p>
            </aside>
          </div>
          <footer className="react-create-footer"><Link to="/torneos">Cancelar</Link><button type="button" className="react-primary" onClick={prepareEncounter}>Siguiente etapa <span aria-hidden="true">↗</span></button></footer>
        </section> : <section className="react-create-stage" aria-labelledby="react-create-stage-two">
          <div className="react-create-stage-intro"><p className="react-eyebrow">PREPARAR EL ENCUENTRO</p><h2 ref={stageTwo} id="react-create-stage-two" tabIndex={-1}>Elegí con quién y cómo competir.</h2><p>Las invitaciones se enviarán al publicar.</p></div>
          {retryRequest && <div className="react-create-hint">Esta solicitud ya fue preparada. El reintento conserva su contenido para evitar crear o cobrar un duplicado. <button type="button" onClick={clearDraft}>Crear un torneo nuevo</button></div>}
          <div className="react-create-setup">
            <div className="react-create-main-options">
              <details open className="react-create-disclosure"><summary>01 · Participantes <span>{participants.length} / {capacity}</span></summary><div className="react-create-disclosure-body"><label>Número de participantes<input type="number" min={2} max={MAX_PLAYERS} value={capacity} disabled={Boolean(retryRequest)} onChange={(event) => {
                  const count = Math.min(MAX_PLAYERS, Math.max(2, Number(event.target.value) || 2));
                  setField('count', count);
                }} /></label><label>Buscar cuentas del club<input type="search" value={peopleQuery} onChange={(event) => setPeopleQuery(event.target.value)} placeholder="Buscar por nick…" /></label><p className="react-create-help" role="status">{peopleLoading ? 'Cargando cuentas del club…' : `${profiles.length} cuentas disponibles. Cada invitado debe tener el perfil completo.`}</p>{hasTestBots && <button type="button" className="react-create-text-button" onClick={() => setPeopleQuery(peopleQuery === 'bot' ? '' : 'bot')}>{peopleQuery === 'bot' ? 'Ver todas las cuentas' : 'Buscar bots de prueba'}</button>}<div className="react-create-selected">{selectedPeople.map((person) => <button type="button" key={person.id} onClick={() => toggleSelection('participant', person.id)} disabled={Boolean(retryRequest)} aria-label={'Quitar a ' + person.nickname}><ProfileAvatar profile={person} />{person.nickname}<span aria-hidden="true">×</span></button>)}</div><div className="react-create-person-list">{filteredPeople.map((person) => <label key={person.id} className={participants.includes(person.id) ? 'is-selected' : ''}><input type="checkbox" checked={participants.includes(person.id)} onChange={() => toggleSelection('participant', person.id)} disabled={Boolean(retryRequest) || (!participants.includes(person.id) && participants.length >= capacity) || profiles.some((item) => item.id !== person.id && participants.includes(item.id) && owner(item) === owner(person))} /><ProfileAvatar profile={person} /><span>{person.nickname}</span><small>{participants.includes(person.id) ? '✓ Seleccionado' : isTournamentTestBot(person.id) ? 'Bot de prueba' : 'Elegir'}</small></label>)}{!peopleLoading && !filteredPeople.length && <p>No hay perfiles para esa búsqueda.</p>}</div><button type="button" className="react-create-text-button" onClick={() => { setPeopleLoading(true); registeredProfiles({ includeTestBots: true }).then((items) => setProfiles(items.filter((item) => item.accountComplete))).catch((cause) => showNotice(statusError(cause), true)).finally(() => setPeopleLoading(false)); }}>Actualizar lista ↻</button></div></details>
            </div>
            <aside className="react-create-side-options">
              {!noJudge && <details open className="react-create-disclosure"><summary>03 · Jurado y condiciones <span>{judges.length} elegidos</span></summary><div className="react-create-disclosure-body"><p className="react-create-help">Elegí jueces. Cada persona debe aceptar el cargo y sus condiciones.</p><div className="react-create-person-list react-create-judge-list">{filteredPeople.filter((person) => !isTournamentTestBot(person.id)).map((person) => <label key={person.id} className={judges.includes(person.id) ? 'is-selected' : ''}><input type="checkbox" checked={judges.includes(person.id)} onChange={() => toggleSelection('judge', person.id)} disabled={Boolean(retryRequest) || (!judges.includes(person.id) && judges.length >= MAX_JUDGES) || profiles.some((item) => item.id !== person.id && judges.includes(item.id) && owner(item) === owner(person))} /><ProfileAvatar profile={person} /><span>{person.nickname}</span><small>{judges.includes(person.id) ? '✓ Seleccionado' : 'Elegir'}</small></label>)}</div></div></details>}
              <details open className="react-create-disclosure"><summary>04 · Cómo se cubre el costo</summary><div className="react-create-disclosure-body"><ChoiceCards legend="Elegí quién paga" value={fields.payerMode} onChange={(value)=>setField('payerMode',value)} disabled={Boolean(retryRequest) || botTest} options={[[ 'ORGANIZER', 'El organizador cubre el costo completo' ],[ 'PARTICIPANTS', 'Se reparte entre los participantes' ]]} />{botTest ? <p className="react-create-help">Los torneos con bots son gratuitos. Los bots aceptan las condiciones automáticamente.</p> : fee?.freeEntries ? <p className="react-create-help">Los torneos están en modo gratuito para esta prueba. La elección queda guardada para cuando se activen los precios.</p> : organizerExempt ? <p className="react-create-help">Tu cuenta está exenta del costo de creación. Los participantes tampoco pagan inscripción.</p> : fields.payerMode==='ORGANIZER' ? <p className="react-create-help">El organizador paga {money(tournamentCreationCostCents(capacity))} según el tamaño del torneo. Los participantes no pagan inscripción.</p> : <p className="react-create-help">Cada participante paga {money(participantShareCents(capacity, fee?.standardAmountCents))}. Total: {money(participantShareCents(capacity, fee?.standardAmountCents)*capacity)} para cubrir el costo de creación, con un mínimo de {money(fee?.standardAmountCents ?? 50_000)} por persona.</p>}</div></details>
              <details open className="react-create-disclosure"><summary>05 · Fecha y horario</summary><div className="react-create-disclosure-body"><label><span>Día y hora de inicio <b className="react-create-required" aria-hidden="true">*</b></span><input type="datetime-local" required value={fields.startsLocal} onChange={(event) => { setStartsEdited(true); setField('startsLocal', event.target.value); }} disabled={Boolean(retryRequest)} /></label><p className="react-create-help">Zona detectada automáticamente: {zoneLabel(zone)} · {zone.replaceAll('_', ' ')}</p><p className="react-create-help">{schedulePreview}</p></div></details>
              {fields.prizeExpected && <details open className="react-create-disclosure"><summary>06 · Definir premio</summary><div className="react-create-disclosure-body"><p className="react-create-help">Indicá qué se gana y quién se encarga de entregarlo.</p><label>Nombre del premio<input maxLength={120} value={fields.prizeTitle} onChange={(event) => setField('prizeTitle', event.target.value)} placeholder="Una cena para dos" disabled={Boolean(retryRequest)} /></label><label>Quién lo entrega<input maxLength={120} value={fields.prizeHolder} onChange={(event) => setField('prizeHolder', event.target.value)} placeholder="Persona u organización" disabled={Boolean(retryRequest)} /></label><label>Foto del premio (opcional)<input ref={prizeInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPrizeFile(event.target.files?.[0] || null)} disabled={Boolean(retryRequest)} /></label><p className="react-create-help">La entrega es externa a ProveIt. Cambiar las condiciones exige que todos vuelvan a aceptarlas.</p></div></details>}
              <section className="react-create-review"><p className="react-eyebrow">ANTES DE PUBLICAR</p><h3>{fields.name || 'Tu torneo'}</h3><p>{selectedFormatLabel} · {teamMode ? teamCount + ' equipos · ' + capacity + ' jugadores' : `${capacity} participantes`} · {noJudge ? 'decide el organizador' : `${judges.length} jueces invitados`}</p><p>{schedulePreview}</p><p>{botTest ? 'Torneo de prueba gratuito.' : fee ? fee.freeEntries ? 'Crear y participar es gratis por ahora.' : organizerExempt ? 'Tu cuenta está exenta del costo de creación.' : fields.payerMode==='ORGANIZER' ? `El organizador paga ${money(tournamentCreationCostCents(capacity))}.` : `Cada participante paga ${money(participantShareCents(capacity, fee?.standardAmountCents))}.` : 'Consultando tarifa…'}</p><small>{botTest ? 'Esta prueba no suma PP ni entrega cofres.' : <>{fee?.freeEntries?'Los precios quedan preparados y el modo gratuito sigue activo.':'Los cobros se procesan con Mercado Pago.'} Los descuentos y pases se aplicarán al monto individual cuando estén disponibles.</>}</small></section>
            </aside>
          </div>
          {teamMode && <details open className="react-create-disclosure react-create-team-editor">
            <summary>Equipos</summary>
            <div className="react-create-disclosure-body">
              <label>Cantidad de equipos<select value={teamCount} disabled={Boolean(retryRequest)} onChange={(event) => changeTeamCount(event.target.value)}>
                {Array.from({ length: capacity - 1 }, (_, index) => <option key={index + 2}>{index + 2}</option>)}
              </select></label>
              <p className="react-create-help">Distribuí los {capacity} cupos como quieras. Cada equipo necesita al menos un integrante.</p>
              <div className="react-create-team-cards">{teamRoster.map((team, index) => <fieldset key={index} disabled={Boolean(retryRequest)}>
                <legend>{team.name} · {team.members.length} {team.members.length === 1 ? 'integrante' : 'integrantes'}</legend>
                <label>Nombre del equipo <input aria-label={'Nombre del equipo ' + (index + 1)} maxLength={40} value={teamNames[index] ?? team.name} onChange={(event) => {
                  const name = event.target.value;
                  setTeamNames((current) => Object.assign([...current], { [index]: name }));
                }} /></label>
                <label>Capitán (opcional)<select aria-label={'Capitán del equipo ' + (index + 1)} value={team.members.some(({id}) => id === teamCaptains[index]) ? teamCaptains[index] : ''} onChange={(event) => {
                  const id = event.target.value;
                  setTeamCaptains((current) => ({ ...current, [index]: id }));
                }}>
                  <option value="">Sin capitán</option>
                  {team.members.map((person) => <option key={person.id} value={person.id}>{person.nickname}</option>)}
                </select></label>
                <label>Emblema de texto (opcional)<input maxLength={16} placeholder="Ej. NORTE" value={teamEmblems[index] || ''} onChange={(event) => {
                  const emblem = event.target.value;
                  setTeamEmblems((current) => ({ ...current, [index]: emblem }));
                }} /></label>
                <div className="react-create-team-palette" role="group" aria-label={'Color del equipo ' + (index + 1)}>
                  <span>Color del equipo</span>
                  <div>{['', ...Object.keys(teamColors)].map((color) => {
                    const label = color ? color[0].toUpperCase() + color.slice(1) : 'Violeta de ProveIt';
                    return <button type="button" key={color} title={label} aria-label={label}
                      aria-pressed={(teamPalette[index] || '') === color} style={{ '--swatch': teamColor(color) || '#817bff' }}
                      onClick={() => setTeamPalette((current) => ({ ...current, [index]: color }))} />;
                  })}</div>
                </div>
                <label>Foto o logo (opcional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                  const file = event.target.files[0];
                  setTeamFiles((current) => ({ ...current, [index]: file }));
                }} /></label>
                {teamFiles[index] && <TeamLogoPreview file={teamFiles[index]} />}
                {team.members.length > 0 && <small>{team.members.map((person) => person.nickname).join(' · ')}</small>}
              </fieldset>)}</div>
              <div className="react-create-team-assignments">{selectedPeople.map((person) => <label key={person.id} className="react-create-team-member">
                <ProfileAvatar profile={person} /><span>{person.nickname}</span>
                <select aria-label={'Equipo de ' + person.nickname} value={teamAssignments[person.id] ?? ''} disabled={Boolean(retryRequest)} onChange={(event) => moveMember(person.id, event.target.value)}>
                  <option value="">Sin equipo</option>
                  {teamRoster.map((team, index) => <option key={index} value={index}>{team.name}</option>)}
                </select>
                <button type="button" onClick={() => toggleSelection('participant', person.id)} disabled={Boolean(retryRequest)} aria-label={'Quitar a ' + person.nickname}>×</button>
              </label>)}</div>
            </div>
          </details>}
          <div className="react-create-format-row">
            <CompetitionFormats selected={selectedFormat} count={competitionCount} teamMode={teamMode}
              locked={Boolean(retryRequest)} onSelect={(id) => { setSelectedFormat(id); setActiveSlot(null); }} />
            <CompetitionFormatGuide selected={selectedFormat} count={competitionCount} teamMode={teamMode} />
          </div>
          <section className="react-create-bracket-section" aria-labelledby="react-create-pairing">
            <h3 id="react-create-pairing">{selectedFormat === 'FREE_FOR_ALL' ? 'Vista previa de la prueba' : selectedFormat === 'SWISS' ? 'Rondas del torneo' : 'Cruces del torneo'}</h3>
            {manualSupported && <ChoiceCards legend="¿Cómo se definen los cruces?" value={pairingMode} onChange={(value) => { setPairingMode(value); setActiveSlot(null); }} disabled={Boolean(retryRequest) || saving} options={[
              ['RANDOM', 'Sortear en la etapa final'], ['MANUAL', 'Elegir los cruces ahora'],
            ]} />}
            <div ref={bracketPreview} data-react-bracket-preview className="react-create-bracket" />
          </section>
          <footer className="react-create-footer">{notice && <p className={`react-create-notice${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>{notice}</p>}<button type="button" className="react-create-back" onClick={() => setStep(1)} disabled={saving}>← Etapa anterior</button><button className="react-primary" type="submit" disabled={saving || !fee || fee.enabled === false}>{saving ? 'Publicando…' : retryRequest ? 'Retomar publicación' : botTest ? 'Crear torneo de prueba' : fee?.freeEntries || organizerExempt || fields.payerMode==='PARTICIPANTS' ? 'Crear y enviar invitaciones' : 'Continuar al pago'} <span aria-hidden="true">↗</span></button></footer>
        </section>}
        {step === 1 && notice && <p className={`react-create-notice${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>{notice}</p>}
      </form>
    </main>
  );
}
