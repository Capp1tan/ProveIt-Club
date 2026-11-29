export const LEAGUE_EMBLEMS = [
  '/leagues/principiante.svg',
  '/leagues/ascendente.svg',
  '/leagues/maestro.svg',
  '/leagues/elite.svg',
];

export function leagueEmblem(categoryIndex = 0) {
  const index = Number.isInteger(categoryIndex) ? categoryIndex : 0;
  return LEAGUE_EMBLEMS[((index % LEAGUE_EMBLEMS.length) + LEAGUE_EMBLEMS.length) % LEAGUE_EMBLEMS.length];
}
