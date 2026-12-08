import { mapHeight, mapLeagues, mapWidth, positionPlayers } from './ladder-map-data.js';

const formatPoints = new Intl.NumberFormat('es-AR');
const trail = mapLeagues.flatMap(({ path }) => path).map((point) => point.join(',')).join(' ');
const pines = [[300, 1070, 36], [354, 1014, 26], [288, 1013, 32], [318, 981, 44], [598, 1031, 37], [558, 972, 34], [599, 939, 46], [615, 901, 29], [282, 1136, 34], [558, 1118, 42], [600, 1082, 29], [337, 1155, 23], [378, 1143, 31], [315, 1190, 32]];

function Terrain({ viewBox }) {
  return <svg className="react-ladder-terrain" viewBox={viewBox} aria-hidden="true">
    <g className="react-ladder-land">
      <path d="M30 1389 168 1327 241 1281 320 1272 385 1232 471 1217 551 1161 650 1196 743 1291 777 1485 445 1512 135 1478Z" />
      <path d="M138 1220 189 1157 253 1109 255 1032 334 933 361 843 433 802 550 786 626 866 699 972 691 1066 647 1160 538 1227 316 1253Z" />
      <path d="M130 808 261 714 299 633 332 592 362 523 410 452 492 416 617 513 677 571 652 671 621 755 583 841 431 868 312 839Z" />
      <path d="M139 523 275 443 321 402 365 315 403 253 447 206 476 180 523 228 601 310 659 394 715 493 564 491 487 479 397 505 308 513Z" />
    </g>
    <g className="react-ladder-facets">
      <path d="M189 1157 253 1109 255 1032 334 933 361 843 406 823 350 956 323 1041 281 1096 268 1159Z" />
      <path d="M524 1032 587 997 631 903 699 972 691 1066 647 1160 533 1229 573 1144 581 1084Z" />
      <path d="M130 808 261 714 299 633 332 592 362 523 410 452 404 510 365 589 363 638 300 713 272 776 236 831Z" />
      <path d="M436 754 484 716 520 674 584 643 652 671 621 755 583 841 466 863 516 809Z" />
      <path d="M321 402 365 315 403 253 447 206 476 180 452 222 438 279 401 338 389 395 363 445Z" />
      <path d="M548 357 601 310 659 394 715 493 564 491 579 459 567 409Z" />
    </g>
    <g className="react-ladder-contours">
      {[0, 1, 2, 3, 4].map((line) => <g key={line} transform={`translate(${line * 12} ${line * 12})`}>
        <path d="M79 1466 Q160 1374 240 1396T373 1366Q430 1313 484 1337T624 1284" />
        <path d="M152 1197 Q198 1139 241 1115T287 1029Q298 967 341 939T397 873" />
        <path d="M588 1173 Q653 1114 645 1055T650 991Q671 960 639 927" />
        <path d="M177 813 Q260 754 277 706T329 631Q355 604 358 567T390 507" />
        <path d="M534 776 Q581 716 588 678T612 604Q629 582 590 550" />
        <path d="M201 476 Q307 411 325 344T378 260Q410 224 421 203" />
      </g>)}
    </g>
    <path className="react-ladder-river" d="M102 1429 Q219 1436 268 1390T374 1360Q404 1352 384 1328T382 1286Q423 1265 489 1274" />
    <g className="react-ladder-pines">
      {pines.map(([x, y, size]) => <path key={x + ':' + y} transform={`translate(${x} ${y}) scale(${size / 32})`} d="M0-29 9-15H5L14-2H2v7h-4v-7h-12l9-13h-4Z" />)}
    </g>
    <g className="react-ladder-cliffs">
      <path d="M264 720 302 709 333 676M302 709l-12 57-35 34M363 636l39-16 22-45M405 782l-26 42M578 635l39-29-3-53M578 635l-16 58-38 55M600 537l-30-25-30-19" />
      <path d="M420 737 487 679 530 644 517 626 475 660 390 724Z" />
      <path d="M399 717l22 19m1-38 21 19m0-38 21 19m0-37 21 19m-1-37 21 19m-1-34 21 18" />
    </g>
    <g className="react-ladder-clouds">
      <path d="M115 329q27-25 64-13 20-31 65-17 17-20 53-10M510 255q24-23 52-16 30-29 64-10 29-11 59 1M207 420q29-29 63-15 37-23 73-9M556 361q29-24 60-6 32-26 71-5 37-8 57 7" />
    </g>
    <g className="react-ladder-temple">
      <path d="M406 177h149v13H406Zm8-59h133v8H414Zm-9 0 75-42 76 42Zm18 8h10v51h-10Zm27 0h10v51h-10Zm25 0h10v51h-10Zm25 0h10v51h-10Zm26 0h10v51h-10Z" />
      <path d="M453 231h20m-22 9h18m-21 9h19m-21 9h18m-21 9h20m-18 9h22" />
    </g>
    <polyline className="react-ladder-trail" points={trail} />
  </svg>;
}

export default function LadderMap({ league, onLeagueChange, rows, selectedId, onSelectPlayer, currentId }) {
  const left = league ? 68 : 0;
  const width = league ? 643 : mapWidth;
  const [start, end] = league?.bounds ?? [0, mapHeight];
  const height = end - start;
  const position = ([x, y]) => ({ left: `${100 * (x - left) / width}%`, top: `${100 * (y - start) / height}%` });
  const visibleLeagues = league ? [league] : mapLeagues;
  const groups = league ? positionPlayers(league, rows) : [];

  return (
    <div className={`react-ladder-map${league ? ' is-zoomed' : ''}`} style={{ aspectRatio: `${width} / ${height}` }}>
      <Terrain viewBox={`${left} ${start} ${width} ${height}`} />
      {league ? league.checkpoints.map(({ division, minimum, vertex }) => (
        <span key={division} className="react-ladder-checkpoint" style={position(league.path[vertex])}>
          <span className="react-ladder-checkpoint-copy"><strong>{division}</strong> · {formatPoints.format(minimum)} PP</span>
        </span>
      )) : visibleLeagues.map((item) => (
        <button key={item.name} type="button" className="react-ladder-map-label" style={position(item.label)} onClick={() => onLeagueChange(item.name)}>{item.name}</button>
      ))}
      {league?.start === 0 && <span className="react-ladder-checkpoint" style={position(league.path[0])}>
        <span className="react-ladder-checkpoint-copy">0 PP</span>
      </span>}
      {groups.map(({ pp, point, rows: tied }) => {
        const active = tied.findIndex((row) => row.profileId === selectedId);
        const isCurrent = tied.some((row) => row.profileId === currentId);
        const label = tied.length === 1 ? tied[0].nickname : `${tied.length} jugadores`;
        return <button key={pp} type="button" className={`react-ladder-dot${active >= 0 ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
          style={position(point)} aria-label={`${label} · ${formatPoints.format(pp)} PP`} aria-pressed={active >= 0}
          onClick={() => onSelectPlayer(tied[(active + 1) % tied.length].profileId)}>
          {tied.length > 1 && <span className="react-ladder-dot-count" aria-hidden="true">{tied.length}</span>}
        </button>;
      })}
      {visibleLeagues.map((item) => (
        <details className="react-ladder-reward" key={item.name} style={position(item.reward)}>
          <summary aria-label={`Premio de ${item.name}`}>Premio</summary>
          <p>Para la primera persona que alcance esta liga. Administración coordina la entrega.</p>
        </details>
      ))}
    </div>
  );
}
