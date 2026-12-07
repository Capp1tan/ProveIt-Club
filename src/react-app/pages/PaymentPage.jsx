import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { checkPayment, money } from '../../billing-api.js';
import { deleteTournament } from '../../maintenance-api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import './PaymentPage.css';

const UUID = /^[0-9a-f-]{36}$/i;

export default function PaymentPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const id = params.get('id');
  const { status: authStatus } = useAuth();
  const [row, setRow] = useState(null);
  const [qr, setQr] = useState(null);
  const [now, setNow] = useState(Date.now);
  const inFlight = useRef(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [removing, setRemoving] = useState(false);

  const update = useCallback(async (manual = false, renewQr = false) => {
    if (inFlight.current || authStatus !== 'signed-in' || !manual && document.hidden) return;
    inFlight.current = true;
    setChecking(true);
    try {
      if (!UUID.test(id || '')) throw new Error('El enlace no incluye una solicitud válida.');
      const result = await checkPayment(id, { renewQr });
      if (!result) throw new Error('No encontramos esta solicitud en tu cuenta. Ingresá con la cuenta que inició este pago.');
      let checkoutUrl = null;
      if (result.checkoutUrl) {
        checkoutUrl = new URL(result.checkoutUrl);
        const validMercadoPago=checkoutUrl.protocol==='https:' && ['www.mercadopago.com.ar','sandbox.mercadopago.com.ar'].includes(checkoutUrl.hostname);
        if (!validMercadoPago) throw new Error('Dirección de pago inválida.');
      }
      setRow(result);
      setNow(Date.now());
      setError('');
    } catch (cause) {
      setError(cause?.name === 'UserUnAuthenticatedException' ? 'Ingresá con tu cuenta para consultar este pago.' : cause?.message || 'No pudimos consultar el pago.');
    } finally {
      inFlight.current = false;
      setChecking(false);
      setLoading(false);
    }
  }, [authStatus, id]);

  const qrSource = row?.paymentProvider === 'MERCADOPAGO_QR' ? row?.qrPayload : row?.checkoutUrl;
  const qrDeadline = Date.parse(row?.qrExpiresAt || '');
  useEffect(() => {
    if (!qrSource) return undefined;
    let current = true;
    void QRCode.toDataURL(qrSource, { width: 260, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#101310', light: '#ffffff' } })
      .then((image) => { if (current) setQr({ source: qrSource, image }); })
      .catch(() => { if (current) setError('No pudimos mostrar el código QR. Volvé a consultar el pago.'); });
    return () => { current = false; };
  }, [qrSource]);

  useEffect(() => {
    if (!Number.isFinite(qrDeadline) || row?.status !== 'PENDING') return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [qrDeadline, row?.status]);

  useEffect(() => { if (authStatus === 'signed-in') void update(true); else if (authStatus !== 'checking') setLoading(false); }, [authStatus, update]);
  useEffect(() => {
    if (authStatus !== 'signed-in') return undefined;
    const poll = window.setInterval(() => { if (!document.hidden) void update(); }, 15_000);
    const visible = () => { if (!document.hidden) void update(); };
    document.addEventListener('visibilitychange', visible);
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', visible); };
  }, [authStatus, update]);

  async function removeRequest() {
    if (removing || !window.confirm('¿Eliminar esta solicitud? No vuelvas a pagar un enlace guardado. Si ya pagaste, la eliminación no devuelve el dinero.')) return;
    setRemoving(true);
    try { await deleteTournament(id); navigate('/torneos', { replace: true }); }
    catch (cause) { setError(cause?.message || 'No pudimos eliminar la solicitud.'); setRemoving(false); }
  }

  if (authStatus !== 'signed-in' && !loading) return <main className="react-payment-page"><section className="react-payment-card"><p className="react-eyebrow">PROVEIT CLUB · PAGO</p><h1>Ingresá para consultar este pago</h1><p>{error || 'Solo la cuenta que inició la solicitud puede ver su estado.'}</p><Link className="react-primary" to="/ingresar">Ingresar ↗</Link></section></main>;
  if (loading) return <main className="react-payment-page"><section className="react-payment-card"><p role="status">Consultando el estado de pago…</p></section></main>;

  const entry = row?.kind === 'ENTRY';
  const tournamentId = entry ? row?.tournamentId : row?.id;
  const expired = row?.expiresAt && Date.parse(row.expiresAt) <= now;
  const isQr = row?.paymentProvider === 'MERCADOPAGO_QR';
  const secondsLeft = Number.isFinite(qrDeadline) ? Math.max(0, Math.ceil((qrDeadline - now) / 1000)) : 0;
  const activeQr = isQr && secondsLeft > 0;
  const canRenewQr = isQr && row?.status === 'PENDING' && Boolean(row.qrPayload) && !activeQr && !expired;
  const qrImage = qr?.source === qrSource && (!isQr || activeQr) ? qr?.image : null;
  const countdown = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const approved = ['APPROVED', 'EXEMPT'].includes(row?.status);

  return <main className="react-payment-page">
    <section className="react-payment-card">
      <p className="react-eyebrow">{row?.paymentMode === 'TEST' ? 'MODO DE PRUEBA · SIN COBRO REAL' : entry ? 'INSCRIPCIÓN INDIVIDUAL' : 'CREACIÓN DE TORNEO'}</p>
      <h1>{row?.tournamentName || 'Estado del pago'}</h1>
      {row && <p className="react-payment-amount">{money(row.amountCents)}</p>}
      {error && <p className="react-payment-error" role="alert">{error}</p>}
      {!row ? <><h2>No pudimos consultar el pago</h2><p>Revisá la conexión o intentá nuevamente.</p></>
        : row.deletedAt ? <><h2>Solicitud eliminada</h2><p>No vuelvas a pagar este enlace. La eliminación no realiza reembolsos. Si ya pagaste, contactá al administrador.</p></>
        : approved ? <><h2>{row.status === 'EXEMPT' ? 'Torneo creado sin cargo' : 'Pago confirmado'}</h2><p>{entry ? row.entryConfirmed ? 'Tu inscripción fue confirmada. No vuelvas a pagar este enlace.' : 'Tu pago está guardado. Entrá al torneo para revisar y aceptar las condiciones vigentes. Si fue cancelado, contactá al organizador; no vuelvas a pagar.' : row.status==='EXEMPT' && row.payerMode==='PARTICIPANTS' && row.participantAmountCents>0 ? `El torneo se publicó. Cada participante cubre ${money(row.participantAmountCents)} al aceptar la invitación.` : 'Tu torneo ya está habilitado y las invitaciones fueron enviadas.'}</p><Link className="react-primary" to={`/torneo?id=${encodeURIComponent(tournamentId)}`}>Entrar a la sala de espera ↗</Link></>
        : row?.status === 'REVERSED' ? <><h2>Pago revertido</h2><p>El cobro fue devuelto o recibió un contracargo. Contactá al administrador.</p></>
          : expired && !activeQr ? <><h2>El enlace de pago venció</h2><p>Si pagaste, usá «Consultar pago» para comprobar su acreditación antes de volver a pagar. Si no pagaste, volvé al torneo. Si el enlace no se puede renovar, contactá al administrador antes de volver a pagar.</p><Link to={`/torneo?id=${encodeURIComponent(tournamentId)}`}>Volver al torneo ↗</Link></>
            : <><h2>{canRenewQr ? 'El QR venció' : 'Esperando tu pago'}</h2><p>{entry ? row.paymentProvider==='MERCADOPAGO_QR' ? 'Tu lugar se confirma cuando Mercado Pago acredita el pago. No hace falta enviar comprobantes.' : 'Tu lugar se confirma cuando Mercado Pago apruebe la inscripción. No hace falta enviar comprobantes.' : row.paymentProvider==='MERCADOPAGO_QR' ? 'El torneo se habilita cuando Mercado Pago acredita el pago. No hace falta enviar comprobantes.' : 'El torneo se habilita cuando Mercado Pago confirme el cobro. No hace falta enviar comprobantes.'}</p>
              {entry ? <Link className="react-secondary" to={`/torneo?id=${encodeURIComponent(tournamentId)}`}>Volver al torneo</Link> : <button type="button" className="react-payment-danger" disabled={removing} onClick={() => void removeRequest()}>{removing ? 'Eliminando…' : 'Eliminar solicitud'}</button>}
              {(row?.checkoutUrl || qrImage) && <div className="react-payment-checkout">{row?.checkoutUrl && <a className="react-primary" href={row.checkoutUrl} rel="noopener noreferrer">{row.paymentMode === 'TEST' ? 'Abrir pago de prueba ↗' : 'Pagar con Mercado Pago ↗'}</a>}{qrImage && <img className="react-payment-qr" src={qrImage} width="260" height="260" alt={row.paymentProvider==='MERCADOPAGO_QR'?'QR interoperable de Mercado Pago con el importe exacto':'QR para abrir este pago'} />}<p>{row.paymentProvider==='MERCADOPAGO_QR' ? 'Escaneá este QR con otra billetera virtual o app bancaria argentina. Si estás usando el mismo teléfono, necesitás mostrarlo en otra pantalla para escanearlo.' : 'Desde otro dispositivo, escaneá el QR con la cámara para abrir el mismo checkout.'}</p></div>}
              {activeQr && <p className="react-payment-countdown">El QR vence en <span>{countdown}</span></p>}
              {canRenewQr && <div className="react-payment-checkout">
                <p>Podés generar otro código por el mismo importe.</p>
                <button type="button" className="react-primary" disabled={checking} onClick={() => void update(true, true)}>{checking ? 'Verificando pago...' : 'Generar nuevo QR'}</button>
              </div>}
              {!row?.checkoutUrl && !qrImage && !canRenewQr && <p>Preparando el código QR o el enlace de pago. Consultá nuevamente en unos segundos.</p>}
              {!isQr && row?.expiresAt && <small>Vence: {new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.expiresAt))}</small>}
            </>}
      <div className="react-payment-footer"><button type="button" onClick={() => void update(true)} disabled={checking}>{checking ? 'Consultando…' : 'Consultar pago ↻'}</button><Link to="/torneos">Volver a torneos</Link></div>
    </section>
  </main>;
}
