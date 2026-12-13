export const reminders = [10, 5] as const;

// Use the same wall clock as the elapsed time, including pauses. A short
// session should not announce a threshold that preceded the actual start.
export function meetingTime(start: number | null, duration: number, now: number) {
  const elapsed = start === null ? 0 : Math.max(0, Math.floor((now - start) / 1000));
  const remaining = start !== null && duration > 0 ? duration * 60 - elapsed : null;
  const minutes = remaining === null ? null : Math.ceil(remaining / 60);
  const warning = reminders.find(n => duration > n && minutes === n);
  return { elapsed, remaining, warning };
}

export function formatElapsed(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(x => String(x).padStart(2, '0'))
    .join(':');
}
