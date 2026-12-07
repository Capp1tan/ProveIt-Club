import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { homeActivity, latestChampion } from '../../../shared/home-activity.ts';
import { listClubTournaments } from '../../tournaments-api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { avatarUrl } from '../../auth-client.js';
import { viewClubProfile } from '../../community-api.js';
import { loadWinnerGallery } from '../../community-gallery.js';
import { leagueEmblem } from '../../league-emblems.js';
import WinnerGallery from '../components/WinnerGallery.jsx';
import './HomePage.css';

const slides = [
  {
    poster: '/carousel/llave-demostracion.webp',
    alt: 'Llave de ejemplo: Alma y Nico pasan a la final y Alma gana el torneo.',
  },
  { src: '/carousel/padel-1600.webp', alt: 'Amigos jugando pádel en una cancha techada.' },
  { src: '/carousel/shooter-1600.webp', alt: 'Una persona jugando un shooter desde su casa.' },
  { src: '/carousel/cartas-1600.webp', alt: 'Amigos jugando a las cartas junto a un mate.' },
];
const PHOTO_DURATION = 2_700;
const CLIP_FALLBACK = 16_000;
const leagues = [
  { name: 'Principiante', detail: 'Desde 25 PP · 3 divisiones', emblem: leagueEmblem(0) },
  { name: 'Ascendente', detail: 'Desde 200 PP · 3 divisiones', emblem: leagueEmblem(1) },
  { name: 'Maestro', detail: 'Desde 1.000 PP · 3 divisiones', emblem: leagueEmblem(2) },
  { name: 'Élite', detail: 'Desde 6.000 PP · acceso muy difícil', emblem: leagueEmblem(3) },
];

function BracketSlide({ clip, active, preload, play, replay, onFinish }) {
  const video = useRef(null);
  const [source, setSource] = useState();

  useEffect(() => {
    if (!preload || source) return;
    let alive = true;
    void import('../media/llave-demostracion.mp4?inline').then(({ default: url }) => {
      if (alive) setSource(url);
    }).catch(() => {});
    return () => { alive = false; };
  }, [preload, source]);

  useEffect(() => { video.current.currentTime = 0; }, [replay]);

  useEffect(() => {
    const player = video.current;
    if (!active) {
      player.pause();
      if (player.currentTime) player.currentTime = 0;
    } else if (play && source) {
      player.playbackRate = 1.2;
      void player.play().catch(() => {});
    } else {
      player.pause();
    }
  }, [active, play, source, replay]);

  return <video ref={video} className={active ? 'is-active' : ''} src={source} poster={clip.poster} muted playsInline preload="none" onEnded={onFinish} onError={play ? onFinish : undefined} />;
}

function Trophy() {
  return <span className="react-trophy" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 3h8v7a4 4 0 0 1-8 0ZM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4M12 14v6m-5 1h10" /></svg></span>;
}

function activityRoute(href) {
  if (!href) return '/torneos';
  const url = new URL(href, window.location.origin);
  if (url.pathname.endsWith('/torneo.html')) return `/torneo${url.search}`;
  if (url.pathname.endsWith('/torneos.html')) return `/torneos${url.search}`;
  return '/torneos';
}

