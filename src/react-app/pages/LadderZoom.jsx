import { useEffect, useRef, useState } from 'react';
import LadderAvatar from './LadderAvatar.jsx';
import { zoomScenes, zoomHeight, zoomWidth } from './ladder-zoom-scenes.js';
import { positionPlayers } from './ladder-map-data.js';
import './LadderZoom.css';

const formatPoints = new Intl.NumberFormat('es-AR');
const position = ([x, y], height) => ({ left: `${100 * x / zoomWidth}%`, top: `${100 * y / height}%` });
const chipWidth = 172;
const chipHeight = 63;

function useLightTheme() {
  const readTheme = () => document.documentElement.dataset.theme === 'light';
  const [light, setLight] = useState(readTheme);
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setLight(readTheme()));
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    setLight(readTheme());
    return () => observer.disconnect();
  }, []);
  return light;
}

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function placePlayers(league, scene, rows, currentId) {
  const groups = positionPlayers({ ...league, path: scene.path, checkpoints: league.checkpoints.map((checkpoint, index) => (
    { ...checkpoint, vertex: scene.checkpoints[index] }
  )) }, rows);
  const players = groups.flatMap(({ pp, point, rows: tied }) => tied.map((player) => ({ pp, point, player })));
  const reserved = scene.checkpoints.map((vertex) => {
    const [x, y] = scene.path[vertex];
    return { left: x - 45, right: x + 140, top: y - 83, bottom: y + 19 };
  });
  const [prizeX, prizeY] = scene.prize;
  reserved.push({ left: prizeX - 118, right: prizeX + 118, top: prizeY - 181, bottom: prizeY + 181 });
  if (league.start === 0) {
    const [x, y] = scene.path[0];
    reserved.push({ left: x - 49, right: x + 49, top: y, bottom: y + 45 });
  }
  for (const { point: [x, y] } of groups) {
    reserved.push({ left: x - 12, right: x + 12, top: y - 10, bottom: y + 10 });
  }

  const xMin = chipWidth / 2 + 12;
  const xMax = zoomWidth - xMin;
  const offsets = [[0, -21], [0, 81], [-124, -24], [124, -24], [-106, 80], [106, 80], [0, -100], [-225, -15], [225, -15], [-225, 78], [225, 78]];
  const boxAt = (center, bottom) => ({ left: center - chipWidth / 2, right: center + chipWidth / 2, top: bottom - chipHeight, bottom });
  const extraColumns = 8;
  let extra = 0;
  let height = zoomHeight;
  for (const entry of [...players].sort((a, b) => Number(b.player.profileId === currentId) - Number(a.player.profileId === currentId))) {
    const [x, y] = entry.point;
    const options = offsets.map(([dx, dy]) => boxAt(Math.max(xMin, Math.min(xMax, x + dx)), y + dy));
    let choice = options.find((box) => box.top >= 8 && box.bottom <= zoomHeight - 8 && !reserved.some((item) => overlaps(item, box)));
    if (!choice) {
      const stepX = zoomWidth / extraColumns;
      const shelf = Math.floor(extra / extraColumns);
      choice = boxAt((extra % extraColumns + .5) * stepX, zoomHeight + 79 + 79 * shelf);
      extra += 1;
      height = Math.max(height, choice.bottom + 13);
    }
    reserved.push(choice);
    entry.label = [(choice.left + choice.right) / 2, choice.bottom];
  }
  return { groups, players, height };
}

function ZoomReward({ league, prize, style }) {
  return <aside className="react-ladder-zoom-prize" style={style} aria-label={`Premio de ${league.name}`}>
    <span>Premio de liga</span>
    {prize ? <>
      <strong>{prize.title}</strong>
      <div><img src={prize.imageUrl} alt="" decoding="async" /></div>
    </> : <strong>Por anunciar</strong>}
    <small>Meta de ascenso · {formatPoints.format(league.prizeMinimum)} PP</small>
  </aside>;
}

