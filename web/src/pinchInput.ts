import type { Target } from './headInput';

type Point = { x: number; y: number };
type Result = { phase: 'ready' | 'grip' | 'hold' | 'trigger' | 'stop'; target?: Target };
// About two camera samples. Only bridge small deviations while still pinching.
const highlightGraceMs = 140;
const maxDrift = 12 * Math.PI / 180;

// Distances expressed in palm widths so the gesture tolerates camera distance.
// Require a visible open hand first. One close, move and release can send once.
export function pinchInput(aim: (dx: number, dy: number) => Target | undefined, catching = false) {
  let opened = false, ended = false, last = -1;
  let start: Point | undefined, width = 0, selected: Target | undefined, since = 0;
  let lastClear = 0, lastDx = 0, lastDy = 0;
  return (hand: Point[], time: number): Result => {
    const stop = (): Result => { ended = true; return { phase: 'stop' }; };
    if (ended || !Number.isFinite(time) || (last >= 0 && (time <= last || time - last > 500))) return stop();
    last = time;
    if (!hand.length && !start) {
      opened = false;
      return { phase: 'ready' };
    }
    const [thumb, index, base, edge] = [hand[4], hand[8], hand[5], hand[17]];
    if (![thumb,index,base,edge].every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))) return stop();
    // An angled hand near the shoulder can be much narrower in the image.
    // Use the wrist-to-middle-knuckle span as a second measure of scale.
    const wrist = hand[0], middle = hand[9];
    const height = wrist && middle ? Math.hypot(wrist.x - middle.x, wrist.y - middle.y) : 0;
    const palm = Math.max(Math.hypot(base.x - edge.x, base.y - edge.y), height * 0.8);
    if (!Number.isFinite(palm) || palm < 14) return stop();
    const gap = Math.hypot(thumb.x - index.x, thumb.y - index.y) / palm;
    // Average the knuckles, not the fingertips that move during release.
    // Real cameras see small lateral jumps on the outer two joints when a
    // hand turns sideways. The inner joints damp these without adding lag.
    const knuckles = [base, middle, hand[13], edge].filter(Boolean);
    const center = {
      x: knuckles.reduce((sum, p) => sum + p.x, 0) / knuckles.length,
      y: knuckles.reduce((sum, p) => sum + p.y, 0) / knuckles.length,
    };
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return stop();
    if (!start) {
      if (gap >= 0.53) opened = true;
      if (!opened || gap > 0.37) return { phase: 'ready' };
      start = center;
      width = palm;
      return { phase: 'grip' };
    }
    if (palm < width * 0.55 || palm > width * 1.75) return stop();
    const dx = start.x - center.x, dy = center.y - start.y;
    const distance = Math.hypot(dx, dy);
    // The grip defines the origin anywhere in the frame, for either hand.
    // A short movement beside the body suffices. Reject a jump to another hand.
    if (distance > width * 5) return stop();
    if (catching) {
      // Two consecutive closed samples after an open hand. Discard the
      // grip on catch so the same movement cannot send the ball back.
      if (gap > 0.42 || distance > width * 1.5) return stop();
      ended = true;
      return { phase: 'trigger' };
    }
    const moved = distance >= Math.max(7, width * (selected ? 0.22 : 0.30));
    const choice = moved ? aim(dx, dy) : undefined;
    if (gap >= 0.53) {
      // The UI samples at 60 ms. A release in the very next frame after
      // highlighting a recipient is valid if both readings still agree.
      if (!choice || choice !== selected || time - since < 50 || time - lastClear > 2 * highlightGraceMs) return stop();
      ended = true;
      return { phase: 'trigger', target: choice };
    }
    if (choice) {
      lastClear = time;
      lastDx = dx;
      lastDy = dy;
    } else if (moved && selected && time - lastClear <= highlightGraceMs) {
      // Don't renew the grace period on ambiguous samples. Release above
      // always requires a fresh, unambiguous match to the visible target.
      const drift = Math.atan2(Math.abs(dx * lastDy - dy * lastDx), dx * lastDx + dy * lastDy);
      if (drift <= maxDrift) return { phase: 'hold', target: selected };
    }
    if (selected !== choice) { selected = choice; since = time; }
    return selected ? { phase: 'hold', target: selected } : { phase: 'grip' };
  };
}
