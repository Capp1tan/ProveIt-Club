import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { configureAmplify, getCurrentUser, profileClient } from '../../auth-client.js';
import { communityAction, clubDirectory } from '../../community-api.js';
import { loadBadges } from '../../badges.js';
import { tournamentFee, setTournamentFee, money } from '../../billing-api.js';
import { deleteTournament } from '../../maintenance-api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { mapLeagueOptions } from './ladder-league-options.js';
import './AdminPage.css';

const sections = [
  ['USERS', 'Cuentas'], ['PROFILES', 'Perfiles'], ['PRIVATE_ACCOUNTS', 'Teléfonos registrados'],
  ['TOURNAMENTS', 'Torneos'], ['PAYMENTS', 'Pagos'], ['INVITATIONS', 'Invitaciones'],
  ['GALLERY', 'Fotos del Salón de la fama'], ['LEAGUE_PRIZES', 'Premios de liga'], ['BADGES', 'Emblemas'], ['FRIENDSHIPS', 'Amistades'], ['JUDGES', 'Reputación de jueces'],
  ['REPORTS', 'Reclamos'], ['ROOMS', 'Salas y mensajes'], ['SETTINGS', 'Configuración de tarifas'],
  ['CLAIMS', 'Reservas y accesos'], ['AUDIT', 'Registro de actividad'],
];
const collections = new Set(sections.map(([key]) => key).filter((key) => !['USERS', 'GALLERY', 'LEAGUE_PRIZES', 'BADGES', 'SETTINGS', 'REPORTS'].includes(key)));
const canLoadSection = (key) => key === 'USERS' || collections.has(key);
const titles = { id: 'Identificador', name: 'Nombre', nickname: 'Nick', status: 'Estado', activity: 'Actividad', format: 'Formato', createdAt: 'Creado', updatedAt: 'Actualizado', startsAt: 'Inicio', timeZone: 'Zona horaria', createdBySub: 'Cuenta organizadora', accountSub: 'Cuenta', phoneNumber: 'Teléfono', phoneVerified: 'Teléfono verificado por SMS', code: 'Insignia', reason: 'Motivo', reviewReason: 'Motivo de revisión', prizeTitle: 'Premio', prizeHolder: 'Responsable del premio', prizeFunder: 'Financia el premio', prizeFundingStatus: 'Confirmación del premio', deletedAt: 'Eliminado', visibility: 'Privacidad', judgeEnabled: 'Disponible como juez', currency: 'Moneda', paymentMode: 'Modo de pago', amountCents: 'Importe en centavos', tournamentName: 'Torneo', role: 'Rol', consentAcceptedAt: 'Aceptación', requestedAt: 'Consulta solicitada', actorSub: 'Administrador', action: 'Acción', target: 'Registro consultado' };
const date = (value) => { if (!value) return 'Sin fecha'; const d = new Date(value); return Number.isNaN(d.valueOf()) ? String(value) : d.toLocaleString('es-AR'); };
const unwrap = (result) => { if (result.errors?.length) throw new Error(result.errors.map((e) => e.message).join(' ')); return result.data; };

async function adminRequest(action, args = {}) {
  if (!await configureAmplify()) throw new Error('No pudimos conectar con el club.');
  await getCurrentUser();
  const client = await profileClient();
  const result = unwrap(await client.mutations.clubAdmin({ action, ...args }));
  if (!result) throw new Error('El servidor no confirmó la respuesta.');
  return JSON.parse(result);
}

function RecordJson({ value }) { return <details className="react-admin-json"><summary>Ver registro completo</summary><pre>{JSON.stringify(value, null, 2)}</pre></details>; }

