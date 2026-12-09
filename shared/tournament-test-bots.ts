const BOT_PREFIX = 'proveit-test-bot-';

export const tournamentTestBots = Array.from({ length: 64 }, (_, index) => ({
  id: BOT_PREFIX + (index + 1),
  nickname: 'bot ' + (index + 1),
  accountComplete: true,
}));

const botsById = new Map(tournamentTestBots.map((bot) => [bot.id, bot]));
export const isTournamentTestBot = (id: string) => botsById.has(id);
export const tournamentTestBot = (id: string) => botsById.get(id);
export const isBotTestTournament = (tournament: { participantIds?: string[] } | null | undefined) =>
  Boolean(tournament?.participantIds?.some(isTournamentTestBot));
export const initialRosterStatus = (id: string) => isTournamentTestBot(id) ? 'ACCEPTED' : 'PENDING';
export const initialTournamentStatus = (statuses: string[]) =>
  statuses.every((status) => status === 'ACCEPTED') ? 'CHECK_IN' : 'AWAITING_RESPONSES';
