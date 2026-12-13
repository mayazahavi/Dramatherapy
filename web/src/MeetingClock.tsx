import { useEffect, useRef, useState } from 'react';
import { Glyph } from './Glyph';
import { Icon } from './Art';
import { formatElapsed, meetingTime } from './meetingTime';

type Props = {
  start: number | null;
  duration: number;
  onReminder: (message: string) => void;
};

export function MeetingClock({ start, duration, onReminder }: Props) {
  const [now, setNow] = useState(Date.now);
  const [visible, show] = useState<number | null>(null);
  const announced = useRef(new Set<number>());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const { elapsed, remaining, warning } = meetingTime(start, duration, now);
  const over = remaining !== null && remaining <= 0;
  useEffect(() => {
    if (!warning || announced.current.has(warning)) return;
    announced.current.add(warning);
    show(warning);
    onReminder('תזכורת של ' + warning + ' דקות לפני הסיום המתוכנן');
  }, [warning, onReminder]);
  useEffect(() => {
    if (visible === null) return;
    const timer = setTimeout(() => show(null), 20000);
    return () => clearTimeout(timer);
  }, [visible]);

  return (
    <>
      <span className="dt-time" data-over={over}
        title={duration ? 'משך מתוכנן ' + duration + ' דקות. המפגש מסתיים ידנית.' : 'זמן מתחילת המפגש'}>
        <Glyph name="clock" />
        <span className="dt-time-values">
          <bdi dir="ltr">{formatElapsed(elapsed)}</bdi>
          {remaining !== null && (
            <small>{over ? 'מעבר לזמן' : remaining <= 60 ? 'דקה אחרונה' : 'נותרו ' + Math.ceil(remaining / 60) + ' דק׳'}</small>
          )}
        </span>
      </span>
      {visible && visible === warning && (
        <div className="dt-time-notice" key={visible}>
          <Glyph name="clock" />
          <span role="status" aria-atomic="true">נותרו {visible} דקות לסיום המתוכנן</span>
          <button type="button" aria-label="סגירת תזכורת הזמן" onClick={() => show(null)}>
            <Icon name="close" />
          </button>
        </div>
      )}
    </>
  );
}
