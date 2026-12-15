import type { Target } from './headInput';

type Point = { x: number; y: number };
type Result = { phase: 'ready' | 'grip' | 'hold' | 'trigger' | 'stop'; target?: Target };

// Distances expressed in palm widths so the gesture tolerates camera distance.
// Require a visible open hand first. One close, move and release can send once.
export function pinchInput(targets: Target[]) {
  let opened = false, ended = false, last = -1;
  let start: Point | undefined, width = 0, selected: Target | undefined, since = 0;
  return (hand: Point[], time: number): Result => {
    const stop = (): Result => { ended = true; return { phase: 'stop' }; };
    if (ended || !Number.isFinite(time) || (last >= 0 && (time <= last || time - last > 500))) return stop();
    last = time;
    if (!hand.length && !start) return { phase: 'ready' };
    const [thumb, index, base, edge] = [hand[4], hand[8], hand[5], hand[17]];
    if (![thumb,index,base,edge].every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))) return stop();
    const palm = Math.hypot(base.x - edge.x, base.y - edge.y);
    if (palm < 20) return stop();
    const gap = Math.hypot(thumb.x - index.x, thumb.y - index.y) / palm;
    const center = { x: (base.x + edge.x) / 2, y: (base.y + edge.y) / 2 };
    if (!start) {
      if (gap >= 0.58) opened = true;
      if (!opened || gap > 0.32) return { phase: 'ready' };
      start = center;
      width = palm;
      return { phase: 'grip' };
    }
    if (palm < width * 0.55 || palm > width * 1.75) return stop();
    const dx = start.x - center.x, dy = center.y - start.y;
    const distance = Math.hypot(dx, dy);
    const [best, next] = targets.filter(t => Math.hypot(t.x,t.y) > 10)
      .map(target => ({ target, score: (dx * target.x + dy * target.y) /
        ((distance || 1) * Math.hypot(target.x, target.y)) }))
      .sort((a,b) => b.score - a.score);
    const choice = distance > width * 0.75 && best && best.score > 0.87 &&
      (!next || best.score - next.score > 0.05) ? best.target : undefined;
    if (gap >= 0.58) {
      if (!choice || choice !== selected || time - since < 160) return stop();
      ended = true;
      return { phase: 'trigger', target: choice };
    }
    if (selected !== choice) { selected = choice; since = time; }
    return selected ? { phase: 'hold', target: selected } : { phase: 'grip' };
  };
}
