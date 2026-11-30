import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { clubLeaderboard } from '../../community-api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import './LeaderboardPage.css';

const leagues = [
  ['ALL', 'Todas'], ['Élite', 'Élite'], ['Maestro', 'Maestro'],
  ['Ascendente', 'Ascendente'], ['Principiante', 'Principiante'], ['Sin liga', 'Sin liga'],
];

export default function LeaderboardPage() {
  const { status } = useAuth();
  const [league, setLeague] = useState('ALL');
  const [rows, setRows] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [currentCursor, setCurrentCursor] = useState(null);
  const [stack, setStack] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (next = null, previous = []) => {
    setBusy(true); setError('');
    try {
      const result = await clubLeaderboard(league, next);
      setRows(result.rows || []); setCursor(result.cursor || null); setCurrentCursor(next); setStack(previous);
    } catch (cause) { setRows([]); setCursor(null); setError(cause.message || 'No se pudo cargar la ladder.'); }
    finally { setBusy(false); }
  }, [league]);

  useEffect(() => { if (status !== 'signed-in') { setRows([]); setCursor(null); setStack([]); return; } setStack([]); void load(null, []); }, [load, status]);

  if (status !== 'signed-in') return <main className="react-content-page react-ladder-page"><p className="react-eyebrow">RANKING DEL CLUB</p><h1>Ladder de ProveIt.</h1><section className="react-ladder-panel"><p>Ingresá para consultar la clasificación de jugadores con perfil público.</p><Link className="react-primary" to="/ingresar">Ingresar ↗</Link></section></main>;

  return <main className="react-content-page react-ladder-page">
    <header className="react-ladder-heading"><div><p className="react-eyebrow">RANKING DEL CLUB</p><h1>Ladder de ProveIt.</h1><p>Una clasificación por ProveIt Points y liga. Se actualiza con los resultados válidos de los torneos.</p></div></header>
    <section className="react-ladder-panel" aria-label="Clasificación de jugadores">
      <div className="react-ladder-toolbar"><label>Filtrar por liga<select value={league} onChange={(event) => setLeague(event.target.value)}>{leagues.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><span>{busy ? 'Actualizando…' : 'Perfiles públicos'}</span></div>
      {error && <p className="react-ladder-message" role="alert">{error} <button type="button" onClick={() => void load(null, [])}>Reintentar</button></p>}
      {!error && !rows.length && <p className="react-ladder-message">{busy ? 'Cargando clasificación…' : 'Todavía no hay jugadores en esta categoría.'}</p>}
      {rows.length > 0 && <div className="react-ladder-table-wrap"><table className="react-ladder-table"><thead><tr><th>#</th><th>Jugador</th><th>Liga</th><th>División</th><th>PP</th><th>Próximo rango</th></tr></thead><tbody>{rows.map((row) => <tr key={row.profileId} data-league={row.league || 'unranked'}>
        <td className="react-ladder-position">{String(row.position).padStart(2, '0')}</td>
        <td><Link to={`/perfil/${encodeURIComponent(row.profileId)}`}>{row.nickname}</Link></td>
        <td>{row.league || 'Sin liga'}</td><td>{row.division || '—'}</td>
        <td className="react-ladder-points">{row.pp.toLocaleString('es-AR')} PP</td>
        <td>{row.nextMinimum ? `${row.nextMinimum.toLocaleString('es-AR')} PP` : row.league ? 'Rango máximo' : '25 PP para empezar'}</td>
      </tr>)}</tbody></table></div>}
      <nav className="react-ladder-pagination" aria-label="Páginas de la ladder"><button type="button" className="react-secondary" disabled={busy || !stack.length} onClick={() => { const previous = [...stack]; const page = previous.pop() ?? null; void load(page, previous); }}>← Anterior</button><span>Página {stack.length + 1}</span><button type="button" className="react-secondary" disabled={busy || !cursor} onClick={() => void load(cursor, [...stack, currentCursor])}>Siguiente →</button></nav>
      <p className="react-ladder-footnote">La tabla sólo muestra perfiles públicos. Los PP no son dinero: se calculan con las reglas de ligas del club. Se muestran hasta 50 jugadores por página.</p>
      <p className="react-ladder-footnote">Los premios físicos por ascenso se reservan para la primera persona que alcance cada liga; la entrega se coordina con administración.</p>
    </section>
  </main>;
}
