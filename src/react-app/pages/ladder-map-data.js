import { ranks } from '../../../shared/league-ranks';
import { mapLeagueOptions } from './ladder-league-options.js';

export const mapWidth = 887;
export const mapHeight = 1774;

// Coordinates follow the center of the trail shared by the two illustrations.
const terrain = [
  {
    bounds: [1290, 1774], label: [61, 1468], reward: [727, 1345],
    path: [[518, 1720], [495, 1675], [451, 1618], [485, 1570], [553, 1535], [639, 1500], [695, 1460], [704, 1441], [652, 1411], [555, 1388], [471, 1370]],
    checkpoints: [2, 4, 6],
  },
  {
    bounds: [866, 1440], label: [61, 1087], reward: [711, 916],
    path: [[471, 1370], [524, 1345], [534, 1330], [472, 1310], [340, 1286], [259, 1260], [251, 1249], [325, 1227], [533, 1185], [654, 1155], [680, 1140], [639, 1126], [500, 1105], [432, 1095], [424, 1081], [499, 1053], [663, 1014], [696, 999], [660, 983], [552, 963], [460, 945]],
    checkpoints: [0, 6, 14],
  },
  {
    bounds: [355, 1010], label: [61, 602], reward: [733, 437],
    path: [[460, 945], [351, 906], [352, 884], [291, 855], [214, 828], [210, 815], [266, 783], [280, 766], [390, 730], [510, 729], [538, 712], [548, 690], [646, 665], [700, 639], [671, 613], [587, 583], [506, 564], [503, 551], [572, 522], [577, 514], [500, 492], [403, 477]],
    checkpoints: [0, 8, 16],
  },
  {
    bounds: [95, 525], label: [61, 279], reward: [737, 243],
    path: [[403, 477], [369, 465], [458, 442], [488, 416], [527, 368], [551, 321], [565, 290], [581, 280]],
    checkpoints: [0, 3, 5],
  },
];
export const mapLeagues = terrain.map((region, index) => {
  const divisions = ranks.filter((rank) => rank.categoryIndex === index);
  const checkpoints = divisions.map((rank, division) => ({ ...rank, vertex: region.checkpoints[division] }));
  return {
    ...region,
    checkpoints,
    ...mapLeagueOptions[index],
    start: index === 0 ? 0 : divisions[0].minimum,
    end: ranks.find((rank) => rank.categoryIndex === index + 1)?.minimum,
  };
});

function measure(path) {
  const lengths = [0];
  for (let index = 1; index < path.length; index += 1) {
    const [x, y] = path[index];
    const [previousX, previousY] = path[index - 1];
    lengths.push(lengths[index - 1] + Math.hypot(x - previousX, y - previousY));
  }
  return lengths;
}

export function positionPlayers(league, rows) {
  const lengths = measure(league.path);
  const highest = rows.reduce((maximum, { pp }) => Math.max(maximum, pp), league.checkpoints.at(-1).minimum);
  const stops = [
    ...league.checkpoints,
    { minimum: league.end ?? highest, vertex: league.path.length - 1 },
  ];
  if (league.start === 0) stops.unshift({ minimum: 0, vertex: 0 });

  const groups = new Map();
  for (const row of rows) {
    const { pp } = row;
    if (!Number.isFinite(pp) || pp < league.start || (league.end != null && pp >= league.end)) continue;
    const group = groups.get(pp);
    if (group) group.rows.push(row);
    else {
      const upperIndex = stops.findIndex((stop) => stop.minimum > pp);
      const index = upperIndex < 0 ? stops.length - 2 : upperIndex - 1;
      const low = stops[index];
      const high = stops[index + 1];
      const fraction = high.minimum === low.minimum ? 0 : (pp - low.minimum) / (high.minimum - low.minimum);
      const distance = lengths[low.vertex] + (lengths[high.vertex] - lengths[low.vertex]) * fraction;
      const nextVertex = lengths.findIndex((length, vertex) => vertex > 0 && length >= distance);
      const vertex = nextVertex < 0 ? lengths.length - 1 : nextVertex;
      const segmentRatio = (distance - lengths[vertex - 1]) / (lengths[vertex] - lengths[vertex - 1]);
      const [x, y] = league.path[vertex - 1];
      const [nextX, nextY] = league.path[vertex];
      groups.set(pp, { pp, rows: [row], point: [x + (nextX - x) * segmentRatio, y + (nextY - y) * segmentRatio] });
    }
  }
  return [...groups.values()].sort((a, b) => a.pp - b.pp);
}
