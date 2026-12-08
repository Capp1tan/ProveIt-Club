import darkArt from './ladder-dark.webp';
import lightArt from './ladder-light.webp';
import { mapHeight, mapLeagues, mapWidth } from './ladder-map-data.js';

const artStyles = { '--ladder-dark-art': `url("${darkArt}")`, '--ladder-light-art': `url("${lightArt}")` };

function PrizeCard({ prize, league, position }) {
  if (!prize) return <span className="react-ladder-prize-note" style={position}>Premio por anunciar</span>;
  return <aside className="react-ladder-prize-card" style={{ top: position.top, '--prize-x': position.left }} aria-label={`Premio de ${league.name}`}>
    <div className="react-ladder-prize-photo"><img src={prize.imageUrl} alt="" loading="lazy" decoding="async" /></div>
    <div className="react-ladder-prize-copy">
      <span>Premio · {league.name}</span>
      <strong>{prize.title}</strong>
    </div>
  </aside>;
}

export default function LadderMap({ onLeagueChange, prizes }) {
  const position = ([x, y]) => ({ left: `${100 * x / mapWidth}%`, top: `${100 * y / mapHeight}%` });
  return (
    <div className="react-ladder-map" style={{ aspectRatio: `${mapWidth} / ${mapHeight}`, ...artStyles }}>
      <div className="react-ladder-art-window" aria-hidden="true">
        <div className="react-ladder-terrain" />
      </div>
      {mapLeagues.map((league) => (
        <button key={league.id} type="button" className="react-ladder-map-label" style={position(league.label)} onClick={() => onLeagueChange(league.name)}>{league.name}</button>
      ))}
      {mapLeagues.map((league) => (
        <PrizeCard key={league.id} prize={prizes?.find((prize) => prize.leagueId === league.id)} league={league} position={position(league.reward)} />
      ))}
    </div>
  );
}
