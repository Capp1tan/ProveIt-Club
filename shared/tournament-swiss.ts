import type {Player} from './tournament-bracket';

export const SWISS_MIN_COMPETITORS = 4;
export const swissRoundCount = (players: number) => Math.ceil(Math.log2(players));

type RoundSlot = Player | {playerId: string} | null;
type SwissMatch = {id: string; left: RoundSlot; right: RoundSlot};
type SwissDraw = {
  order: Player[];
  rounds: {name: string; group: string; matches: SwissMatch[]}[];
  results?: Record<string, {winnerId: string}>;
};

const slotId = (slot: RoundSlot) => slot && ('playerId' in slot ? slot.playerId : slot.id);

export function swissStandings(draw: SwissDraw) {
  const records = draw.order.map((player, seed) => ({
    player, seed, points: 0, tiebreak: 0, bye: false, opponents: [] as string[],
  }));
  const byId = new Map(records.map((row) => [row.player.id, row]));
  for (const round of draw.rounds) {
    for (const match of round.matches) {
      const left = slotId(match.left), right = slotId(match.right);
      const winner = left && right ? draw.results?.[match.id]?.winnerId : left || right;
      if (!winner) continue;
      const row = byId.get(winner);
      if (row) row.points++;
      if (left && right) {
        byId.get(left)?.opponents.push(right);
        byId.get(right)?.opponents.push(left);
      } else if (row) row.bye = true;
    }
  }
  for (const row of records) {
    row.tiebreak = row.opponents.reduce((sum, id) => sum + (byId.get(id)?.points ?? 0), 0);
  }
  return records.sort((a, b) => b.points - a.points || b.tiebreak - a.tiebreak || a.seed - b.seed);
}

export function swissRound(draw: SwissDraw, roundNumber: number) {
  const available = swissStandings(draw);
  let bye: typeof available[number] | null = null;
  if (available.length % 2) {
    const next = [...available].reverse().find((row) => !row.bye) ?? available.at(-1)!;
    bye = available.splice(available.indexOf(next), 1)[0];
  }
  type Row = typeof available[number];
  type Pair = [Row, Row];
  // Probá rivales cercanos en la tabla y retrocedé si una elección deja a otros sin rival nuevo.
  let attempts = 0;
  function pair(rows: Row[]): Pair[] | null {
    if (!rows.length) return [];
    if (++attempts > 10000) return null;
    const [first, ...rest] = rows;
    for (const [index, rival] of rest.entries()) {
      if (first.opponents.includes(rival.player.id)) continue;
      const remaining = pair(rest.filter((_, i) => i !== index));
      if (remaining) return [[first, rival], ...remaining];
    }
    return null;
  }
  const pairs = pair(available) ?? (() => {
    const remaining = [...available], result: Pair[] = [];
    while (remaining.length) {
      const first = remaining.shift()!;
      const candidate = remaining.findIndex((rival) => !first.opponents.includes(rival.player.id));
      result.push([first, remaining.splice(Math.max(0, candidate), 1)[0]]);
    }
    return result;
  })();
  const slots: [Player, Player | null][] = pairs.map(([left, right]) => [left.player, right.player]);
  if (bye) slots.push([bye.player, null]);
  return {
    name: 'Ronda ' + roundNumber,
    group: 'Sistema suizo',
    matches: slots.map(([left, right], index) => ({
      id: 'r' + roundNumber + '-' + (index + 1),
      left: {playerId: left.id},
      right: right ? {playerId: right.id} : null,
    })),
  };
}
