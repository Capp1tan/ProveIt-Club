import { useEffect, useState } from 'react';
import { avatarUrl } from '../../auth-client.js';

export default function LadderAvatar({ player }) {
  const { avatarPath, profileId, nickname } = player;
  const [image, setImage] = useState(null);

  useEffect(() => {
    if (!avatarPath) return;
    let active = true;
    void avatarUrl(avatarPath, { profileId }).then((url) => {
      if (active && url) setImage({ path: avatarPath, url });
    }).catch(() => {});
    return () => { active = false; };
  }, [avatarPath, profileId]);

  return <span className="react-ladder-avatar" aria-hidden="true">
    {image?.path === avatarPath && image?.url
      ? <img src={image.url} alt="" loading="lazy" decoding="async" onError={() => setImage(null)} />
      : <span>{Array.from(nickname || '?')[0].toLocaleUpperCase('es')}</span>}
  </span>;
}
