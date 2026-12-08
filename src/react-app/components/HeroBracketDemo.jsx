import { useEffect, useState } from 'react';
import { buildBracket, resolveBracket } from '../../../shared/tournament-bracket';

const players = ['Pana', 'Vera', 'Luz', 'Leo', 'Mora', 'Sol', 'Fran', 'Nico'].map((name) => ({ id: name, name }));
const draw = buildBracket('SINGLE_ELIMINATION', players);
const decisions = [
  {},
  { 'w1-1': 'Pana', 'w1-2': 'Leo', 'w1-3': 'Vera', 'w1-4': 'Luz' },
  { 'w2-1': 'Pana', 'w2-2': 'Vera' },
  { 'w3-1': 'Pana' },
];
const rounds = ['Cuartos', 'Semifinales', 'Final'];
const column = [30, 246, 462];
const cardWidth = 148;
const rowHeight = 27;
const height = 393;
const matches = new Map(draw.rounds.flatMap((round, roundIndex) => round.matches.map((match, index) => [
  match.id,
  { ...match, roundIndex, x: column[roundIndex], y: 65 + ((index + .5) * 2 ** roundIndex - .5) * 89 },
])));
const links = [...matches.values()].flatMap((target) => [target.left, target.right].map((slot, index) => {
  if (!slot?.source) return null;
  const source = matches.get(slot.source);
  const x = source.x + cardWidth;
  const y = source.y;
  const endY = target.y + (index ? rowHeight / 2 : -rowHeight / 2);
  const middle = (x + target.x) / 2;
  return { source: slot.source, d: `M${x} ${y}H${middle}V${endY}H${target.x}` };
}).filter(Boolean));
const frames = decisions.map((_, stage) => resolveBracket({
  ...draw,
  results: Object.fromEntries(decisions.slice(0, stage + 1).flatMap((round) =>
    Object.entries(round).map(([id, winnerId]) => [id, { winnerId }]))),
}));
const holds = [1800, 2400, 2300, 3000];

export default function HeroBracketDemo({ active, play, onFinish }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (!play) return;
    const timer = window.setTimeout(() => {
      if (stage === frames.length - 1) onFinish();
      else setStage((current) => current + 1);
    }, holds[stage]);
    return () => window.clearTimeout(timer);
  }, [play, stage, onFinish]);

  const frame = frames[stage];
  return <div className={`react-hero-bracket${active ? ' is-active' : ''}`}>
    <svg viewBox={`0 0 647 ${height}`} className="react-hero-bracket-board" aria-hidden="true">
      {rounds.map((title, index) => <text className="react-hero-bracket-round" key={title} x={column[index]} y={18}>{title}</text>)}
      {links.map(({ source, d }) => <path key={source} className={`react-hero-bracket-line${frame.get(source).recorded ? ' is-advanced' : ''}`} d={d} />)}
      {[...matches.values()].map(({ id, x, y, roundIndex }) => {
        const match = frame.get(id);
        return <g key={id}>
          {[match.left, match.right].map((player, index) => {
            const top = y - rowHeight + index * rowHeight + (index ? 2 : -2);
            const winner = match.recorded && player === match.winner;
            const loser = match.recorded && player !== match.winner;
            return <g key={index} className={`react-hero-bracket-slot${winner ? ' is-winner' : ''}${loser ? ' is-loser' : ''}${player ? '' : ' is-pending'}`}>
              <rect x={x} y={top} width={cardWidth} height={rowHeight} rx={7} />
              <text key={player || 'pendiente'} className={player && roundIndex > 0 ? 'react-hero-bracket-arrival' : undefined} x={x + 11} y={top + 18}>{player || 'Por definir'}</text>
              {winner && <text x={x + cardWidth - 20} y={top + 18} className="react-hero-bracket-check">✓</text>}
            </g>;
          })}
        </g>;
      })}
      {stage === frames.length - 1 && <g className="react-hero-bracket-champion">
        <path d="M475 234h13v7a6.5 6.5 0 0 1-13 0zm0 2h-4v2a4 4 0 0 0 4 4m13-6h4v2a4 4 0 0 1-4 4m-6.5 6v6m-5 0h10" />
        <text x={500} y={249}>Pana campeón</text>
      </g>}
    </svg>
  </div>;
}
