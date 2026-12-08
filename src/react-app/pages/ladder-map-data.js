import { ranks } from '../../../shared/league-ranks';
import { mapLeagueOptions } from './ladder-league-options.js';

export const mapWidth = 887;
export const mapHeight = 1774;

const overviewPositions = [
  { label: [61, 1468], reward: [727, 1345] },
  { label: [61, 1087], reward: [711, 916] },
  { label: [61, 602], reward: [733, 437] },
  { label: [61, 279], reward: [737, 243] },
];

export const mapLeagues = mapLeagueOptions.map((league, index) => {
  const checkpoints = ranks.filter((rank) => rank.categoryIndex === index);
  return {
    ...overviewPositions[index],
    ...league,
    checkpoints,
    start: index === 0 ? 0 : checkpoints[0].minimum,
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
