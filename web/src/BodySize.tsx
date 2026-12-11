import type { Person } from './room';
import type { Send } from './RoomKit';

const sizes = [0.75, 1, 1.25, 1.5];
const descriptions = ['קטן', 'רגיל', 'גדול', 'גדול מאוד'];

export function bodyDescription(value: number) {
  return descriptions[sizes.indexOf(value)];
}

export function BodySize({ person, send }: { person: Person; send: Send }) {
  const index = sizes.indexOf(person.size);
  const change = (value: number) => send({ op: 'size', id: person.id, value });
  return (
    <div className="dt-stack" role="group" aria-label={'גודל הדמות של ' + person.name}>
      <div className="body-size" data-size={person.size} dir="ltr">
        <button aria-label="הקטנת הגוף" disabled={index <= 0} onClick={() => change(sizes[index - 1])}>
          −
        </button>
        <output dir="rtl">{bodyDescription(person.size)}</output>
        <button
          aria-label="הגדלת הגוף"
          disabled={index === sizes.length - 1}
          onClick={() => change(sizes[index + 1])}
        >
          +
        </button>
      </div>
      <button disabled={person.size === 1} onClick={() => change(1)}>
        חזרה לגודל רגיל
      </button>
    </div>
  );
}
