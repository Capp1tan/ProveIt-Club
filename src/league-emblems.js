export const LEAGUE_EMBLEMS = [
  '/leagues/principiante-olimpo.png',
  '/leagues/ascendente-olimpo.png',
  '/leagues/maestro-olimpo.png',
  '/leagues/elite-olimpo.png',
];

export function leagueEmblem(categoryIndex = 0) {
  const index = Number.isInteger(categoryIndex) ? categoryIndex : 0;
  return LEAGUE_EMBLEMS[((index % LEAGUE_EMBLEMS.length) + LEAGUE_EMBLEMS.length) % LEAGUE_EMBLEMS.length];
}
