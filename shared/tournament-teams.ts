export type TournamentTeam = {
  id: string;
  name: string;
  memberIds: string[];
  captainId?: string;
  emblem?: string;
  imagePath?: string;
};

export function tournamentTeams(value: unknown): TournamentTeam[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const teams = JSON.parse(value);
    return Array.isArray(teams) ? teams : [];
  } catch {
    return [];
  }
}

export function canDrawTeamMembers(teams: TournamentTeam[]) {
  return teams.filter(({memberIds, captainId}) => memberIds.some((id) => id !== captainId)).length >= 2;
}

export function drawTeamMembers(teams: TournamentTeam[], randomIndex: (limit: number) => number) {
  const members = teams.flatMap(({memberIds, captainId}) => memberIds.filter((id) => id !== captainId));
  for (let index = members.length - 1; index > 0; index--) {
    const next = randomIndex(index + 1);
    [members[index], members[next]] = [members[next], members[index]];
  }
  let position = 0;
  return teams.map((team) => ({
    ...team,
    memberIds: team.memberIds.map((id) => id === team.captainId ? id : members[position++]),
  }));
}
