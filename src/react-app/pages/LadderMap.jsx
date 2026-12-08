import mapArt from './ladder-terrain.webp';

const MAP_WIDTH = 887;
const MAP_HEIGHT = 1774;

// Trail and checkpoint coordinates use the original artwork's pixel grid.

export const mapLeagues = [
  { name: 'Principiante', start: 1337, end: 1774, label: [64, 1470], path: [[502, 1680], [449, 1610], [511, 1550], [639, 1500], [695, 1460], [704, 1441], [652, 1411], [555, 1388], [471, 1370]], checkpoints: [0, 2, 4], minimums: [25, 50, 100, 200] },
  { name: 'Ascendente', start: 913, end: 1390, label: [64, 1088], path: [[471, 1370], [524, 1345], [534, 1330], [472, 1310], [340, 1286], [259, 1260], [251, 1249], [325, 1227], [533, 1185], [654, 1155], [680, 1140], [639, 1126], [500, 1105], [432, 1095], [424, 1081], [499, 1053], [663, 1014], [696, 999], [660, 983], [552, 963], [460, 945]], checkpoints: [0, 6, 14], minimums: [200, 350, 600, 1000] },
  { name: 'Maestro', start: 429, end: 974, label: [64, 601], path: [[460, 945], [351, 906], [352, 884], [291, 855], [214, 828], [210, 815], [266, 783], [280, 766], [390, 730], [510, 729], [538, 712], [548, 690], [646, 665], [700, 639], [671, 613], [587, 583], [506, 564], [503, 551], [572, 522], [577, 514], [500, 492], [403, 477]], checkpoints: [0, 8, 16], minimums: [1000, 2000, 3500, 6000] },
  { name: 'Élite', start: 128, end: 494, label: [64, 292], reward: [626, 247], path: [[403, 477], [369, 465], [458, 442], [488, 416], [527, 368], [561, 291]], checkpoints: [0, 2, 5], minimums: [6000, 10000, 15000] },
];

const divisions = ['III', 'II', 'I'];

function playerPoint(league, row) {
  const division = row.divisionIndex;
  const first = league.path[league.checkpoints[division]];
  if (!first) return null;
  const nextMinimum = league.minimums[division + 1];
  if (!nextMinimum) return first;

  const path = league.path.slice(league.checkpoints[division], (league.checkpoints[division + 1] ?? (league.path.length - 1)) + 1);
  const distances = path.slice(1).map(([x, y], index) => Math.hypot(x - path[index][0], y - path[index][1]));
  const minimum = league.minimums[division];
  const fraction = Math.max(0, Math.min(1, (row.pp - minimum) / (nextMinimum - minimum)));
  let remaining = distances.reduce((sum, distance) => sum + distance, 0) * fraction;
  for (let index = 0; index < distances.length; index += 1) {
    const distance = distances[index];
    if (remaining <= distance) {
      const [x, y] = path[index];
      const [nextX, nextY] = path[index + 1];
      return [x + (nextX - x) * remaining / distance, y + (nextY - y) * remaining / distance];
    }
    remaining -= distance;
  }
  return path.at(-1);
}

export default function LadderMap({ league, onLeagueChange, rows, selectedId }) {

  const left = league ? 100 : 0;
  const width = league ? 705 : MAP_WIDTH;
  const start = league?.start ?? 0;
  const height = (league?.end ?? MAP_HEIGHT) - start;
  const position = ([x, y]) => ({ left: `${100 * (x - left) / width}%`, top: `${100 * (y - start) / height}%` });
  const visibleLeagues = league ? [league] : mapLeagues;

  return (
    <div className={`react-ladder-map${league ? ' is-zoomed' : ''}`} style={{ aspectRatio: `${width} / ${height}` }}>
      <img className="react-ladder-terrain" src={mapArt} alt="" width={MAP_WIDTH} height={MAP_HEIGHT} style={{ left: `-${100 * left / width}%`, top: `-${100 * start / height}%`, width: `${100 * MAP_WIDTH / width}%` }} />
      {league ? league.checkpoints.map((index, division) => (
        <span key={division} className="react-ladder-checkpoint" style={position(league.path[index])} aria-label={`División ${divisions[division]}`}>{divisions[division]}</span>
      )) : visibleLeagues.map((item) => (
        <button key={item.name} type="button" className="react-ladder-map-label" style={position(item.label)} onClick={() => onLeagueChange(item.name)}>{item.name}</button>
      ))}
      {league && rows.map((row) => {
        const point = playerPoint(league, row);
        return point && <span key={row.profileId} className={row.profileId === selectedId ? 'react-ladder-dot is-selected' : 'react-ladder-dot'} style={position(point)} aria-hidden="true" />;
      })}
      {visibleLeagues.map((item) => (
        <details className="react-ladder-reward" key={item.name} style={position(item.reward ?? item.path.at(-1))}>
          <summary aria-label={`Premio de ${item.name}`}>Premio</summary>
          <p>Para la primera persona que alcance esta liga. Administración coordina la entrega.</p>
        </details>
      ))}

    </div>
  );
}
