// One opt-in, one action. These provisional thresholds are for adult trials,
// using relative pose and displacement, not gaze estimation or identity detection.
type Sample = { x: number; y: number; width: number; turn?: number; tilt?: number };
export type Target = { id: string; name: string; x: number; y: number };
type Result = { phase: 'calibrate' | 'ready' | 'hold' | 'locked' | 'trigger' | 'stop'; target?: Target };
const turnThreshold = 0.1;
const holdThreshold = 0.075;

export function headInput(targets: Target[], catching: boolean) {
  let origin: Sample | undefined, baseline: Sample | undefined;
  let samples = 0,
    since = 0,
    previous = -1;
  let candidate: Target | undefined;
  let stopped = false;
  const stop = (): Result => {
    stopped = true;
    return { phase: 'stop' };
  };
  return function sample(face: Sample | undefined, now: number): Result {
    if (
      stopped ||
      !face ||
      ![face.x, face.y, face.width, face.turn ?? 0, face.tilt ?? 0, now].every(Number.isFinite) ||
      face.width < 64 ||
      (previous >= 0 && (now <= previous || now - previous > 500))
    )
      return stop();
    previous = now;
    const rotationFrom = (ref: Sample) =>
      Math.hypot((ref.turn ?? 0) - (face.turn ?? 0), (ref.tilt ?? 0) - (face.tilt ?? 0));
    if (!origin || samples < 6) {
      if (
        !origin ||
        rotationFrom(origin) > 0.04 ||
        Math.hypot(origin.x - face.x, origin.y - face.y) > origin.width * 0.07 ||
        Math.abs(face.width - origin.width) > origin.width * 0.08
      ) {
        origin = face;
        samples = 0;
      }
      samples++;
      if (samples < 6) return { phase: 'calibrate' };
      if (catching) {
        baseline = origin;
        since = now;
      }
      return { phase: catching ? 'locked' : 'ready' };
    }
    if (baseline) {
      const delta = Math.hypot(baseline.x - face.x, baseline.y - face.y) / baseline.width;
      if (
        now - since > 3000 ||
        delta > 0.16 ||
        // Turning back to the camera also increases apparent face width.
        // Reject that change instead of treating it as a forward confirmation.
        rotationFrom(baseline) > 0.07 ||
        face.width < baseline.width * 0.86 ||
        face.width > baseline.width * 1.36
      )
        return stop();
      if (now - since >= 200 && face.width >= baseline.width * 1.13) {
        stopped = true;
        return { phase: 'trigger', target: candidate };
      }
      return { phase: 'locked', target: candidate };
    }
    // A deliberate turn can move the cheek midpoint opposite to the nose.
    // Prefer pose beyond its dead zone. Otherwise allow whole-head movement.
    // Both use the mirrored screen coordinates of the local preview.
    // A held turn may drift a little. A different target still needs a
    // full turn and its own uninterrupted hold.
    const rotation = rotationFrom(origin);
    const rotated = rotation >= turnThreshold || (!!candidate && rotation >= holdThreshold);
    const dx = rotated ? (origin.turn ?? 0) - (face.turn ?? 0) : origin.x - face.x,
      dy = rotated ? (face.tilt ?? 0) - (origin.tilt ?? 0) : face.y - origin.y;
    const distance = Math.hypot(dx, dy);
    const eligible = targets
      .filter((t) => Math.hypot(t.x, t.y) > 10)
      .map((t) => ({
        target: t,
        score: (t.x * dx + t.y * dy) / (Math.hypot(t.x, t.y) * (distance || 1)),
      }))
      .sort((a, b) => b.score - a.score);
    const [best, next] = eligible;
    if (
      (!rotated && distance < origin.width * 0.17) ||
      !best ||
      (rotated && rotation < turnThreshold && candidate !== best.target) ||
      best.score < 0.88 ||
      (next && best.score - next.score < 0.035)
    ) {
      candidate = undefined;
      return { phase: 'ready' };
    }
    if (candidate !== best.target) {
      candidate = best.target;
      since = now;
    }
    if (now - since < 600) return { phase: 'hold', target: candidate };
    stopped = true;
    return { phase: 'trigger', target: candidate };
  };
}
