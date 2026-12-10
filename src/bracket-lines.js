export function connectBracket(canvas, links, animatedMatches = new Set()) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.classList.add('bracket-connections');
  svg.setAttribute('aria-hidden', 'true');
  canvas.prepend(svg);

  const makePath = (link) => {
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('pathLength', '1');
    path.dataset.source = link.source;
    path.dataset.target = link.target;
    path.dataset.outcome = link.outcome;
    svg.append(path);
    return path;
  };
  const paths = links.map((link) => {
    const path = makePath(link);
    const trace = link.sourceSlot === undefined ? null : makePath(link);
    if (trace) {
      trace.dataset.trace = 'true';
      if (link.gold) trace.dataset.gold = 'true';
      if (animatedMatches.has(link.source)) trace.dataset.animate = 'true';
    }
    return { ...link, path, trace };
  });
  const columns = [...canvas.querySelectorAll('.draw-round')];
  const cards = new Map([...canvas.querySelectorAll('[data-match-id]')].map((card) => [card.dataset.matchId, card]));
  const feeds = new Map(links.map(({source,target,slot}) => [target + ':' + slot, source]));
  const rowsOf = (card) => [...card.querySelectorAll('.draw-player[data-slot]')];
  const midpoint = (a, b) => (a + b) / 2;

  function alignColumns() {
    const centers = new Map();
    const gap = canvas.classList.contains('club-bracket-double') ? 32 : 18;
    for (const column of columns) {
      const matches = column.querySelector('.round-matches');
      let nextTop = 0;
      for (const card of matches.children) {
        const [top, bottom] = rowsOf(card);
        if (!top) continue;
        const topHalf = top.offsetHeight / 2;
        const bottomHalf = (bottom?.offsetHeight ?? 0) / 2;
        const distance = topHalf + bottomHalf + 7;
        const id = card.dataset.matchId;
        const upperFeed = centers.get(feeds.get(id + ':0'));
        const lowerFeed = centers.get(feeds.get(id + ':1'));
        const first = Math.max(nextTop + topHalf, upperFeed ?? (lowerFeed === undefined ? 0 : lowerFeed - distance));
        const second = Math.max(first + distance, lowerFeed ?? 0);
        card.style.top = (first - topHalf) + 'px';
        if (bottom) card.style.rowGap = (second - first - topHalf - bottomHalf) + 'px';
        centers.set(id, bottom ? midpoint(first, second) : first);
        nextTop = first - topHalf + card.offsetHeight + gap;
      }
      const height = Math.max(0, nextTop - gap) + 'px';
      if (matches.style.minHeight !== height) matches.style.minHeight = height;
    }
  }

  let frame;
  function paint() {
    if (!canvas.isConnected || !canvas.offsetWidth) return;
    alignColumns();
    const base = canvas.getBoundingClientRect();
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('viewBox', '0 0 '+base.width+' '+base.height);
    for (const { path, trace, source, target, slot, sourceSlot } of paths) {
      const entry = cards.get(target)?.querySelector('[data-slot="' + slot + '"]')?.getBoundingClientRect();
      const exits = rowsOf(cards.get(source)).map((row) => row.getBoundingClientRect());
      if (!entry || exits.length !== 2) continue;
      const targetX = entry.left - base.left;
      const targetY = entry.top + entry.height / 2 - base.top;
      const x = exits[0].right - base.left;
      const [top, bottom] = exits.map((rect) => rect.top + rect.height / 2 - base.top);
      const junctionX = midpoint(x, targetX);
      const junctionY = midpoint(top, bottom);
      const bend = midpoint(junctionX, targetX);
      const end = Math.abs(targetY - junctionY) < 0.5
        ? ' H ' + targetX
        : ' H ' + bend + ' V ' + targetY + ' H ' + targetX;
      path.setAttribute('d', 'M '+x+' '+top+' H '+junctionX+' V '+bottom+' H '+x+' M '+junctionX+' '+junctionY+end);
      if (trace) trace.setAttribute('d', 'M '+x+' '+(sourceSlot === 0 ? top : bottom)+' H '+junctionX+' V '+junctionY+end);
    }
  }
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  canvas.querySelectorAll('.draw-player').forEach((node) => observer.observe(node));
  schedule();
  return () => { observer.disconnect(); cancelAnimationFrame(frame); };
}
