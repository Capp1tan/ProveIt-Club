import { useEffect, useRef, useState } from 'react';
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
const columns = [30, 246, 462];
const cardWidth = 148;
const rowHeight = 27;
const rowTop = (match, row) => match.y + (row === 0 ? -rowHeight - 2 : 2);
const rowCenter = (match, row) => rowTop(match, row) + rowHeight / 2;
const matches = new Map(draw.rounds.flatMap((round, roundIndex) => round.matches.map((match, index) => [
  match.id,
  { ...match, roundIndex, x: columns[roundIndex], y: 65 + ((index + .5) * 2 ** roundIndex - .5) * 89 },
])));
const links = [...matches.values()].flatMap((target) => [target.left, target.right].flatMap((slot, index) => {
  if (!slot?.source) return [];
  const source = matches.get(slot.source);
  const x = source.x + cardWidth;
  const endY = rowCenter(target, index);
  const middle = (x + target.x) / 2;
  const upper = rowCenter(source, 0);
  const lower = rowCenter(source, 1);
  return [{
    source,
    pending: `M${x} ${upper}H${middle}V${lower}H${x}M${middle} ${source.y}V${endY}H${target.x}`,
    fromRow: [upper, lower].map((y) => `M${x} ${y}H${middle}V${endY}H${target.x}`),
  }];
}));
const frames = decisions.map((_, stage) => resolveBracket({
  ...draw,
  results: Object.fromEntries(decisions.slice(0, stage + 1).flatMap((round) =>
    Object.entries(round).map(([id, winnerId]) => [id, { winnerId }]))),
}));
const travelDuration = 850;
const beats = [
  { hold: 1700, results: 0, arrived: 0 },
  { hold: 560, results: 1, arrived: 0 },
  { hold: travelDuration, results: 1, arrived: 0, traveling: 0 },
  { hold: 1050, results: 1, arrived: 1 },
  { hold: 560, results: 2, arrived: 1 },
  { hold: travelDuration, results: 2, arrived: 1, traveling: 1 },
  { hold: 1050, results: 2, arrived: 2 },
  { hold: 720, results: 3, arrived: 2 },
  { hold: 2300, results: 3, arrived: 2, champion: true },
];

export default function HeroBracketDemo({ active, play, onFinish }) {
  const [step, setStep] = useState(0);
  const beat = beats[step];
  const remaining = useRef(beats[0].hold);

  useEffect(() => {
    if (!play) return;
    const started = performance.now();
    let completed = false;
    const timer = window.setTimeout(() => {
      completed = true;
      if (step === beats.length - 1) onFinish();
      else {
        remaining.current = beats[step + 1].hold;
        setStep(step + 1);
      }
    }, remaining.current);
    return () => {
      window.clearTimeout(timer);
      if (!completed) remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [play, step, onFinish]);

  const frame = frames[beat.results];
  return <div className={`react-hero-bracket${active ? ' is-active' : ''}${play ? ' is-playing' : ''}`} style={{ '--bracket-travel-time': `${travelDuration}ms` }}>
    <svg viewBox="0 0 647 393" className="react-hero-bracket-board" aria-hidden="true">
      <g>
        {links.map(({ source, pending, fromRow }) => {
          const match = frame.get(source.id);
          const traveling = beat.traveling === source.roundIndex;
          const advanced = source.roundIndex < beat.arrived;
          const path = fromRow[match.winner === match.left ? 0 : 1];
          return <g key={source.id}>
            <path className="react-hero-bracket-line" d={pending} />
            {(traveling || advanced) && <path className={`react-hero-bracket-trace${traveling ? ' is-traveling' : ''}`} pathLength="1" d={path} />}
            {traveling && <path className="react-hero-bracket-spark" pathLength="1" d={path} />}
          </g>;
        })}
      </g>
      {[...matches.values()].map((card) => {
        const { id, x, roundIndex } = card;
        const match = frame.get(id);
        return <g className="react-hero-bracket-match" key={id} style={{ '--bracket-intro-delay': `${roundIndex * 105}ms` }}>
          {[match.left, match.right].map((id, index) => {
            const player = roundIndex <= beat.arrived ? id : null;
            const top = rowTop(card, index);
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
      {rounds.map((title, index) => <text className={`react-hero-bracket-round${index === beat.arrived ? ' is-current' : ''}`} key={title} x={columns[index]} y={18}>{title}</text>)}
      {beat.champion && <g className="react-hero-bracket-champion">
        <rect x="462" y="232" width="148" height="37" rx="9" />
        <path d="M477 241h11v6a5.5 5.5 0 0 1-11 0zm0 2h-4v2a4 4 0 0 0 4 4m11-6h4v2a4 4 0 0 1-4 4m-5.5 3v6m-5 0h10" />
        <text x={500} y={255}>Pana campeón</text>
      </g>}
    </svg>
  </div>;
}
