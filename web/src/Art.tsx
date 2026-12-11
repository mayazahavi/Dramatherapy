import type { Scene, Person } from './room';

export const colorSets = [
  ['#b0cbc6', '#466c6d'],
  ['#f2c6ac', '#945340'],
  ['#c9c5e7', '#60588a'],
  ['#e6d294', '#836725'],
  ['#acc9e3', '#3e6885'],
  ['#e2b7c6', '#91556a'],
  ['#c2d4a3', '#526d3e'],
  ['#e4c391', '#906037'],
  ['#e7c3e8', '#7d477f'],
  ['#b7daf1', '#386880'],
];
export function colorNumber(id: string, roster: Person[]) {
  return (
    Math.max(
      0,
      roster.findIndex((p) => p.id === id),
    ) % colorSets.length
  );
}
export function Mark() {
  return (
    <svg className="mark" aria-hidden="true" viewBox="0 0 112 88" width="48" height="38">
      <g strokeLinejoin="round" strokeLinecap="round">
        <g transform="rotate(15 75 43)">
          <path
            d="M49 10Q76 17 102 10V37Q101 64 76 73Q50 64 49 37Z"
            fill="#f3ac40"
            stroke="#fffcf0"
            strokeWidth="4"
          />
          <path d="M76 17Q88 17 99 13V37Q98 61 76 70Z" fill="#e78635" />
          <path
            d="M59 32q5 5 10 0m13 0q5 5 10 0M66 55q10-11 20 0"
            stroke="#fff9e6"
            fill="none"
            strokeWidth="4"
          />
        </g>
        <g transform="rotate(-15 36 46)">
          <path
            d="M7 14Q34 22 63 14V42Q62 70 35 80Q8 70 7 42Z"
            fill="#8861b7"
            stroke="#fffbf4"
            strokeWidth="4"
          />
          <path d="M35 20Q48 20 61 17V42Q59 69 35 77Z" fill="#603a8d" />
          <path
            d="M17 39q6-6 12 0m12 0q6-6 12 0M22 53Q35 74 48 53Q35 58 22 53Z"
            stroke="#fffaf2"
            fill="#fffaf2"
            strokeWidth="4"
          />
        </g>
      </g>
    </svg>
  );
}
export function RoomBrand() {
  return (
    <div className="dt-brand" dir="ltr">
      <Mark />
      <span>
        <b>Drama</b>therapy
      </span>
    </div>
  );
}
const paths = {
  hand: 'M7 13V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-7a1.5 1.5 0 0 1 3 0v8-5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-12 5l-5-6a1.7 1.7 0 0 1 2.5-2.3L7 14Z',
  people:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8.5 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 1a4 4 0 0 1 0 7.5m1 3A5 5 0 0 1 22 20v1',
  tools: 'M3 4h18v15H3ZM3 5q8 5 0 12m18-12q-8 5 0 12M5 5q7 8 14 0M1 21h22',
  picture: 'M3 4h18v16H3ZM4 17l5-5 3 3 4-5 5 6M9 8a1 1 0 1 0 0 .01Z',
  guide: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14',
  panel: 'M3 4h18v16H3Zm11 0v16M6 9l3 3-3 3',
  pencil: 'm4 16 12-12 4 4-12 12-5 1 1-5ZM14 6l4 4M4 16l4 4',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  expand: 'M14 4h6v6M20 4 10 14M11 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-6',
  left: 'M21 12H4m7-7-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  camera: 'M3 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm12 4 7-4v12l-7-4',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v3m-4 0h8',
  exit: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l13-8Z',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  lock: 'M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1Zm2 0V7a4 4 0 0 1 8 0v3m-4 4v2',
  close: 'M6 6l12 12M6 18 18 6',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export const sceneNames: Record<Scene, string> = {
  studio: 'במה פתוחה',
  classroom: 'כיתה',
  garden: 'גן',
  home: 'בית',
};
