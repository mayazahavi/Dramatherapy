// The shared circle follows roster order. Keep facilitators available for
// manual passes, but only include eligible children in the automatic round.
export function nextBallRecipient(
  people: readonly { id: string; online: boolean; isHost: boolean }[],
  holder: string,
  eligible: (id: string) => boolean,
) {
  const start = people.findIndex(p => p.id === holder);
  for (let offset = 1; offset <= people.length; offset++) {
    const p = people[(start + offset) % people.length];
    if (p.id !== holder && !p.isHost && p.online && eligible(p.id)) return p.id;
  }
  return '';
}