export default function HomePage() {
  const { status } = useAuth();
  const [slide, setSlide] = useState(0);
  const [rows, setRows] = useState([]);
  const [activityState, setActivityState] = useState('loading');
  const [championAvatar, setChampionAvatar] = useState('');
  const [galleryPhotos, setGalleryPhotos] = useState([]);
  const [activeGalleryPhoto, setActiveGalleryPhoto] = useState(null);
  const [paused, setPaused] = useState(false);
  const [replay, setReplay] = useState(0);
  const [revealed, setRevealed] = useState(() => !document.documentElement.hasAttribute('data-app-loading'));
  const [visible, setVisible] = useState(() => !document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const clipActive = slide === 0;
  const canRotate = revealed && visible && !paused && (!reducedMotion || (clipActive && replay > 0));
  const finishClip = useCallback(() => {
    setSlide((current) => current === 0 ? 1 : current);
    setReplay(0);
  }, []);

  const moveSlide = useCallback((direction) => {
    setReplay(0);
    setSlide((current) => (current + direction + slides.length) % slides.length);
  }, []);

  const replayClip = () => {
    setReplay((value) => value + 1);
    setSlide(0);
    setPaused(false);
  };

  const activities = useMemo(() => homeActivity(rows), [rows]);
  const champion = useMemo(() => latestChampion(rows), [rows]);
  const syncGalleryPhoto = useCallback((photo) => setActiveGalleryPhoto(photo), []);
  const featuredPhoto = galleryPhotos.length
    ? galleryPhotos.find((photo) => photo.id === activeGalleryPhoto?.id) || galleryPhotos[2 % galleryPhotos.length]
    : null;

  useEffect(() => {
    let alive = true;
    setChampionAvatar('');
    if (!champion?.winnerProfileId) return () => { alive = false; };
    void viewClubProfile(champion.winnerProfileId)
      .then((result) => result?.avatarPath
        ? avatarUrl(result.avatarPath, { profileId: result.id })
        : '')
      .then((url) => { if (alive) setChampionAvatar(url || ''); })
      .catch(() => { if (alive) setChampionAvatar(''); });
    return () => { alive = false; };
  }, [champion?.winnerProfileId]);

  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let timer;
    const load = async () => {
      if (!alive || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const photos = await loadWinnerGallery();
        if (alive) setGalleryPhotos(photos);
      } catch {
        // Keep the last successful gallery visible when a temporary request fails.
      } finally {
        inFlight = false;
        if (alive) timer = window.setTimeout(load, 60_000);
      }
    };
    const refreshNow = () => {
      window.clearTimeout(timer);
      void load();
    };
    const onVisibility = () => { if (!document.hidden) refreshNow(); };
    window.addEventListener('focus', refreshNow);
    window.addEventListener('proveit:gallery-updated', refreshNow);
    document.addEventListener('visibilitychange', onVisibility);
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshNow);
      window.removeEventListener('proveit:gallery-updated', refreshNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => setReducedMotion(media.matches);
    const onVisibility = () => setVisible(!document.hidden);
    media.addEventListener('change', onMotion);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { media.removeEventListener('change', onMotion); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  useEffect(() => {
    if (revealed) return undefined;
    const root = document.documentElement;
    const ready = () => {
      if (!root.hasAttribute('data-app-loading')) setRevealed(true);
    };
    const observer = new MutationObserver(ready);
    observer.observe(root, { attributes: true, attributeFilter: ['data-app-loading'] });
    ready();
    return () => observer.disconnect();
  }, [revealed]);

  useEffect(() => {
    if (!canRotate) return undefined;
    const advance = clipActive ? finishClip : () => moveSlide(1);
    const timer = window.setTimeout(advance, clipActive ? CLIP_FALLBACK : PHOTO_DURATION);
    return () => window.clearTimeout(timer);
  }, [slide, clipActive, canRotate, replay, finishClip, moveSlide]);

  useEffect(() => {
    if (status !== 'signed-in') {
      setRows([]);
      setActivityState(status === 'signed-out' ? 'guest' : status === 'unavailable' ? 'error' : 'loading');
      return undefined;
    }
    let alive = true;
    let timer;
    let busy = false;
    let hasData = false;
    const load = async () => {
      if (!alive || busy || document.hidden) return;
      busy = true;
      try {
        const tournaments = await listClubTournaments();
        if (alive) { setRows(tournaments); setActivityState('ready'); hasData = true; }
      } catch {
        if (alive && !hasData) setActivityState('error');
      } finally {
        busy = false;
        if (alive) timer = window.setTimeout(load, 60_000);
      }
    };
    const onVisibility = () => { if (!document.hidden) { clearTimeout(timer); void load(); } };
    document.addEventListener('visibilitychange', onVisibility);
    void load();
    return () => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [status]);

  return (
    <main className="react-home">
      <section className="react-hero" aria-label="Desafíos entre amigos">
        <div className="react-hero-images" aria-hidden="true">
          {slides.map((item, index) => item.poster
            ? <BracketSlide key={item.poster} clip={item} active={clipActive} preload={!reducedMotion || replay > 0} play={clipActive && canRotate} replay={replay} onFinish={finishClip} />
            : <img key={item.src} className={index === slide ? 'is-active' : ''} src={item.src} alt="" loading="lazy" />)}
        </div>
        <div className="react-hero-copy">
          <p className="react-eyebrow">PROVEIT CLUB · DESAFÍOS ENTRE AMIGOS</p>
          <h1>Decirlo es fácil,<br /><span>demostralo.</span></h1>
          <p>Poné las reglas, invitá a tus rivales y armá el desafío.</p>
          <div className="react-hero-actions">
            <Link className="react-primary" to="/crear-torneo">Crear torneo <span aria-hidden="true">↗</span></Link>
            <button className="react-secondary" type="button" onClick={replayClip}>Ver el video</button>
            {(!reducedMotion || (clipActive && replay > 0)) && (
              <button className="react-hero-pause" type="button" onClick={() => setPaused((value) => !value)}>
                {paused ? 'Reanudar carrusel' : 'Pausar carrusel'}
              </button>
            )}
          </div>
          <div className="react-hero-carousel-controls" role="group" aria-label="Diapositivas del carrusel">
            <button type="button" aria-label="Anterior" onClick={() => moveSlide(-1)}>‹</button>
            <button type="button" aria-label="Siguiente" onClick={() => moveSlide(1)}>›</button>
          </div>
        </div>
        <span className="react-sr-only" aria-live={canRotate ? 'off' : 'polite'}>{slides[slide].alt}</span>
      </section>

      <section className="react-community" aria-label="Actividad y campeones del club">
        {activities.length > 0 && <div className="react-activity" aria-label="Novedades de torneos"><div className="react-activity-track" style={{ '--activity-time': `${Math.max(24, activities.length * 6)}s` }}>
          {[false, true].map((copy) => <ul key={String(copy)} aria-hidden={copy || undefined} inert={copy || undefined}>{activities.map((item) => <li key={item.id} data-tone={item.tone}>{item.tone === 'gold' ? <Trophy /> : item.tone === 'featured' ? <span className="react-featured-star" aria-hidden="true">★</span> : <i aria-hidden="true" />}<Link to={activityRoute(item.href)} tabIndex={copy ? -1 : undefined}>{item.text}</Link></li>)}</ul>)}
        </div></div>}
        <h2 className="react-hall-heading"><Trophy /> Salón de la fama</h2>
        {champion ? <article className="react-champion-card has-feature">
          <div className="react-champion-copy">
            {featuredPhoto ? <>
              <div className="react-champion-label">Ganador en la cascada</div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div className="react-gallery-featured-person" key={featuredPhoto.id || featuredPhoto.title} initial={{ opacity: 0, y: 9 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -7 }} transition={{ duration: 0.24, ease: 'easeOut' }}>
                  <strong>{featuredPhoto.title}</strong>
                  <p>{featuredPhoto.detail ? <>Ganó <b>{featuredPhoto.detail}</b></> : 'Ganador de un torneo de ProveIt Club'}</p>
                </motion.div>
              </AnimatePresence>
            </> : <>
              <div className="react-champion-label">Último campeón</div>
              <Link className="react-champion-name" to={`/perfil/${encodeURIComponent(champion.winnerProfileId)}`}><span className={championAvatar ? 'has-photo' : ''}>{championAvatar ? <img src={championAvatar} alt="" /> : Array.from(champion.winnerName)[0]}</span><strong>{champion.winnerName}</strong></Link>
              <p>Ganó <b>{champion.name}</b>{champion.decidedAt && <> · {new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(champion.decidedAt))}</>}</p>
            </>}
          </div>
          <aside className="react-champion-feature" aria-label={`Galería de momentos y reconocimientos del club. Último campeón: ${champion.winnerName}, torneo ${champion.name}`}>
            <WinnerGallery photos={galleryPhotos} onActivePhotoChange={syncGalleryPhoto} />
          </aside>
        </article>
          : <article className="react-champion-card is-empty"><Trophy /><h3>{activityState === 'guest' ? 'Tu próxima victoria puede quedar acá' : activityState === 'error' ? 'No pudimos cargar al último campeón' : 'El salón está vacío'}</h3><p>{activityState === 'guest' ? 'Ingresá para conocer a los campeones del club.' : activityState === 'error' ? 'Intentá nuevamente en unos momentos.' : 'El primero que gane un torneo queda acá. ¿Vas a ser vos?'}</p>{activityState === 'guest' ? <Link className="react-secondary" to="/ingresar">Ingresar ↗</Link> : <Link className="react-secondary" to="/crear-torneo">Crear torneo ↗</Link>}</article>}
      </section>

      <section className="react-reasons" aria-labelledby="reasons-title">
        <div className="react-reasons-heading"><p className="react-eyebrow">QUE TU PRÓXIMA VICTORIA CUENTE</p><h2 id="reasons-title">Competí por algo.<br /><span>Ganate tu lugar.</span></h2><p>Un premio que te motive. Rivales que te exijan. Un recorrido que se vea en tu perfil.</p></div>
        <div className="react-reasons-grid"><article><span>01 / EL DESAFÍO</span><h3>Algo está en juego.</h3><p>Una cena, un regalo, dinero o lo que acuerden. Cada torneo muestra su premio confirmado y quién lo entrega.</p><Link to="/crear-torneo">Armá tu desafío ↗</Link></article><article><span>02 / TU RECORRIDO</span><h3>No alcanza con decirlo.</h3><p>Empezás sin liga. Completá competencias válidas, sumá PP y desbloqueá logros. Llegar arriba exige constancia.</p><Link to="/perfil">Ver mi progreso ↗</Link></article><article><span>03 / EL CLUB</span><h3>Que se reconozca.</h3><p>Tus participaciones, victorias y logros quedan en tu perfil. Las recompensas especiales se anunciarán cuando estén confirmadas.</p></article></div>
        <div className="react-leagues"><div><p className="react-eyebrow">DE PRINCIPIANTE A ÉLITE</p><h3>Subir cuesta.<br />Llegar se nota.</h3><p>Cuatro ligas con tres divisiones cada una. Alcanzar Élite exige una trayectoria larga.</p></div><div className="react-league-teasers">{leagues.map((league) => <figure key={league.name} data-league={league.name}><img src={league.emblem} alt="" aria-hidden="true" loading="lazy" /><figcaption>{league.name}<small>{league.detail}</small></figcaption></figure>)}</div></div>
      </section>

      <section className="react-sponsors" aria-labelledby="sponsors-heading"><p className="react-eyebrow" id="sponsors-heading">MARCAS QUE ACOMPAÑAN AL CLUB</p><div><figure><img src="/sponsors/black-line.png" alt="Black Line" loading="lazy" width="350" height="220" /></figure><figure><img src="/sponsors/mila-express.png" alt="Mila Express" loading="lazy" width="350" height="220" /></figure><figure><img src="/sponsors/lee-campo-panaderia.png" alt="Lee Campo Panadería" loading="lazy" width="220" height="220" /></figure></div></section>
    </main>
  );
}