export default function LadderZoom({ league, rows, selectedId, onSelectPlayer, currentId, prize }) {
  const light = useLightTheme();
  const scroll = useRef(null);

  function reveal(point) {
    const viewport = scroll.current;
    if (!viewport || viewport.scrollWidth <= viewport.clientWidth || !point) return;
    const target = point.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    if (target.left < bounds.left + 18 || target.right > bounds.right - 18) {
      viewport.scrollLeft += target.left - bounds.left - viewport.clientWidth / 2;
    }
  }

  useEffect(() => {
    if (selectedId) reveal(scroll.current?.querySelector('.is-selected .react-ladder-zoom-player-card'));
  }, [selectedId, light]);
  const scene = zoomScenes[league.id][light ? 'light' : 'dark'];
  const { groups, players, height } = placePlayers(league, scene, rows, currentId);
  const at = (point) => position(point, height);
  const [startX, startY] = scene.path.at(-1);
  const [prizeX, prizeY] = scene.prize;
  const prizeEdge = prizeX - 108;
  const prizeKnee = Math.min(startX + 40, prizeEdge - 18);
  return <>
    <p className="react-ladder-zoom-swipe">Deslizá el mapa para recorrer la liga.</p>
    <div className="react-ladder-zoom-scroll" ref={scroll} tabIndex={0} role="region" aria-label={`Recorrido de ${league.name}`}>
      <div className="react-ladder-zoom-scene" style={{ aspectRatio: `${zoomWidth} / ${height}` }}>
        <img className="react-ladder-zoom-terrain" src={scene.art} alt="" width={zoomWidth} height={zoomHeight} style={{ height: `${100 * zoomHeight / height}%` }} decoding="async" />
        <svg className="react-ladder-zoom-lines" viewBox={`0 0 ${zoomWidth} ${height}`} aria-hidden="true">
          <polyline className="react-ladder-zoom-prize-link" points={`${startX},${startY} ${prizeKnee},${prizeY} ${prizeEdge},${prizeY}`} />
          {players.map(({ player, point, label }) => (
            <line key={player.profileId} className="react-ladder-zoom-player-link" x1={point[0]} y1={point[1]} x2={label[0]} y2={label[1] > point[1] ? label[1] - 32 : label[1]} />
          ))}
        </svg>
        {league.start === 0 && <span className="react-ladder-zoom-origin" style={at(scene.path[0])}>0 PP</span>}
        {league.checkpoints.map(({ division, minimum }, index) => (
          <span key={division} className="react-ladder-zoom-milestone" style={at(scene.path[scene.checkpoints[index]])}>
            <strong>{division}</strong><span>{formatPoints.format(minimum)} PP</span>
          </span>
        ))}
        {groups.map(({ pp, point }) => <span key={pp} className="react-ladder-zoom-point" style={at(point)} aria-hidden="true" />)}
        {players.map(({ pp, label, player }) => {
          const current = player.profileId === currentId;
          const selected = player.profileId === selectedId;
          return <button key={player.profileId} type="button"
            className={`react-ladder-zoom-player${current ? ' is-current' : ''}${selected ? ' is-selected' : ''}`}
            aria-label={`${player.nickname} · ${formatPoints.format(pp)} PP`}
            aria-pressed={selected}
            onFocus={(event) => reveal(event.currentTarget.querySelector('.react-ladder-zoom-player-card'))}
            onClick={() => onSelectPlayer(player.profileId)}>
            <span className="react-ladder-zoom-player-card" style={at(label)} aria-hidden="true">
              {current && <span className="react-ladder-zoom-you">Vos</span>}
              <LadderAvatar player={player} />
              <span className="react-ladder-zoom-player-copy"><strong>{player.nickname}</strong><small>{formatPoints.format(pp)} PP</small></span>
            </span>
          </button>;
        })}
        <ZoomReward league={league} prize={prize} style={at(scene.prize)} />
      </div>
    </div>
  </>;
}
