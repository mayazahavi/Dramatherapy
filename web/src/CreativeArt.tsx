import { useLayoutEffect, useRef } from 'react';
import type { DrawStroke } from './director';
import { drawingKey, inkMatrices } from './inkGeometry';
export const catalog = {
  cloth: 'בד',
  crown: 'כתר',
  hat: 'כובע',
  wand: 'שרביט',
  balloon: 'בלון',
  star: 'כוכב',
  ball: 'כדור',
  scarf: 'צעיף',
  flower: 'פרח',
  bag: 'תיק',
  book: 'ספר',
  umbrella: 'מטרייה',
  heart: 'לב',
  cube: 'קופסה',
  seat: 'כיסא לתפאורה',
};
export type Kind = keyof typeof catalog;
export function PropArt({ kind, color }: { kind: string; color: string }) {
  return (
    <svg
      className="prop-art"
      data-kind={kind}
      viewBox="0 0 100 100"
      aria-hidden="true"
      fill={color}
      stroke="#38274f"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'stick' ? (
        <g transform="rotate(32 50 50)">
          <rect x="42" y="14" width="16" height="81" rx="8" fill="#b36b3b"/>
          <path d="M42 45h16v17H42z" fill="#50b5aa"/>
          <path d="M42 45l16 8-16 9" fill="none"/>
          <circle cx="50" cy="19" r="15" fill="#e5a64a"/>
          <path d="M43 16q3-6 9-5" stroke="white" strokeWidth="4" fill="none"/>
        </g>
      ) : kind === 'bag' ? (
        <g>
          <path d="M37 25V17Q37 8 49 8T62 17V25" strokeWidth="6" fill="none" />
          <rect x="14" y="24" width="72" height="64" rx="12" />
          <path d="M12 36Q12 21 22 21H78Q88 21 88 36V50Q50 72 12 50Z" />
          <path d="M24 31H52" stroke="white" strokeWidth="5" opacity=".55" />
          <rect x="43" y="53" width="14" height="17" rx="3" fill="#ffcf59" />
        </g>
      ) : kind === 'book' ? (
        <g transform="rotate(-13 50 50)">
          <path d="M14 15H83V73H22L14 81Z" />
          <path d="M17 71H83Q77 79 83 87H17Q9 79 17 71Z" fill="#fff3d7" />
          <path d="M26 16V70M17 82H75" fill="none" />
          <rect x="34" y="28" width="37" height="17" rx="3" fill="#fff3d7" />
          <path d="M41 36H64" />
          <path d="M54 78H66V93L60 88 54 93Z" fill="#e05a71" />
        </g>
      ) : kind === 'umbrella' ? (
        <g>
          <path d="M50 9V79C50 96 31 96 31 79" strokeWidth="6" fill="none" />
          <path d="M5 56C5 2 95 2 95 56Q85 47 73 56Q50 45 27 56Q16 47 5 56Z" />
          <path d="M27 56Q28 21 50 16Q71 21 73 56Q50 45 27 56Z" fill="#fff" fillOpacity=".4" />
        </g>
      ) : kind === 'seat' ? (
        <g>
          <path d="M20 54V15Q50 6 80 15V54ZM22 66V89H31V66ZM69 66V89H78V66Z" />
          <path d="M20 53H80L90 61V71H10V61Z" />
          <path d="M12 61H88M30 23H50" fill="none" stroke="#fff" opacity=".55" strokeWidth="4" />
        </g>
      ) : kind === 'heart' ? (
        <g>
          <path d="M50 90C34 76 7 57 7 33C7 9 35 5 50 25C65 5 93 9 93 33C93 57 66 76 50 90Z" />
          <path d="M18 34Q20 21 32 22" stroke="#fff" strokeWidth="6" opacity=".72" fill="none" />
        </g>
      ) : kind === 'cube' ? (
        <g>
          <path d="M50 6 90 26V73L50 94 10 73V26Z" />
          <path d="M10 26 50 6 90 26 50 47Z" fill="#fff" fillOpacity=".36" />
          <path d="M50 47 90 26V73L50 94Z" fill="#321949" fillOpacity=".2" />
          <path d="M21 43V64L37 73" fill="none" stroke="#fff" opacity=".55" strokeWidth="5" />
        </g>
      ) : kind === 'scarf' ? (
        <g>
          <path d="M27 27Q34 9 70 16Q85 25 76 42L67 44L87 74L66 86L49 53L44 86L20 82L31 41Z" />
          <path d="M25 20Q42 34 76 20L79 39Q47 54 21 37Z" />
          <path
            d="M28 28Q44 41 71 29M27 72L40 74M66 74L77 68"
            stroke="#fff"
            strokeWidth="5"
            opacity=".55"
            fill="none"
          />
          <path d="M25 83L23 90M32 85L30 92M39 86L38 94M71 84L75 90M77 81L81 87M83 77L87 83" />
        </g>
      ) : kind === 'נוצה' ? (
        <g>
          <path d="M22 77Q12 24 88 8L79 35 64 40 76 41Q58 77 22 77Z" />
          <path d="M11 91L71 27" fill="none" strokeWidth="5" />
        </g>
      ) : kind === 'מתנה' ? (
        <g>
          <path d="M13 43H86V89H13Z" fill="#ac80d3" />
          <path d="M9 31H91V49H9Z" fill="#d5acef" />
          <path d="M43 31H57V89H43Z" />
          <path d="M49 30C10 38 21-10 49 30C81-7 91 35 49 30Z" />
        </g>
      ) : kind === 'פרח' || kind === 'flower' ? (
        <g>
          <path
            d="M50 48V92M50 78Q34 54 15 64Q21 82 50 78ZM50 78Q64 53 84 58Q79 76 50 78Z"
            fill="#79bf82"
          />
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <ellipse
              key={a}
              transform={'rotate(' + a + ' 50 36)'}
              cx="50"
              cy="19"
              rx="12"
              ry="16"
              fill={kind === 'flower' ? color : '#ed819b'}
            />
          ))}
          <circle cx="50" cy="36" r="13" fill={kind === 'flower' ? '#ffdd71' : color} />
        </g>
      ) : kind === 'בועה' ? (
        <g>
          <circle
            cx="50"
            cy="50"
            r="43"
            fill={color}
            fillOpacity=".65"
            stroke="#fdfdff"
            strokeWidth="4"
          />
          <path d="M17 46Q22 21 46 18M73 75Q65 85 46 85" stroke="white" strokeWidth="8" fill="none" />
        </g>
      ) : kind === 'cloth' ? (
        <>
          <path d="M28 16Q49 32 70 14L91 74Q65 69 54 83T9 79Q25 47 28 16Z" />
          <path
            d="M32 26Q49 35 71 19L52 84 37 86 45 42 27 72Z"
            fill="#fff"
            opacity=".24"
            stroke="none"
          />
          <path d="m30 79 9-28m24-18 7 34" stroke="#372247" opacity=".34" fill="none" />
        </>
      ) : kind === 'crown' ? (
        <>
          <path d="M9 30 31 48 50 16 69 48 91 30 81 77Q50 70 19 77Z" />
          <path d="M19 66Q49 60 81 66L80 77Q51 72 20 77Z" fill="#ffcf59" />
          <path d="m50 37 7 10-7 10-7-10Z" fill="#fff1b1" />
          {[
            [9, 29],
            [50, 15],
            [91, 29],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="5" fill="#ffda67" />
          ))}
        </>
      ) : kind === 'hat' ? (
        <g transform="rotate(-9 50 50)">
          <ellipse cx="50" cy="71" rx="45" ry="10" />
          <path d="M25 68 18 23Q50 16 82 23L76 68Q49 77 25 68Z" />
          <path d="M24 55Q50 61 77 55L76 67Q48 74 25 67Z" fill="#ffc46c" />
          <path d="M31 30L34 48" stroke="#fff" opacity=".55" strokeWidth="5" />
        </g>
      ) : kind === 'wand' ? (
        <>
          <path d="M19 87 65 38" strokeWidth="9" />
          <path d="M19 87 65 38" stroke={color} strokeWidth="5" />
          <path d="M57 7 67 21 87 14 80 34 93 47 72 48 61 64 54 45 34 41 51 29Z" fill="#ffd869" />
          <path d="M22 20v17M14 28h16m48 38v14m-7-7h14" stroke={color} strokeWidth="4" />
        </>
      ) : kind === 'balloon' ? (
        <>
          <path d="M48 64Q59 74 48 80T48 95" fill="none" />
          <path d="M46 59 40 69 55 67 51 59Z" />
          <path d="M48 62C13 47 15 6 47 5S83 47 48 62Z" />
          <path d="M32 31Q33 18 43 16" stroke="#fff" opacity=".75" fill="none" strokeWidth="6" />
        </>
      ) : kind === 'חפץ דמיוני' ? (
        <g stroke="#573471" strokeWidth="2.8">
          <path
            d="M30 77C7 77 5 43 24 39C20 18 48 5 61 23C85 11 95 42 85 50C99 65 81 85 64 78Z"
            fill="#f9e6ff"
          />
          <path d="M34 67Q51 72 73 60" fill="none" stroke="#dfb4ee" strokeWidth="5" />
          <circle cx="21" cy="84" r="6" fill="#e5bdf8" />
          <path d="M50 21Q51 42 72 44Q51 46 50 66Q48 46 28 44Q48 42 50 21Z" fill={color} />
          <path d="M77 8V24M69 16H85" fill="none" stroke="#fff3ba" strokeWidth="5" />
        </g>
      ) : ['star', 'כוכב'].includes(kind) ? (
        <>
          <path d="m50 7 13 28 31 4-23 22 6 31-27-15-27 15 6-31L6 39l31-4Z" />
          <path d="M50 18v49L17 43l24-3Z" fill="#fff" stroke="none" opacity=".3" />
        </>
      ) : (
        <>
          <circle cx="50" cy="50" r="43" />
          <g stroke="#fff3cf" strokeWidth="7" fill="none">
            <path d="M14 30Q41 54 85 31M38 11Q57 49 37 90M51 49Q75 60 76 82" />
          </g>
          <ellipse
            cx="35"
            cy="24"
            rx="12"
            ry="6"
            transform="rotate(-28 35 24)"
            fill="white"
            opacity=".6"
            stroke="none"
          />
        </>
      )}
    </svg>
  );
}
export function Ink({ strokes, body = false }: { strokes: DrawStroke[]; body?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current,
      ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const W = c.width,
      H = c.height;
    ctx.clearRect(0, 0, W, H);
    // An eraser cuts through the author's layer only, even at intersections
    // with marks by other artists. One scratch canvas is reused for all layers.
    if (!strokes.some((line) => line.tool === 'eraser')) {
      paintLines(ctx, strokes, W, H);
      return;
    }
    const layer = document.createElement('canvas');
    layer.width = W;
    layer.height = H;
    const ink = layer.getContext('2d');
    if (!ink) return;
    for (const author of new Set(strokes.map((line) => line.author))) {
      ink.clearRect(0, 0, W, H);
      paintLines(
        ink,
        strokes.filter((line) => line.author === author),
        W,
        H,
      );
      ctx.drawImage(layer, 0, 0);
    }
  }, [strokes, body]);
  return (
    <canvas
      className="applied-drawing"
      ref={ref}
      width={body ? 420 : 900}
      height={body ? 480 : 490}
      aria-hidden="true"
    />
  );
}
function paintLines(ctx: CanvasRenderingContext2D, strokes: DrawStroke[], W: number, H: number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const transforms = inkMatrices(strokes, W, H);
  for (const stroke of strokes) {
    if (!stroke.points.length) continue;
    const matrix = transforms.get(drawingKey(stroke));
    ctx.save();
    if (matrix) ctx.transform(...matrix);
    const { tool, color, width, points } = stroke;
    const [a, b] = points[0],
      [z, t] = points[points.length - 1];
    const x = (a * W) / 100,
      y = (b * H) / 100,
      w = ((z - a) * W) / 100,
      h = ((t - b) * H) / 100;
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.lineWidth = (width * W) / 294;
    ctx.strokeStyle = color;
    ctx.beginPath();
    if (tool === 'oval')
      ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    else if (tool === 'rect') ctx.rect(x, y, w, h);
    else {
      ctx.moveTo(x, y);
      if (tool === 'line') ctx.lineTo(x + w, y + h);
      else {
        for (const [i, j] of points) ctx.lineTo((i * W) / 100, (j * H) / 100);
        ctx.lineTo(x + w + 0.01, y + h + 0.01);
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}
export function ChairArt() {
  return (
    <svg className="chair-art" viewBox="0 0 140 170" aria-hidden="true">
      <ellipse cx="71" cy="155" rx="61" ry="9" fill="#502948" opacity=".22" />
      <g stroke="#5e3545" strokeWidth="4" strokeLinejoin="round">
        <path d="m24 84 6 65h7l1-67m45 1 5 61h6l6-62" fill="#985b4e" />
        <path d="m38 99-5 56h8l10-56m62-6 8 60h-8L102 98" fill="#cf8866" />
        <path d="M23 91 13 23Q12 12 23 10L84 7Q96 7 96 21L101 84Z" fill="#cb8463" />
        <path d="M31 68 26 29Q25 22 33 21L77 19Q85 19 85 26L88 64Z" fill="#ffdb9c" />
        <path d="M23 86 99 82 125 95 125 103 42 111 23 98Z" fill="#bc7356" />
        <path
          d="M22 85Q20 79 30 77L91 74Q104 74 122 88Q130 96 118 98L47 104Q40 105 22 85Z"
          fill="#e5a486"
        />
        <path d="M36 80 92 77" stroke="#ffdec6" strokeWidth="3" />
      </g>
    </svg>
  );
}
