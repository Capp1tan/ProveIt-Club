export const LEAGUE_EMBLEMS = [
  '/leagues/principiante.png',
  '/leagues/ascendente.png',
  '/leagues/maestro.png',
  '/leagues/elite.png',
];

export function leagueEmblem(categoryIndex = 0) {
  const index = Number.isInteger(categoryIndex) ? categoryIndex : 0;
  return LEAGUE_EMBLEMS[((index % LEAGUE_EMBLEMS.length) + LEAGUE_EMBLEMS.length) % LEAGUE_EMBLEMS.length];
}
