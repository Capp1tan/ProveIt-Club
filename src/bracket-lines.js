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
  const paths = links.map((link) => ({ ...link, path: makePath(link) }));
  for (const link of paths) {
    if (link.sourceSlot === undefined) continue;
    link.trace = makePath(link);
    link.trace.dataset.trace = 'true';
    if (link.gold) link.trace.dataset.gold = 'true';
    if (animatedMatches.has(link.source)) link.trace.dataset.animate = 'true';
  }

  let frame;
  function paint() {
    if (!canvas.isConnected) return;
    const base = canvas.getBoundingClientRect();
    svg.setAttribute('width', String(Math.ceil(base.width)));
    svg.setAttribute('height', String(Math.ceil(base.height)));
    const cards = new Map([...canvas.querySelectorAll('[data-match-id]')].map((card) => [card.dataset.matchId, card]));
    for (const { path, trace, source, target, slot, sourceSlot } of paths) {
      const from = cards.get(source);
      const to = cards.get(target);
      const entry = to?.querySelector(`[data-slot="${slot}"]`)?.getBoundingClientRect();
      if (!entry || !from) continue;
      const targetX = entry.left - base.left;
      const targetY = entry.top + entry.height / 2 - base.top;
      const upper = from.closest('[data-bracket-lane="upper"]');
      const lower = to.closest('[data-bracket-lane="lower"]');
      const laneY = upper && lower ? (upper.getBoundingClientRect().bottom + lower.getBoundingClientRect().top) / 2 - base.top : null;
      const segments = [...from.querySelectorAll('.draw-player[data-slot]')].map((row) => {
        const rect = row.getBoundingClientRect();
        const x = rect.right - base.left;
        const y = rect.top + rect.height / 2 - base.top;
        const mid = (x + targetX) / 2;
        const route = laneY === null
          ? `M ${x} ${y} H ${mid} V ${targetY} H ${targetX}`
          : `M ${x} ${y} H ${x + 8} V ${laneY} H ${targetX - 8} V ${targetY} H ${targetX}`;
        return [Number(row.dataset.slot), route];
      });
      path.setAttribute('d', segments.map(([, route]) => route).join(' '));
      if (trace) trace.setAttribute('d', segments.find(([index]) => index === sourceSlot)?.[1] || '');
    }
  }
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  canvas.querySelectorAll('.draw-match, [data-slot]').forEach((node) => observer.observe(node));
  schedule();
  return () => { observer.disconnect(); cancelAnimationFrame(frame); };
}
