import { useState } from 'react';
import { Ink } from './CreativeArt';
import { direct, type Director } from './director';
import type { useRoom } from './room';

type Props = {
  host: boolean;
  offer: Director['artOffers'][number];
  send: ReturnType<typeof useRoom>['command'];
};

export function CreativeOffer({ host, offer, send }: Props) {
  const [group, select] = useState('');
  const { id, strokes, mayPublish } = offer;
  const groups = [...new Set(strokes.map((line) => line.group ?? 'legacy'))];
  const selected = group ? strokes.filter((line) => (line.group ?? 'legacy') === group) : strokes;
  return (
    <div className="creation-offer">
      <strong>{mayPublish ? 'ציור שאפשר לשלב בבמה' : 'לעיני צוות ההנחיה בלבד'}</strong>
      {host && mayPublish && groups.length > 1 && (
        <label>
          מה לשלב בבמה?
          <select value={group} onChange={(event) => select(event.target.value)}>
            <option value="">כל הטיוטה</option>
            {groups.map((key, index) => (
              <option key={key} value={key}>
                ציור {index + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="creation-preview">
        <Ink strokes={selected} />
      </div>
      <div className="creation-row">
        {host && mayPublish && (
          <button onClick={() => void send(direct('acceptInk', { id, group: group || undefined }))}>
            שילוב בבמה
          </button>
        )}
        <button onClick={() => void send(direct('dismissInk', { id }))}>
          {host ? 'סגירה' : 'ביטול שיתוף'}
        </button>
      </div>
    </div>
  );
}
