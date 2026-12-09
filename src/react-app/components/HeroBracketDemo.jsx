import { useEffect, useRef, useState } from 'react';
import { buildBracket, resolveBracket } from '../../../shared/tournament-bracket';

const players = ['Pana', 'Vera', 'Nico', 'Leo'].map((name) => ({ id: name, name }));
const draw = buildBracket('SINGLE_ELIMINATION', players);
const semifinalResults = { 'w1-1': { winnerId: 'Pana' }, 'w1-2': { winnerId: 'Vera' } };
const frames = [
  resolveBracket(draw),
  resolveBracket({ ...draw, results: semifinalResults }),
  resolveBracket({ ...draw, results: { ...semifinalResults, 'w2-1': { winnerId: 'Pana' } } }),
];

const columns = [16, 224, 432];
const roundTitles = ['Semifinales', 'Final', 'Campeón'];
const cardWidth = 148;
const rowHeight = 30;
const rowCenter = (card, row) => card.y + (row === 0 ? -19 : 19);
const [semifinals, finalRound] = draw.rounds;
const final = { ...finalRound.matches[0], column: 1, x: columns[1], y: 138 };
const cards = [
  ...semifinals.matches.map((match, index) => ({ ...match, column: 0, x: columns[0], y: 83 + index * 110 })),
  final,
];
const champion = { x: columns[2], y: final.y, height: 42 };

function connector(source, targetX, targetY) {
  const startX = source.x + cardWidth;
  const junction = (startX + targetX) / 2;
  const topY = rowCenter(source, 0);
  const bottomY = rowCenter(source, 1);
  const route = (startY) => `M${startX} ${startY}H${junction}V${targetY}H${targetX}`;
  return {
    source,
    pending: `M${startX} ${topY}H${junction}V${bottomY}H${startX}M${junction} ${source.y}V${targetY}H${targetX}`,
    winners: [route(topY), route(bottomY)],
  };
}
const links = [
  ...cards.slice(0, -1).map((card, row) => connector(card, final.x, rowCenter(final, row))),
  connector(final, champion.x, champion.y),
];

const travelDuration = 680;
const beats = [
  { hold: 1300, results: 0, arrived: 0 },
  { hold: 450, results: 1, arrived: 0 },
  { hold: travelDuration, results: 1, arrived: 0, traveling: 0 },
  { hold: 1100, results: 1, arrived: 1 },
  { hold: 530, results: 2, arrived: 1 },
  { hold: travelDuration, results: 2, arrived: 1, traveling: 1 },
  { hold: 2300, results: 2, arrived: 2 },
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
  const championName = beat.arrived === 2 ? frame.get(final.id).winner : null;

  return <div className={`react-hero-bracket${active ? ' is-active' : ''}${play ? ' is-playing' : ''}`} style={{ '--bracket-travel-time': `${travelDuration}ms` }}>
    <svg viewBox="0 0 596 246" className="react-hero-bracket-board" aria-hidden="true">
      {links.map(({ source, pending, winners }) => {
        const match = frame.get(source.id);
        const traveling = beat.traveling === source.column;
        const arrived = source.column < beat.arrived;
        if (source.column === 1 && !traveling && !arrived) return null;
        const winnerPath = winners[match.winner === match.left ? 0 : 1];
        return <g key={source.id}>
          {source.column === 0 && !arrived && <path className="react-hero-bracket-line" d={traveling ? winnerPath : pending} />}
          {(traveling || arrived) && <path className={`react-hero-bracket-trace${traveling ? ' is-traveling' : ''}`} pathLength="1" d={winnerPath} />}
          {traveling && <path className="react-hero-bracket-spark" pathLength="1" d={winnerPath} />}
        </g>;
      })}
      {cards.map((card) => {
        const { id, x, column } = card;
        const match = frame.get(id);
        return <g key={id} className="react-hero-bracket-match" style={{ '--bracket-intro-delay': `${column * 100}ms` }}>
          {[match.left, match.right].map((name, row) => {
            const player = column <= beat.arrived ? name : null;
            const y = rowCenter(card, row);
            const outcome = match.recorded ? (player === match.winner ? 'winner' : 'eliminated') : (player ? 'waiting' : 'pending');
            return <g key={row} className="react-hero-bracket-slot" data-outcome={outcome}>
              <rect x={x} y={y - rowHeight / 2} width={cardWidth} height={rowHeight} rx={7} />
              <text key={player || 'pendiente'} className={player && column > 0 ? 'react-hero-bracket-arrival' : undefined} x={x + 12} y={y}>{player || 'Por definir'}</text>
              {outcome === 'winner' && <text x={x + cardWidth - 26} y={y} className="react-hero-bracket-check">✓</text>}
            </g>;
          })}
        </g>;
      })}
      {roundTitles.map((title, index) => <text className={`react-hero-bracket-round${index === beat.arrived ? ' is-current' : ''}`} key={title} x={columns[index]} y={25}>{title}</text>)}
      {championName && <g className="react-hero-bracket-champion">
        <rect x={champion.x} y={champion.y - champion.height / 2} width={cardWidth} height={champion.height} rx={9} />
        <path transform={`translate(${champion.x + 12} ${champion.y - 10})`} d="M5 1h12v6a6 6 0 0 1-12 0zm0 2H1v2a4 4 0 0 0 4 4m12-6h4v2a4 4 0 0 1-4 4m-6 4v6m-5 0h10" />
        <text x={champion.x + 43} y={champion.y}>{championName}</text>
      </g>}
    </svg>
  </div>;
}
