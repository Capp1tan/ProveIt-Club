import { avatarUrl } from './auth-client.js';

export function bracketAvatar({ id, name, avatarPath }) {
  const avatar = document.createElement('span');
  avatar.className = 'bracket-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = Array.from(name.trim())[0]?.toUpperCase() || '?';
  if (avatarPath) {
    void avatarUrl(avatarPath, { profileId: id }).then((url) => {
      if (!url || !avatar.isConnected) return;
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = url;
      avatar.append(image);
    }).catch(() => {});
  }
  return avatar;
}

export function captainBadge() {
  const badge = document.createElement('span');
  badge.className = 'bracket-captain';
  badge.textContent = 'C';
  badge.title = 'Capitán';
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', 'Capitán');
  return badge;
}

export function bracketTeamMembers(players) {
  const roster = document.createElement('ul');
  roster.className = 'bracket-team-members';
  for (const player of players) {
    const member = document.createElement('li');
    const nickname = document.createElement('span');
    nickname.textContent = player.name;
    nickname.className = 'bracket-team-member-name';
    nickname.title = player.name;
    member.append(bracketAvatar(player), nickname);
    if (player.captain) member.append(captainBadge());
    roster.append(member);
  }
  return roster;
}
