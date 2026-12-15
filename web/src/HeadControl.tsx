/// <reference types="vite/client" />
import { useLayoutEffect, useState } from 'react';
import { headInput, type Target } from './headInput';

import { pinchInput } from './pinchInput';
import { loadHeadVision } from './headVision';
import './headTrial.css';
type Props = {
  local: () => HTMLVideoElement | null;
  targets: Target[];
  catching: boolean;
  allowPinch: boolean;
  commit: (id?: string) => void;
};

// Non-demo trials must be deliberately enabled on a local development server.
export const allowAdultTrial = import.meta.env.DEV && import.meta.env.VITE_STAGE_GESTURES === '1';
const fallback = 'אפשר להמשיך בלחיצה או במקלדת.';
const unavailable = 'הניסוי לא זמין בדפדפן הזה. ' + fallback;
const missing = 'מודל התנועה המקומי לא נטען. במחשב שמריץ את ההדגמה, הריצו בתיקיית הפרויקט';

// StudioStage remounts this component for any new turn or change of layout,
// eligible recipients or permissions. All input stays in this effect.
export function HeadControl({ local, targets, catching, allowPinch, commit }: Props) {
  const [state, set] = useState<'idle' | 'intro' | 'active' | 'stopped' | 'missing'>('idle');
  const [hand, setHand] = useState(false);
  const [hint, show] = useState('');
  const available = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(location.hostname);
  useLayoutEffect(() => {
    if (state !== 'active') return;
    let timer = 0,
      closed = false;
    const stop = (reason = fallback, next: 'stopped' | 'missing' = 'stopped') => {
      if (closed) return;
      closed = true;
      show(reason);
      set(next);
    };
    const video = local();
    const source = video?.srcObject;
    if (!video || !(source instanceof MediaStream)) {
      stop('אין מצלמה פעילה. ' + fallback);
      return;
    }
    let detector: Awaited<ReturnType<typeof loadHeadVision>> | undefined;
    let lastFrame = -1;
    const live = () =>
      !closed &&
      !document.hidden &&
      video === local() &&
      video.srcObject === source &&
      !video.paused &&
      video.readyState >= 2 &&
      source.getVideoTracks().some((t) => t.enabled && !t.muted && t.readyState === 'live');
    const pinch = pinchInput(targets);
    const read = headInput(targets, catching);
    const tick = () => {
      if (!live()) return stop();
      try {
        if (lastFrame === video.currentTime) {
          timer = window.setTimeout(tick, 100);
          return;
        }
        lastFrame = video.currentTime;
        const face = detector?.detect(video);
        if (!live()) return stop();
        if (!face) return stop((hand ? 'מראים יד אחת בלבד. ' : 'נדרשות פנים ברורות של אדם אחד מול המצלמה. ') + fallback);
        const result = Array.isArray(face) ? pinch(face, performance.now()) : read(face, performance.now());
        const name = result.target?.name ?? '';
        if (result.phase === 'stop') return stop('המסירה נעצרה. ' + fallback);
        if (result.phase === 'trigger') {
          closed = true;
          set('idle');
          commit(result.target?.id);
          return;
        }
        show(
          {
            calibrate: 'לכיול, נשארים לרגע במרכז התמונה',
            grip: 'מזיזים את היד לכיוון הדמות כשהאצבעות צמודות',
            ready: hand ? 'מראים כף יד פתוחה ואז מצמידים אגודל ואצבע' : 'מפנים את הראש או זזים מעט לכיוון הדמות הרצויה',
            hold: hand ? 'למסירה אל ' + name + ' פותחים את האצבעות' : 'נשארים רגע בכיוון של ' + name,
            locked: 'לתפיסה, מתקרבים מעט למצלמה',
          }[result.phase],
        );
        timer = window.setTimeout(tick, 100);
      } catch {
        stop(unavailable);
      }
    };
    const cancel = () => stop();
    let timeout = window.setTimeout(() => stop(missing, 'missing'), 15000);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', cancel);
    void loadHeadVision(hand)
      .then((loaded) => {
        if (closed) return loaded.close();
        clearTimeout(timeout);
        timeout = window.setTimeout(() => stop('הזמן לניסיון הסתיים. ' + fallback), 15000);
        detector = loaded;
        tick();
      })
      .catch(() => stop(missing, 'missing'));
    return () => {
      closed = true;
      detector?.close();
      clearTimeout(timer);
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', cancel);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', cancel);
    };
  }, [state, hand]);
  if (!available) return null;
  return (
    <div className="head-trial" data-trial={state}>
      {state === 'idle' ? (
        <button
          onClick={() => {
            setHand(false);
            if (import.meta.env.VITE_HEAD_ASSETS === '0') {
              show(missing);
              set('missing');
            } else set('intro');
          }}
        >
          ניסוי תנועת ראש
        </button>
      ) : (
        <>
          {state === 'intro' ? (
            <>
              <strong>ניסוי למבוגרים מתנדבים בלבד</strong>
              {!local() ? (
                <span>נדרשת מצלמה פעילה. {fallback}</span>
              ) : (
                <>
                  {allowPinch && !catching && (
                    <button aria-pressed={hand} onClick={() => setHand(!hand)}>
                      {hand ? 'חזרה לתנועת ראש' : 'ניסוי צביטה ביד'}
                    </button>
                  )}
                  <span>
                    {hand ? 'מצמידים אגודל ואצבע, מזיזים את היד לכיוון הדמות ופותחים את האצבעות למסירה.' :
                      catching ? 'לתפיסה מתקרבים אחרי הכיול.' :
                        'מפנים את הראש לכיוון הדמות ומחזיקים לרגע. למסירה למעלה או למטה מרימים או מורידים מעט את הסנטר.'}
                    {' '}העיבוד במצלמה הפעילה מקומי לפעולה אחת. נתוני התנועה אינם נשמרים.
                  </span>
                  <button
                    onClick={() => {
                      show('טוענים את מודל התנועה המקומי');
                      set('active');
                    }}
                  >
                    הסכמה והתחלת כיול
                  </button>
                </>
              )}
            </>
          ) : state === 'missing' ? (
            <span role="alert">
              {hint} <code dir="ltr">node scripts/setup-head.mjs</code> והפעילו מחדש את השרת. {fallback}
            </span>
          ) : (
            <span role="status">{hint}</span>
          )}
          <button onClick={() => set('idle')}>{state === 'active' ? 'ביטול הניסוי' : 'חזרה ללחיצה'}</button>
        </>
      )}
    </div>
  );
}
