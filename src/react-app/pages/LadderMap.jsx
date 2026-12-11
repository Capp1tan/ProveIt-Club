import olympus from './ladder-olympus.webp';
import { mapLeagues } from './ladder-map-data.js';

const formatPoints = new Intl.NumberFormat('es-AR');

export default function LadderMap({ onLeagueChange }) {
  return (
    <div className="react-ladder-map">
      <img className="react-ladder-terrain" src={olympus} alt="" width={1241} height={1268} decoding="async" />
      <h1>Rumbo al Olimpo</h1>
      {mapLeagues.map(({ id, name, anchor: [x, y] }) => (
        <div key={id} className="react-ladder-map-stop" style={{ '--anchor-x': `${x}%`, '--anchor-y': y / 100 }}>
          <button type="button" className="react-ladder-map-label" onClick={() => onLeagueChange(name)}>{name}</button>
          <span className="react-ladder-map-leader-line" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

export function LadderMapPrizes({ prizes, onLeagueChange }) {
  const published = mapLeagues.flatMap((league) => {
    const prize = prizes?.find(({ leagueId }) => leagueId === league.id);
    return prize ? [{ league, prize }] : [];
  });
  if (!published.length) return null;
  return (
    <section className="react-ladder-overview-prizes" aria-label="Premios por ascenso">
      {published.map(({ league, prize }) => (
        <button key={league.id} type="button" onClick={() => onLeagueChange(league.name)}>
          <img src={prize.imageUrl} alt="" loading="lazy" decoding="async" />
          <span><small>Premio de {league.name} · {formatPoints.format(league.prizeMinimum)} PP</small><strong>{prize.title}</strong></span>
        </button>
      ))}
    </section>
  );
}
