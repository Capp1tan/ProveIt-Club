import { ranks } from '../../../shared/league-ranks';

export const mapWidth = 800;
export const mapHeight = 1520;

const terrain = [
  {
    bounds: [1118, 1520], label: [94, 1374], reward: [324, 1183],
    path: [[525, 1459], [476, 1438], [429, 1400], [418, 1369], [447, 1339], [524, 1302], [548, 1276], [527, 1253], [445, 1225], [382, 1180]],
    checkpoints: [2, 4, 6],
  },
  {
    bounds: [755, 1227], label: [94, 1010], reward: [601, 828],
    path: [[382, 1180], [312, 1143], [304, 1114], [337, 1088], [461, 1063], [524, 1038], [516, 1008], [454, 988], [385, 958], [379, 929], [411, 906], [500, 876], [540, 845], [534, 819]],
    checkpoints: [0, 4, 9],
  },
  {
    bounds: [412, 862], label: [94, 684], reward: [346, 477],
    path: [[534, 819], [463, 790], [417, 760], [403, 724], [449, 682], [518, 627], [547, 601], [543, 576], [501, 554], [439, 530], [397, 496], [397, 462]],
    checkpoints: [0, 3, 7],
  },
  {
    bounds: [72, 501], label: [94, 330], reward: [609, 142],
    path: [[397, 462], [437, 432], [515, 398], [550, 363], [531, 332], [477, 308], [440, 279], [449, 237], [479, 190]],
    checkpoints: [0, 3, 6],
  },
];

export const mapLeagues = terrain.map((region, index) => {
  const divisions = ranks.filter((rank) => rank.categoryIndex === index);
  const checkpoints = divisions.map((rank, division) => ({ ...rank, vertex: region.checkpoints[division] }));
  return {
    ...region,
    checkpoints,
    name: divisions[0].name,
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
