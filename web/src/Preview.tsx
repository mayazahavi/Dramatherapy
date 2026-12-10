import { useState } from 'react';
import { Stage } from './StudioStage';
import { Icon } from './Art';
import type { Person } from './room';
const guests = ['שקד', 'אור', 'גל', 'נועם', 'טל', 'יובל'];
export default function Preview() {
  const [pair, setPair] = useState(false);
  const people: Person[] = guests.map((name, i) => ({
    id: String(i),
    name,
    isHost: i === 0,
    isCoHost: false,
    online: true,
    supervising: i === 0,
    mediaLost: false,
    stage: pair && (i === 1 || i === 2),
    role: pair ? (i === 1 ? 'מורה' : i === 2 ? 'תלמיד' : '') : '',
    size: 1,
    simulated: true,
  }));
  return (
    <div className="preview-area">
      <div className="preview-top">
        <span>תצוגה מקדימה</span>
        <div role="group" aria-label="סידור הבמה">
          <button aria-pressed={!pair} onClick={() => setPair(false)}>
            מעגל
          </button>
          <button aria-pressed={pair} onClick={() => setPair(true)}>
            תרגיל בזוג
          </button>
        </div>
      </div>
      <Stage
        people={people}
        scene={pair ? 'garden' : 'studio'}
        preview
        video={() => null}
        center={
          <button className="stage-add" onClick={() => setPair(true)}>
            <Icon name="plus" />
            הצגת תרגיל
          </button>
        }
      />
      <p className="preview-caption">
        {pair ? 'שתי דמויות בתרגיל, שאר הקבוצה צופה מהקהל.' : 'כל הקבוצה במעגל, עם מקום פנוי במרכז.'}
      </p>
    </div>
  );
}
