// One opt-in, one action. These provisional thresholds are for adult trials,
// using local head displacement, not gaze estimation or identity detection.
type Sample = { x: number; y: number; width: number };
export type Target = { id: string; name: string; x: number; y: number };
type Result = { phase: 'calibrate' | 'ready' | 'hold' | 'locked' | 'trigger' | 'stop'; target?: Target };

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
      ![face.x, face.y, face.width, now].every(Number.isFinite) ||
      face.width < 64 ||
      (previous >= 0 && (now <= previous || now - previous > 500))
    )
      return stop();
    previous = now;
    if (!origin || samples < 6) {
      if (
        !origin ||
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
    // The local preview is mirrored. Compare to visible screen positions.
    const dx = origin.x - face.x,
      dy = face.y - origin.y;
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
      distance < origin.width * 0.17 ||
      !best ||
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
    baseline = face;
    since = now;
    return { phase: 'locked', target: candidate };
  };
}
