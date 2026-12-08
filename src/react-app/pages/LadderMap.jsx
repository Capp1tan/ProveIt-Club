import LadderAvatar from './LadderAvatar.jsx';
import darkArt from './ladder-dark.webp';
import lightArt from './ladder-light.webp';
import { mapHeight, mapLeagues, mapWidth, positionPlayers } from './ladder-map-data.js';

const formatPoints = new Intl.NumberFormat('es-AR');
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

export default function LadderMap({ league, onLeagueChange, rows, selectedId, onSelectPlayer, currentId, prizes }) {
  const left = league ? 128 : 0;
  const width = league ? 678 : mapWidth;
  const [start, end] = league?.bounds ?? [0, mapHeight];
  const height = end - start;
  const position = ([x, y]) => ({ left: `${100 * (x - left) / width}%`, top: `${100 * (y - start) / height}%` });
  const visibleLeagues = league ? [league] : mapLeagues;
  const groups = league ? positionPlayers(league, rows) : [];

  return (
    <div className={`react-ladder-map${league ? ' is-zoomed' : ''}`} style={{ aspectRatio: `${width} / ${height}`, ...artStyles }}>
      <div className="react-ladder-art-window" aria-hidden="true">
        <div className="react-ladder-terrain" style={{
          left: `${-100 * left / width}%`, top: `${-100 * start / height}%`,
          width: `${100 * mapWidth / width}%`, height: `${100 * mapHeight / height}%`,
        }} />
      </div>
      {league ? league.checkpoints.map(({ division, minimum, vertex }) => (
        <span key={division} className="react-ladder-checkpoint" style={position(league.path[vertex])}>
          <span className="react-ladder-checkpoint-copy"><strong>{division}</strong> · {formatPoints.format(minimum)} PP</span>
        </span>
      )) : visibleLeagues.map((item) => (
        <button key={item.name} type="button" className="react-ladder-map-label" style={position(item.label)} onClick={() => onLeagueChange(item.name)}>{item.name}</button>
      ))}
      {league?.start === 0 && <span className="react-ladder-checkpoint" style={position(league.path[0])}>
        <span className="react-ladder-checkpoint-copy">0 PP</span>
      </span>}
      {groups.map(({ pp, point, rows: tied }) => {
        const active = tied.findIndex((row) => row.profileId === selectedId);
        const isCurrent = tied.some((row) => row.profileId === currentId);
        const label = tied.length === 1 ? tied[0].nickname : `${tied.length} jugadores`;
        const lead = tied[active] ?? tied.find((row) => row.profileId === currentId) ?? tied[0];
        const second = tied.find((row) => row.profileId !== lead.profileId);
        return <button key={pp} type="button"
          className={`react-ladder-dot react-ladder-player-pin${active >= 0 ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
          style={position(point)} aria-label={`${label} · ${formatPoints.format(pp)} PP`} aria-pressed={active >= 0}
          onClick={() => onSelectPlayer(tied[(active + 1) % tied.length].profileId)}>
          <LadderAvatar key={lead.profileId} player={lead} />
          {second && <LadderAvatar key={second.profileId} player={second} />}
          {tied.length > 2 && <span className="react-ladder-tie-count" aria-hidden="true">+{tied.length - 2}</span>}
          <span className="react-ladder-pin-caption" aria-hidden="true">{label} · {formatPoints.format(pp)} PP</span>
        </button>;
      })}
      {visibleLeagues.map((item) => <PrizeCard key={item.id} prize={prizes?.find((prize) => prize.leagueId === item.id)} league={item} position={position(item.reward)} />)}
    </div>
  );
}
