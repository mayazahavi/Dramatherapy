const marks = {
  masks:
    'M2 5q5 2 11-1v7q0 6-5 8-6-2-6-8ZM5 9h1m3 0h1m-5 4q2 3 5 0m5-6q3 2 7 1l-1 7q-1 5-7 6l-2-2m4-8h.5m2 1h.5m-5 4q2-2 4 0',
  crown: 'M3 7l5 4 4-7 4 7 5-4-2 10H5ZM6 20h12',
  edit: 'M3 21l5-1L21 7l-4-4L4 16ZM14 6l4 4',
  more: 'M5 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2a1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2a1 1 0 1 0 0-2',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 3',
  bell: 'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3Zm5 10q2 3 4 0M12 2v1',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4',
  gear: 'm9 3 1-1h4l1 3 3 1 3 1 1 4-2 2v2l1 3-3 3-3-1-3 2-4-1-1-3-4-1-1-4 2-2-1-4 3-2 3 1ZM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  move: 'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4',
  shield: 'M12 2 3 6v6q0 6 9 10 9-4 9-10V6ZM8 12l3 3 5-6',
  kit: 'M3 7h18v14H3ZM8 7V4h8v3M3 12q9 4 18 0M12 12v4',
  chair: 'M6 13V5q6-4 12 0v8M4 13h16v4H4ZM6 17v5m12-5v5',
  pulse: 'M12 21 3 12Q-2 2 8 3l4 3 4-3q10-1 5 9ZM3 12h5l2-3 3 6 2-3h6',
  down: 'm6 9 6 6 6-6',
  screen: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  chat: 'M3 4h18v13H10l-5 4v-4H3ZM7 9h10M7 13h6',
  flag: 'M5 22V3q4-2 7 0t8 0v11q-4 2-8 0t-7 0',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
};
export function Glyph({ name }: { name: keyof typeof marks }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden
    >
      <path d={marks[name]} />
    </svg>
  );
}
