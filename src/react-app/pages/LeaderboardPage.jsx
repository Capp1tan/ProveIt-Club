import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { clubLeaderboard, communityAction } from '../../community-api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import LadderMap, { LadderMapPrizes } from './LadderMap.jsx';
import LadderZoom from './LadderZoom.jsx';
import LadderAvatar from './LadderAvatar.jsx';
import { mapLeagues } from './ladder-map-data.js';
import './OlympusBackdrop.css';
import './LeaderboardPage.css';

const leagues = [['ALL', 'Todas'], ...[...mapLeagues].reverse().map(({ name }) => [name, name]), ['Sin liga', 'Sin liga']];
const formatPoints = new Intl.NumberFormat('es-AR');
const profilePath = (id) => `/perfil/${encodeURIComponent(id)}`;

export default function LeaderboardPage() {
  const { status, profile } = useAuth();
  const [league, setLeague] = useState('ALL');
  const [rows, setRows] = useState([]);
  const [top, setTop] = useState(null);
  const [prizes, setPrizes] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [currentCursor, setCurrentCursor] = useState(null);
  const [stack, setStack] = useState([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [mapRows, setMapRows] = useState([]);
  const [mapError, setMapError] = useState(false);
  const mapRequest = useRef(0);
  const mapHeading = useRef(null);
  const latestRequest = useRef(0);
  const zoom = mapLeagues.find(({ name }) => name === league);

  const populateMap = useCallback(async (firstPage, request, entryPage) => {
    const roster = new Map();
    const isCurrent = () => request === mapRequest.current;

    async function collect(filter, page) {
      while (isCurrent()) {
        for (const row of page.rows || []) roster.set(row.profileId, row);
        setMapRows([...roster.values()]);
        if (!page.cursor) return;
        page = await clubLeaderboard(filter, page.cursor);
      }
    }

    try {
      const lists = [collect(league, firstPage)];
      if (entryPage) lists.push(entryPage.then(({ page, cause }) => {
        if (cause) throw cause;
        return collect('Sin liga', page);
      }));
      await Promise.all(lists);
    } catch {
      if (isCurrent()) setMapError(true);
    }
  }, [league]);

  const load = useCallback(async (next = null, previous = [], includeMap = false) => {
    const request = ++latestRequest.current;
    setBusy(true);
    setError('');
    const mapGeneration = includeMap && zoom ? ++mapRequest.current : null;
    if (mapGeneration) setMapError(false);
    const entryPage = mapGeneration && league === 'Principiante'
      ? clubLeaderboard('Sin liga').then((page) => ({ page }), (cause) => ({ cause }))
      : null;
    try {
      const result = await clubLeaderboard(league, next);
      const pageRows = result.rows || [];
      if (league === 'ALL' && next === null) setTop(pageRows.slice(0, 3));
      if (request !== latestRequest.current) return;
      setRows(pageRows);
      setCursor(result.cursor || null);
      setCurrentCursor(next);
      setStack(previous);
      if (mapGeneration === mapRequest.current) void populateMap(result, mapGeneration, entryPage);
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setRows([]);
      setCursor(null);
      setError(cause.message || 'No se pudo cargar la ladder.');
    } finally {
      if (request === latestRequest.current) setBusy(false);
    }
  }, [league, populateMap, zoom]);

  useEffect(() => {
    if (status !== 'signed-in') return;
    void load(null, [], true);
    return () => { latestRequest.current += 1; mapRequest.current += 1; };
  }, [load, status]);

  useEffect(() => {
    if (status !== 'signed-in') return;
    let active = true;
    void communityAction('LEAGUE_PRIZES').then((result) => {
      if (active) setPrizes(result.prizes);
    }).catch(() => {});
    return () => { active = false; };
  }, [status]);
  const focusMap = () => {
    mapHeading.current?.focus();
    mapHeading.current?.scrollIntoView({ block: 'start' });
  };

  const changeLeague = (value, scroll = false) => {
    if (value === league) return;
    latestRequest.current += 1;
    mapRequest.current += 1;
    setRows([]);
    setMapRows([]);
    setMapError(false);
    setSelectedId(null);
    setStack([]);
    setCursor(null);
    setCurrentCursor(null);
    setBusy(true);
    setError('');
    setLeague(value);
    if (scroll) focusMap();
  };

  if (status !== 'signed-in') return <main className="react-content-page react-ladder-page"><p className="react-eyebrow">RANKING DEL CLUB</p><h1>Ladder de ProveIt.</h1><section className="react-ladder-panel"><p>Ingresá para consultar la clasificación de jugadores con perfil público.</p><Link className="react-primary" to="/ingresar">Ingresar ↗</Link></section></main>;

  const mapPlayers = [...mapRows].sort((a, b) => b.pp - a.pp || a.nickname.localeCompare(b.nickname, 'es'));
  const selected = mapPlayers.find((row) => row.profileId === selectedId);
  const currentPlayer = mapPlayers.find((row) => row.profileId === profile?.id);
  const pointGap = currentPlayer && selected && currentPlayer.profileId !== selected.profileId ? selected.pp - currentPlayer.pp : null;
  return <main className={`react-content-page react-ladder-page${zoom ? '' : ' is-overview'}`}>
    {zoom && <header className="react-ladder-heading"><div><p className="react-eyebrow">RANKING DEL CLUB</p><h1>Ladder de ProveIt.</h1></div></header>}

    <section className="react-ladder-explorer" aria-labelledby="ladder-map-title">
      <div className="react-ladder-map-controls">
        <h2 id="ladder-map-title" ref={mapHeading} tabIndex={-1}>{zoom?.name ?? 'Mapa general'}</h2>
        <nav aria-label="Vistas del mapa">
          <button type="button" aria-pressed={!zoom} onClick={() => changeLeague('ALL')}>Mapa general</button>
          {mapLeagues.map(({ name }) => <button type="button" key={name} aria-pressed={zoom?.name === name} onClick={() => changeLeague(name)}>{name}</button>)}
        </nav>
      </div>
      <div className={`react-ladder-map-layout${zoom ? ' is-league-view' : ' is-overview'}`}>
        {zoom
          ? <LadderZoom key={zoom.id} league={zoom} rows={mapPlayers} selectedId={selectedId} onSelectPlayer={setSelectedId} currentId={profile?.id} prize={prizes?.find((item) => item.leagueId === zoom.id)} />
          : <LadderMap onLeagueChange={(name) => changeLeague(name, true)} />}
        <aside className="react-ladder-leaders" aria-labelledby="ladder-top-title">
          <h3 id="ladder-top-title">Top 3 del club</h3>
          {top?.length ? <ol>{top.map((row) => <li key={row.profileId}>
            <span className="react-ladder-leader-rank" aria-label={`Puesto ${row.position}`}>{String(row.position).padStart(2, '0')}</span>
            <LadderAvatar player={row} /><div><Link to={profilePath(row.profileId)}>{row.nickname}</Link><small>{[row.league || 'Sin liga', row.division].filter(Boolean).join(' ')}</small></div>
            <strong>{formatPoints.format(row.pp)} PP</strong>
          </li>)}</ol> : <p>{top ? 'Todavía no hay jugadores en la clasificación.' : busy && league === 'ALL' ? 'Cargando clasificación…' : 'Clasificación general no disponible.'}</p>}
          {zoom && mapPlayers.length > 0 && <div className="react-ladder-map-player">
            <label>Ubicar jugador<select value={selected?.profileId || ''} onChange={(event) => setSelectedId(event.target.value)}>
              <option value="">Elegí un jugador</option>
              {mapPlayers.map((row) => <option key={row.profileId} value={row.profileId}>{row.nickname}</option>)}
            </select></label>
            {selected && <p aria-live="polite">{selected.nickname} · {selected.division || 'Sin liga'} · {formatPoints.format(selected.pp)} PP{pointGap != null && <><br />{pointGap === 0 ? 'Mismos PP que vos' : `${formatPoints.format(Math.abs(pointGap))} PP ${pointGap > 0 ? 'por delante' : 'por detrás'} de vos`}</>}</p>}
          </div>}
          {zoom && (mapError || error) && <p className="react-ladder-message" role="alert">El mapa no pudo cargar a todos los jugadores. <button type="button" onClick={() => void load(null, [], true)}>Reintentar</button></p>}
          <a className="react-ladder-table-link" href="#ladder-clasificacion">Ver clasificación completa ↓</a>
        </aside>
      </div>
      {!zoom && <LadderMapPrizes prizes={prizes} onLeagueChange={(name) => changeLeague(name, true)} />}
    </section>

    <section id="ladder-clasificacion" className="react-ladder-panel" aria-label="Clasificación de jugadores">
      <div className="react-ladder-toolbar"><label>Filtrar por liga<select value={league} onChange={(event) => changeLeague(event.target.value)}>{leagues.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><span>{busy ? 'Actualizando…' : 'Perfiles públicos'}</span></div>
      {error && <p className="react-ladder-message" role="alert">{error} <button type="button" onClick={() => void load(null, [], true)}>Reintentar</button></p>}
      {!error && !rows.length && <p className="react-ladder-message">{busy ? 'Cargando clasificación…' : 'Todavía no hay jugadores en esta categoría.'}</p>}
      {rows.length > 0 && <div className="react-ladder-table-wrap"><table className="react-ladder-table"><thead><tr><th>#</th><th>Jugador</th><th>Liga</th><th>División</th><th>PP</th><th>Próximo rango</th></tr></thead><tbody>{rows.map((row) => <tr key={row.profileId} data-league={row.league || 'unranked'}>
        <td className="react-ladder-position">{String(row.position).padStart(2, '0')}</td>
        <td><Link to={profilePath(row.profileId)}>{row.nickname}</Link></td>
        <td>{row.league || 'Sin liga'}</td><td>{row.division || '—'}</td>
        <td className="react-ladder-points">{formatPoints.format(row.pp)} PP</td>
        <td>{row.nextMinimum ? `${formatPoints.format(row.nextMinimum)} PP` : row.league ? 'Rango máximo' : `${formatPoints.format(mapLeagues[0].prizeMinimum)} PP para empezar`}</td>
      </tr>)}</tbody></table></div>}
      <nav className="react-ladder-pagination" aria-label="Páginas de la ladder"><button type="button" className="react-secondary" disabled={busy || !stack.length} onClick={() => { const previous = [...stack]; const page = previous.pop() ?? null; void load(page, previous); }}>← Anterior</button><span>Página {stack.length + 1}</span><button type="button" className="react-secondary" disabled={busy || !cursor} onClick={() => void load(cursor, [...stack, currentCursor])}>Siguiente →</button></nav>
      <p className="react-ladder-footnote">La tabla sólo muestra perfiles públicos. Los PP no son dinero: se calculan con las reglas de ligas del club. Se muestran hasta 50 jugadores por página.</p>
      <p className="react-ladder-footnote">Los premios físicos por ascenso se reservan para la primera persona que alcance cada liga; la entrega se coordina con administración.</p>
    </section>
  </main>;
}