function BillingManager() {
  const [config, setConfig] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [free, setFree] = useState(false);
  const [provider, setProvider] = useState('MERCADOPAGO');
  const [minimum, setMinimum] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    void tournamentFee().then((value) => {
      if (!alive) return;
      setConfig(value);
      setEnabled(value.enabled);
      setFree(value.freeEntries === true);
      setProvider(value.paymentProvider || 'MERCADOPAGO');
      setMinimum(String((value.standardAmountCents ?? 50_000) / 100));
    }).catch((error) => { if (alive) setMessage(error.message); })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, []);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('Guardando...');
    try {
      const saved = await setTournamentFee(Math.round(Number(minimum) * 100), enabled, free, provider);
      setConfig(saved);
      setFree(saved.freeEntries === true);
      setProvider(saved.paymentProvider || provider);
      setMinimum(String(saved.standardAmountCents / 100));
      setMessage(saved.freeEntries
        ? `Configuración guardada. Los torneos nuevos siguen siendo gratuitos. Mínimo guardado: ${money(saved.standardAmountCents)}.`
        : `Configuración guardada. Mínimo por participante: ${money(saved.standardAmountCents)}.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="react-admin-card">
    <h2>Precios de torneos</h2>
    <p>El costo de creación es de $1.000 hasta 10 participantes, $2.000 hasta 20 y $5.000 desde 21. Si el organizador reparte el costo, cada participante paga por lo menos el mínimo que configures abajo.</p>
    <form onSubmit={save} className="react-admin-form">
      <label>Mínimo de inscripción por participante (ARS)
        <input type="number" min="500" max="1000000" step="0.01" required value={minimum} disabled={busy || !config} onChange={(event) => setMinimum(event.target.value)} />
      </label>
      <label>Proveedor de cobro
        <select value={provider} onChange={(event) => setProvider(event.target.value)}>
          <option value="MERCADOPAGO">Mercado Pago Checkout</option>
          <option value="MERCADOPAGO_QR" disabled={!config?.mercadoPagoQrReady}>Mercado Pago · QR interoperable{config?.mercadoPagoQrReady ? '' : ' (pendiente de configurar)'}</option>
        </select>
      </label>
      {provider === 'MERCADOPAGO_QR' && <small>Genera un QR por el importe exacto para escanear desde una billetera o app bancaria compatible.</small>}
      <label className="react-admin-check"><input type="checkbox" checked={free} onChange={(event) => setFree(event.target.checked)} /> Mantener gratuitos los torneos nuevos</label>
      <small>Los cambios se aplican a torneos nuevos. Podés guardar el mínimo aunque el modo gratuito esté activo.</small>
      <label className="react-admin-check"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Permitir crear nuevos torneos</label>
      <button className="react-admin-primary" disabled={busy || !config}>Guardar configuración</button>
    </form>
    <p role="status">{busy && !config ? 'Cargando configuración...' : message || (config ? 'Configuración actual cargada.' : '')}</p>
  </section>;
}

function BadgeManager() {
  const [profiles, setProfiles] = useState([]); const [badges, setBadges] = useState([]); const [search, setSearch] = useState(''); const [selected, setSelected] = useState(''); const [label, setLabel] = useState(''); const [color, setColor] = useState('#c1f36b'); const [effect, setEffect] = useState('NONE'); const [editing, setEditing] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(true);
  const refresh = useCallback(async () => { setBusy(true); try { const [people, badgeData] = await Promise.all([clubDirectory(), communityAction('BADGES')]); setProfiles(people); setBadges(badgeData.badges || []); await loadBadges(); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const clientAction = async (args) => { const client = await profileClient(); unwrap(await client.mutations.manageClubBadge(args)); await refresh(); window.dispatchEvent(new Event('proveit:badges-updated')); setMessage('Emblemas actualizados.'); };
  const filtered = useMemo(() => profiles.filter((p) => p.nickname?.toLocaleLowerCase('es').includes(search.trim().toLocaleLowerCase('es'))), [profiles, search]);
  async function submit(event) { event.preventDefault(); const person = profiles.find((p) => p.id === selected); if (!person) return; setBusy(true); try { await clientAction({ profileId: person.id, code: editing || `CUSTOM_${crypto.randomUUID()}`, enabled: true, label: label.trim(), color, effect }); setEditing(''); setLabel(''); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }
  async function toggle(p, code, enabled) { setBusy(true); try { await clientAction({ profileId: p.id, code, enabled }); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }
  async function phoneOptional(p) { setBusy(true); try { const client = await profileClient(); unwrap(await client.mutations.setClubPhoneOptional({ profileId: p.id, phoneOptional: true })); setMessage(`Excepción de teléfono habilitada para ${p.nickname}.`); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }
  function edit(p, badge) { setSelected(p.id); setLabel(badge.label || (badge.code === 'CREATOR' ? 'Fundador' : 'Emblema')); setColor(badge.color || (badge.code === 'CREATOR' ? '#e9bd64' : '#c1f36b')); setEffect(badge.effect || 'NONE'); setEditing(badge.code); }
  return <section className="react-admin-card"><h2>Emblemas del club</h2><p>El verificado se muestra como tilde. Los emblemas personalizados aparecen junto al nombre en todo el sitio.</p><form className="react-admin-form" onSubmit={submit}><label>Cuenta<select required value={selected} onChange={(e) => { setSelected(e.target.value); setEditing(''); }}><option value="">Elegí una cuenta</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.nickname}</option>)}</select></label><label>Nombre del emblema<input required minLength={2} maxLength={24} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ejemplo: Fundador" /></label><label>Color<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label><label>Efecto<select value={effect} onChange={(e) => setEffect(e.target.value)}><option value="NONE">Sin animación</option><option value="GLOW">Brillo suave</option><option value="SHIMMER">Destello lento</option></select></label><div className="react-admin-actions"><button className="react-admin-primary" disabled={busy}>{editing ? 'Guardar cambios' : 'Otorgar emblema'}</button>{editing && <button type="button" className="react-admin-secondary" onClick={() => { setEditing(''); setLabel(''); }}>Cancelar edición</button>}</div></form><label className="react-admin-search">Buscar cuenta<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nick" /></label><div className="react-admin-badge-list">{filtered.map((p) => { const sub = p.owner?.split('::')[0]; const own = badges.filter((b) => b.accountSub === sub || b.accountUsername === sub); return <article key={p.id}><strong>{p.nickname}</strong><div className="react-admin-actions">{[['VERIFIED', 'verificado'], ['BETA_TESTER', 'Betatester']].map(([code, text]) => { const on = own.some((b) => b.code === code); return <button key={code} className="react-admin-secondary" disabled={busy} onClick={() => void toggle(p, code, !on)}>{on ? 'Quitar ' : 'Dar '}{text}</button>; })}{own.filter((b) => b.code === 'CREATOR' || b.code.startsWith('CUSTOM_')).map((badge) => <span key={badge.code} className="react-admin-actions"><button className="react-admin-secondary" disabled={busy} onClick={() => edit(p, badge)}>Editar {badge.label || (badge.code === 'CREATOR' ? 'Fundador' : 'Emblema')}</button>{(badge.code !== 'CREATOR' || badge.label) && <button className="react-admin-secondary" disabled={busy} onClick={() => void toggle(p, badge.code, false)}>Quitar {badge.label || 'emblema'}</button>}</span>)}<button className="react-admin-secondary" disabled={busy} onClick={() => void phoneOptional(p)}>Permitir sin teléfono</button></div></article>; })}</div>{busy && <p role="status">Actualizando…</p>}<p role="status">{message}</p></section>;
}

function ReportsManager() {
  const [rows, setRows] = useState([]); const [cursor, setCursor] = useState(null); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  async function load(next = null) { setBusy(true); try { const data = await communityAction('REPORTS', { cursor: next }); setRows((current) => next ? [...current, ...(data.reports || [])] : data.reports || []); setCursor(data.cursor || null); setMessage(data.reports?.length ? 'Los reclamos pendientes no afectan la reputación hasta que los revises.' : 'No hay reclamos.'); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }
  useEffect(() => { void load(); }, []);
  async function review(report, status, reason) { if (reason.trim().length < 5) { setMessage('Añadí el motivo de tu decisión.'); return; } setBusy(true); try { await communityAction('REVIEW', { reportId: report.sk, status, reason }); setRows((current) => current.map((r) => r.sk === report.sk ? { ...r, status, reviewReason: reason } : r)); setMessage('Revisión registrada.'); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }
  return <section className="react-admin-card"><h2>Reclamos de jueces</h2>{rows.map((report) => <ReportRow key={report.sk} report={report} busy={busy} review={review} />)}{cursor && <button className="react-admin-secondary" disabled={busy} onClick={() => void load(cursor)}>Ver más reclamos</button>}<p role="status">{busy ? 'Consultando…' : message}</p></section>;
}
function ReportRow({ report, busy, review }) { const [reason, setReason] = useState(''); return <article className="react-admin-report"><h3>{report.judgeName}</h3><Link to={`/torneo?id=${encodeURIComponent(report.tournamentId)}`}>{report.tournamentName}</Link><p>{report.reason}</p><p>Estado: {report.status}</p>{report.status === 'PENDING' ? <><label>Motivo de revisión<input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label><div className="react-admin-actions"><button className="react-admin-primary" disabled={busy} onClick={() => void review(report, 'CONFIRMED', reason)}>Confirmar reclamo verídico</button><button className="react-admin-secondary" disabled={busy} onClick={() => void review(report, 'DISMISSED', reason)}>Desestimar reclamo</button></div></> : <p>Revisión: {report.reviewReason || 'Sin motivo registrado'}</p>}</article>; }

async function prepareClubPhoto(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) throw new Error('Elegí una foto JPG, PNG o WebP de hasta 15 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 60000000) throw new Error('La foto tiene demasiados píxeles. Elegí una imagen más pequeña.');
    const scale = Math.min(1, 1920 / bitmap.width, 1600 / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No pudimos preparar la foto.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.88, 0.78, 0.68]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
      if (blob?.type === 'image/webp' && blob.size <= 2 * 1024 * 1024) return blob;
    }
    throw new Error('La foto sigue pesando más de 2 MB después de optimizarla. Probá con otra.');
  } finally { bitmap.close(); }
}

function WinnerPhotoManager() {
  const [photos, setPhotos] = useState([]); const [file, setFile] = useState(null); const [preview, setPreview] = useState('');
  const [title, setTitle] = useState(''); const [detail, setDetail] = useState(''); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const refresh = useCallback(async () => { setBusy(true); try { const result = await adminRequest('GALLERY_LIST'); setPhotos(result.photos || []); } catch (error) { setMessage(error.message); } finally { setBusy(false); } }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (!file) { setPreview(''); return undefined; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  async function submit(event) {
    event.preventDefault(); if (!file) { setMessage('Elegí una foto primero.'); return; }
    setBusy(true); setMessage('Optimizando la foto…');
    try {
      const optimized = await prepareClubPhoto(file);
      const grant = await adminRequest('GALLERY_UPLOAD', { contentType: optimized.type, size: optimized.size });
      const uploaded = await fetch(grant.url, { method: 'PUT', headers: { 'Content-Type': optimized.type }, body: optimized, signal: AbortSignal.timeout(60000) });
      if (!uploaded.ok) throw new Error('No pudimos subir la foto. Probá nuevamente.');
      const result = await adminRequest('GALLERY_SAVE', { path: grant.path, title: title.trim(), detail: detail.trim() });
      setPhotos((current) => [result.photo, ...current]); window.dispatchEvent(new Event('proveit:gallery-updated')); setFile(null); setTitle(''); setDetail(''); setMessage('Foto agregada al Salón de la fama.');
    } catch (error) { setMessage(error.message || 'No pudimos guardar la foto.'); }
    finally { setBusy(false); }
  }
  async function remove(photo) {
    if (!window.confirm(`¿Retirar “${photo.title}” del Salón de la fama?`)) return;
    setBusy(true); try { await adminRequest('GALLERY_DELETE', { targetId: photo.id }); setPhotos((current) => current.filter((item) => item.id !== photo.id)); window.dispatchEvent(new Event('proveit:gallery-updated')); setMessage('Foto retirada de la galería.'); } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  return <section className="react-admin-card react-admin-gallery-manager"><h2>Fotos del Salón de la fama</h2><p>Las fotos que cargues aparecen en la galería de inicio. Se optimizan sin deformarse y se recortan al marco; al abrirlas se muestran completas.</p>
    <form className="react-admin-form" onSubmit={(event) => void submit(event)}>
      <label>Foto JPG, PNG o WebP<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
      {preview ? <div className="react-admin-gallery-preview"><img src={preview} alt="Vista previa recortada como se verá en la galería" /></div> : <div className="react-admin-gallery-preview react-admin-gallery-preview-empty">La vista previa aparecerá aquí</div>}
      <label>Nombre del ganador<input required minLength={2} maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ejemplo: Capitán" /></label>
      <label>Torneo ganado<input maxLength={160} value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="Ejemplo: Copa de primavera · 2026" /></label>
      <button className="react-admin-primary" disabled={busy || !file}>{busy ? 'Guardando…' : 'Agregar foto'}</button>
      <p role="status">{message || 'La foto se optimiza y se muestra dentro del marco sin estirarse.'}</p>
    </form>
    <div className="react-admin-gallery-list"><h3>Fotos publicadas ({photos.length})</h3>{busy && !photos.length ? <p>Cargando fotos…</p> : null}{photos.map((photo) => <article key={photo.id}><img src={photo.url} alt="" /><div><strong>{photo.title}</strong><small>{photo.detail || 'Sin detalle'}</small></div><button type="button" className="react-admin-danger" disabled={busy} onClick={() => void remove(photo)}>Retirar</button></article>)}</div>
  </section>;
}

function LeaguePrizeForm({ league, prize, busy, onSave, onRemove }) {
  const [title, setTitle] = useState(prize?.title || '');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const src = URL.createObjectURL(file);
    setPreview(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <form className="react-admin-form" onSubmit={(event) => {
    event.preventDefault();
    void onSave(title.trim(), file);
  }}>
    <label>Título del premio<input required minLength={2} maxLength={80} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} /></label>
    <label>{prize ? 'Reemplazar foto' : 'Foto del premio'}<input required={!prize} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
    {(preview || prize?.imageUrl) && <div className="react-admin-gallery-preview react-admin-league-prize-preview">
      <img src={preview || prize.imageUrl} alt={`Vista previa del premio de ${league.name}`} />
    </div>}
    <div className="react-admin-actions">
      <button className="react-admin-primary" disabled={busy || title.trim().length < 2 || (!prize && !file)}>Guardar premio</button>
      {prize && <button type="button" className="react-admin-danger" disabled={busy} onClick={onRemove}>Retirar premio</button>}
    </div>
  </form>;
}

function LeaguePrizeManager() {
  const [leagueId, setLeagueId] = useState(mapLeagueOptions[0].id);
  const [prizes, setPrizes] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const league = mapLeagueOptions.find((entry) => entry.id === leagueId);
  const prize = prizes?.find((entry) => entry.leagueId === leagueId);
  const refresh = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const result = await adminRequest('LEAGUE_PRIZE_LIST');
      setPrizes(result.prizes);
    } catch (error) {
      setMessage(error.message || 'No pudimos cargar los premios.');
    } finally { setBusy(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function update(title, file, remove = false) {
    setBusy(true);
    setMessage(remove ? 'Retirando premio…' : 'Guardando premio…');
    try {
      const args = { targetId: leagueId, ...(prize ? { revision: prize.revision } : {}) };
      if (!remove) args.title = title;
      if (file) {
        const photo = await prepareClubPhoto(file);
        const grant = await adminRequest('LEAGUE_PRIZE_UPLOAD', { targetId: leagueId, contentType: photo.type, size: photo.size });
        const uploaded = await fetch(grant.url, {
          method: 'PUT', headers: { 'Content-Type': photo.type, 'If-None-Match': '*' }, body: photo, signal: AbortSignal.timeout(60000),
        });
        if (!uploaded.ok) throw new Error('No pudimos subir la foto. Reintentá.');
        args.path = grant.path;
      }
      const result = await adminRequest(remove ? 'LEAGUE_PRIZE_REMOVE' : 'LEAGUE_PRIZE_SAVE', args);
      setPrizes((current) => [...current.filter((entry) => entry.leagueId !== leagueId), ...(result.prize ? [result.prize] : [])]);
      setMessage(remove ? 'Premio retirado de la Ladder.' : 'Premio publicado en la Ladder.');
    } catch (error) {
      setMessage(error.message || 'No pudimos actualizar el premio.');
    } finally { setBusy(false); }
  }

  return <section className="react-admin-card react-admin-gallery-manager">
    <h2>Premios de liga</h2>
    <p>El título y la foto aparecen al final del tramo de la liga y en su vista ampliada.</p>
    <div className="react-admin-form">
      <label>Liga<select disabled={busy} value={leagueId} onChange={(event) => { setLeagueId(event.target.value); setMessage(''); }}>
        {mapLeagueOptions.map(({ id, name }) => <option key={id} value={id}>{name}{prizes?.some((entry) => entry.leagueId === id) ? ' · Publicado' : ''}</option>)}
      </select></label>
    </div>
    {prizes && <LeaguePrizeForm key={`${leagueId}:${prize?.revision || ''}`} league={league} prize={prize} busy={busy}
      onSave={(title, file) => update(title, file)}
      onRemove={() => { if (window.confirm(`¿Retirar “${prize.title}” del mapa?`)) void update('', null, true); }} />}
    <p role="status">{message || (busy ? 'Cargando premios…' : '')}</p>
    <button className="react-admin-secondary" type="button" disabled={busy} onClick={() => void refresh()}>Actualizar lista</button>
  </section>;
}
function AdminPage() {
  const location = useLocation(); const active = location.pathname === '/admin'; const { status: authStatus } = useAuth();
  const [allowed, setAllowed] = useState(false); const [accessError, setAccessError] = useState(''); const [section, setSection] = useState('USERS'); const [query, setQuery] = useState(''); const [appliedQuery, setAppliedQuery] = useState(''); const [rows, setRows] = useState([]); const [cursor, setCursor] = useState(null); const [currentCursor, setCurrentCursor] = useState(null); const [pages, setPages] = useState([]); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState(''); const [detail, setDetail] = useState(null); const [roomReason, setRoomReason] = useState(''); const [messages, setMessages] = useState([]); const [messageCursor, setMessageCursor] = useState(null); const [exemptionReason, setExemptionReason] = useState(''); const [avatar, setAvatar] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    if (!active) return;
    if (authStatus === 'checking' || authStatus === 'refreshing') return;
    if (authStatus !== 'signed-in') { setAllowed(false); setAccessError('Ingresá con la cuenta administradora para abrir este panel.'); return; }
    const current = ++generation.current; let alive = true;
    setAllowed(false); setAccessError('Comprobando acceso administrativo…');
    void adminRequest('ACCESS').then(() => { if (alive && current === generation.current) { setAllowed(true); setAccessError(''); setNotice('Acceso administrativo validado por el servidor.'); } }).catch((e) => { if (alive && current === generation.current) { setAllowed(false); setAccessError(e.message || 'Acceso exclusivo del administrador general.'); } });
    return () => { alive = false; };
  }, [active, authStatus]);

  const load = useCallback(async (nextCursor = null, stack = [], chosen = section, search = appliedQuery) => {
    if (!allowed || !canLoadSection(chosen)) return;
    setBusy(true); setDetail(null); setNotice('Consultando datos…');
    try { const result = await adminRequest(chosen === 'USERS' ? 'USERS' : 'RECORDS', { ...(chosen === 'USERS' ? {} : { collection: chosen }), search, cursor: nextCursor }); const count = result.rows?.length || 0; setRows(result.rows || []); setCursor(result.cursor || null); setCurrentCursor(nextCursor); setPages(stack); setNotice(`Consulta administrativa registrada. ${count} registros en esta página${result.cursor ? ' · hay más' : ''}.`); return count; }
    catch (e) { setRows([]); setCursor(null); setNotice(e.message); return 0; }
    finally { setBusy(false); }
  }, [allowed, appliedQuery, section]);
  useEffect(() => { setRows([]); setCursor(null); setPages([]); setDetail(null); setMessages([]); setMessageCursor(null); if (allowed && canLoadSection(section)) void load(null, [], section, appliedQuery); }, [allowed, section, appliedQuery]);

  async function search(event) { event?.preventDefault(); const next = query.trim(); setAppliedQuery(next); setPages([]); setCursor(null); }
  async function showAccount(row) { setBusy(true); setAvatar(''); setNotice('Cargando ficha de la cuenta…'); try { const result = await adminRequest('USER', { targetId: row.id }); setDetail({ type: 'USER', value: result }); setNotice('Ficha administrativa consultada. El acceso quedó registrado.'); } catch (e) { setNotice(e.message); } finally { setBusy(false); } }
  async function showRecord(row) { setBusy(true); setNotice('Cargando registro…'); try { const result = section === 'PAYMENTS' ? await adminRequest('RECORD', { collection: section, targetId: row.id }) : { row }; setDetail({ type: 'RECORD', value: result.row || row }); setNotice('Consulta administrativa registrada.'); } catch (e) { setDetail({ type: 'RECORD', value: row }); setNotice(e.message); } finally { setBusy(false); } }
  async function readAvatar(profileId) { setBusy(true); try { const result = await adminRequest('AVATAR', { targetId: profileId }); setAvatar(result.url); } catch (e) { setNotice(e.message); } finally { setBusy(false); } }
  async function saveExemption(event, data, enabled) { event.preventDefault(); setBusy(true); try { const result = await adminRequest('SET_CREATION_EXEMPTION', { targetId: data.identity.sub, enabled, revision: data.creationExemption?.revision || null, reason: exemptionReason.trim() }); const updated = { ...data, creationExemption: result }; setDetail({ type: 'USER', value: updated }); setExemptionReason(''); setNotice(enabled ? 'Exención permanente otorgada.' : 'Exención retirada.'); } catch (e) { setNotice(e.message); } finally { setBusy(false); } }
  async function deleteEvent(row) { setBusy(true); try { if (await deleteTournament(row.id, { name: row.name })) { setDetail(null); let count = await load(currentCursor, pages, section, appliedQuery); if (!count && pages.length) { const previous = pages.at(-1) ?? null; count = await load(previous, pages.slice(0, -1), section, appliedQuery); } setNotice('Torneo retirado del catálogo y el historial; los registros de pagos se conservan.'); } } catch (e) { setNotice(e.message); } finally { setBusy(false); } }
  async function featureEvent(row) { setBusy(true); try { const result = await adminRequest('FEATURE_TOURNAMENT', { targetId: row.id, enabled: row.featured !== true }); const update = (item) => item.id === row.id ? { ...item, featured: result.featured, featuredAt: result.featuredAt } : item; setRows((current) => current.map(update)); setDetail((current) => current?.type === 'RECORD' && current.value.id === row.id ? { ...current, value: update(current.value) } : current); setNotice(result.featured ? 'Torneo promocionado. Aparecerá primero en la tira de novedades.' : 'Promoción retirada del torneo.'); } catch (e) { setNotice(e.message); } finally { setBusy(false); } }
  async function loadMessages(reset) { if (!detail?.value?.roomKey || roomReason.trim().length < 10) { setNotice('Registrá el motivo de consulta entre 10 y 500 caracteres.'); return; } setBusy(true); try { const result = await adminRequest('MESSAGES', { roomKey: detail.value.roomKey, reason: roomReason.trim(), cursor: reset ? null : messageCursor }); setMessages((current) => reset ? result.rows || [] : [...current, ...(result.rows || [])]); setMessageCursor(result.cursor || null); setNotice(result.rows?.length ? 'Mensajes más recientes primero. Consulta registrada.' : 'La sala no tiene mensajes disponibles.'); } catch (e) { setNotice(e.message); } finally { setBusy(false); } }

  if (!active) return null;
  return <main className="react-content-page react-admin-page"><p className="react-eyebrow">CENTRO DE ADMINISTRACIÓN</p><h1>Administración del club.</h1>
    {authStatus !== 'signed-in' ? <section className="react-admin-card"><p>{authStatus === 'checking' ? 'Comprobando sesión…' : 'Ingresá con la cuenta administradora para abrir este panel.'}</p><Link className="react-admin-primary" to="/ingresar">Ingresar ↗</Link></section> : !allowed ? <section className="react-admin-card"><p role="status">{accessError}</p><button className="react-admin-secondary" onClick={() => setSection((value) => value)}>Volver a comprobar acceso</button></section> : <>
      <p className="react-admin-notice" role="status">{busy ? 'Procesando…' : notice}</p><p className="react-admin-access-note">Acceso exclusivo del administrador general. Cada lectura y cambio administrativo queda registrado. Los datos privados sólo se consultan aquí.</p>
      <nav className="react-admin-sections" aria-label="Secciones de administración"><span className="react-admin-sections-title">SECCIONES</span>{sections.map(([key, name]) => <button key={key} type="button" aria-pressed={section === key} onClick={() => { setSection(key); setQuery(''); setAppliedQuery(''); setDetail(null); setNotice(''); }}>{name}</button>)}</nav>
      {section === 'GALLERY' ? <WinnerPhotoManager /> : section === 'LEAGUE_PRIZES' ? <LeaguePrizeManager /> : section === 'BADGES' ? <BadgeManager /> : section === 'SETTINGS' ? <BillingManager /> : section === 'REPORTS' ? <ReportsManager /> : <section className="react-admin-card"><h2>{sections.find(([key]) => key === section)?.[1]}</h2><form className="react-admin-search" onSubmit={search}><input type="search" maxLength={100} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nick, correo, nombre o identificador" aria-label="Buscar datos de administración" /><button className="react-admin-primary">Buscar</button><button type="button" className="react-admin-secondary" onClick={() => void load(null, [], section, appliedQuery)}>Actualizar</button></form>
        {section === 'TOURNAMENTS' && <p>Podés retirar torneos activos o finalizados; también se quitarán de la actividad del inicio. Escribí ELIMINAR para confirmar. La promoción es manual: sugerimos destacar un torneo activo a la vez.</p>}
        <div className="react-admin-table-wrap"><table className="react-admin-table"><thead><tr>{(section === 'TOURNAMENTS' ? ['Torneo', 'Actividad', 'Estado'] : section === 'USERS' ? ['Cuenta', 'Correo', 'Estado'] : section === 'ROOMS' ? ['Sala', 'Identificador', 'Tipo'] : ['Registro', 'Descripción', 'Estado o fecha']).map((x) => <th key={x}>{x}</th>)}<th>Acción</th></tr></thead><tbody>{rows.map((row, index) => { const userRow = section === 'USERS'; const room = section === 'ROOMS'; const tournamentStatus = row.status === 'COMPLETED' ? 'Finalizado' : row.status || 'En preparación'; const values = section === 'TOURNAMENTS' ? [row.name || row.id, row.activity || 'Sin actividad', `${tournamentStatus}${row.featured ? ' · Destacado' : ''}`] : userRow ? [row.nickname || 'Cuenta sin perfil', row.email || 'Sin correo', `${row.enabled ? 'Habilitada' : 'Deshabilitada'} · ${row.status}`] : room ? [row.name || 'Sala', row.roomKey, row.roomKey?.startsWith('DM#') ? 'Privada' : 'Torneo'] : [row.id || row.sk || row.pk || 'Registro', row.name || row.tournamentName || row.nickname || row.peerName || row.reason || row.action || row.code || row.target || row.pk || 'Datos del club', row.status || date(row.createdAt || row.updatedAt || row.requestedAt)]; return <tr key={row.id || row.roomKey || row.sk || row.pk || index}>{values.map((value, i) => <td key={i}>{String(value || '')}</td>)}<td className="react-admin-actions"><button className="react-admin-secondary" onClick={() => userRow ? void showAccount(row) : room ? (setDetail({ type: 'ROOM', value: row }), setMessages([]), setMessageCursor(null)) : void showRecord(row)}>{userRow ? 'Ver cuenta' : room ? 'Consultar sala' : 'Ver detalle'}</button>{section === 'TOURNAMENTS' && <><button className="react-admin-secondary" disabled={busy} onClick={() => void featureEvent(row)}>{row.featured ? 'Quitar destacado' : 'Promocionar'}</button><button className="react-admin-danger" disabled={busy} onClick={() => void deleteEvent(row)}>Eliminar torneo</button></>}</td></tr>; })}</tbody></table></div>
        {!rows.length && <p>{busy ? 'Cargando registros…' : 'No hay coincidencias en esta página.'}</p>}
        <div className="react-admin-paging"><button className="react-admin-secondary" disabled={busy || !pages.length} onClick={() => { const stack = [...pages]; const prev = stack.pop() ?? null; void load(prev, stack); }}>← Página anterior</button><span>Página {pages.length + 1}</span><button className="react-admin-secondary" disabled={busy || !cursor} onClick={() => { const stack = [...pages, currentCursor]; void load(cursor, stack); }}>Página siguiente →</button></div>
        {detail?.type === 'USER' && <AccountDetails data={detail.value} busy={busy} reason={exemptionReason} setReason={setExemptionReason} onExemption={saveExemption} onAvatar={readAvatar} avatar={avatar} />}
        {detail?.type === 'RECORD' && <RecordDetails data={detail.value} section={section} busy={busy} onFeature={() => void featureEvent(detail.value)} onDelete={() => void deleteEvent(detail.value)} />}
        {detail?.type === 'ROOM' && <section className="react-admin-detail"><h3>{detail.value.name || 'Consulta de mensajes'}</h3><p>La consulta queda registrada. Los mensajes no se modifican.</p><label>Motivo de la consulta<textarea required minLength={10} maxLength={500} rows={2} value={roomReason} onChange={(e) => setRoomReason(e.target.value)} /></label><button className="react-admin-primary" disabled={busy} onClick={() => void loadMessages(true)}>Consultar mensajes</button><div>{messages.map((m) => <article className="react-admin-message" key={m.id}><strong>{m.senderName || m.senderProfileId}</strong><time>{date(m.createdAt)}</time><p>{m.body}</p></article>)}</div>{messageCursor && <button className="react-admin-secondary" disabled={busy} onClick={() => void loadMessages(false)}>Cargar mensajes anteriores</button>}</section>}
      </section>}
    </>}
  </main>;
}

function AccountDetails({ data, busy, reason, setReason, onExemption, onAvatar, avatar }) {
  const { identity: u, profile: p, account, creationExemption: grant } = data; const fields = [['Correo electrónico', u.email], ['Correo verificado', u.email_verified === 'true' ? 'Sí' : 'No'], ['Teléfono de la cuenta', account?.phoneNumber || u.phone_number], ['Teléfono verificado por SMS', account?.phoneVerified ? 'Sí' : u.phone_number_verified], ['Estado', u.status], ['Acceso habilitado', u.enabled ? 'Sí' : 'No'], ['ID de cuenta', u.sub], ['Creada', date(u.createdAt)], ['Privacidad', p?.visibility === 'PUBLIC' ? 'Público' : 'Privado'], ['Disponible como juez', p?.judgeEnabled ? 'Sí' : 'No'], ['Biografía', p?.bio]];
  return <section className="react-admin-detail"><h3>{p?.nickname || 'Cuenta sin perfil'}</h3><dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === undefined || value === null || value === '' ? 'Sin dato' : String(value)}</dd></div>)}</dl>{p && <><Link className="react-admin-secondary" to={`/perfil/${encodeURIComponent(p.id)}`}>Abrir perfil del club ↗</Link>{p.avatarPath && (avatar ? <img className="react-admin-avatar" src={avatar} alt={`Foto de ${p.nickname}`} /> : <button className="react-admin-secondary" disabled={busy} onClick={() => void onAvatar(p.id)}>Ver foto de la cuenta</button>)}</>}
    <section className="react-admin-exemption"><h4>Creación gratuita de torneos</h4>{grant?.source === 'CREATOR' ? <p>Permiso permanente del Creador. No se puede quitar desde el panel.</p> : <><p>La exención afecta nuevas creaciones; no modifica pagos pendientes ni torneos existentes.</p><form onSubmit={(event) => void onExemption(event, data, !grant?.enabled)}><label>Motivo del cambio<textarea required minLength={10} maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></label><button className="react-admin-primary" disabled={busy}>{grant?.enabled ? 'Revocar permiso gratuito' : 'Permitir crear torneos gratis'}</button></form><p>{grant?.enabled ? 'Exención activa.' : 'Esta cuenta paga la tarifa general.'}</p></>}</section><RecordJson value={data} />
  </section>;
}
function RecordDetails({ data, section, busy, onFeature, onDelete }) { const target = data.tournamentId || (section === 'TOURNAMENTS' ? data.id : null); return <section className="react-admin-detail"><h3>Detalle del registro</h3><dl>{Object.entries(data).filter(([, value]) => value === null || typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{titles[key] || key}</dt><dd>{typeof value === 'boolean' ? value ? 'Sí' : 'No' : key === 'amountCents' && Number.isInteger(value) ? money(value) : key.endsWith('At') ? date(value) : String(value ?? 'Sin dato')}</dd></div>)}</dl>{target && <Link className="react-admin-secondary" to={`/torneo?id=${encodeURIComponent(target)}`}>Abrir torneo ↗</Link>}{section === 'TOURNAMENTS' && <><button className="react-admin-secondary" disabled={busy} onClick={onFeature}>{data.featured ? 'Quitar destacado' : 'Promocionar torneo'}</button><button className="react-admin-danger" disabled={busy} onClick={onDelete}>Eliminar torneo</button></>}<RecordJson value={data} /></section>; }

export default AdminPage;
