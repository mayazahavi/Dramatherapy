/// <reference types="vite/client" />
import { useLayoutEffect, useState } from 'react';
import { headInput, type Target } from './headInput';

type Detector = new (opts: { fastMode: boolean; maxDetectedFaces: number }) => {
  detect(video: HTMLVideoElement): Promise<{ boundingBox: DOMRectReadOnly }[]>;
};
type Props = {
  local: () => HTMLVideoElement | null;
  targets: Target[];
  catching: boolean;
  commit: (id?: string) => void;
};

// Non-demo trials must be deliberately enabled on a local development server.
export const allowAdultTrial = import.meta.env.DEV && import.meta.env.VITE_STAGE_GESTURES === '1';
const fallback = 'אפשר להמשיך בלחיצה או במקלדת.';
const unavailable = 'הניסוי לא זמין בדפדפן הזה. ' + fallback;

// StudioStage remounts this component for any new turn or change of layout,
// eligible recipients or permissions. All input stays in this effect.
export function HeadControl({ local, targets, catching, commit }: Props) {
  const [state, set] = useState<'idle' | 'intro' | 'active' | 'stopped'>('idle');
  const [hint, show] = useState('');
  const Detector = (window as Window & { FaceDetector?: Detector }).FaceDetector;
  useLayoutEffect(() => {
    if (state !== 'active') return;
    let timer = 0,
      closed = false;
    const stop = (reason = fallback) => {
      if (closed) return;
      closed = true;
      show(reason);
      set('stopped');
    };
    const video = local();
    const source = video?.srcObject;
    if (!Detector || !video || !(source instanceof MediaStream)) {
      stop(Detector ? 'אין מצלמה פעילה. ' + fallback : unavailable);
      return;
    }
    let detector: InstanceType<Detector>;
    try {
      detector = new Detector({ fastMode: true, maxDetectedFaces: 2 });
    } catch {
      stop(unavailable);
      return;
    }
    const live = () =>
      !closed &&
      !document.hidden &&
      video === local() &&
      video.srcObject === source &&
      !video.paused &&
      video.readyState >= 2 &&
      source.getVideoTracks().some((t) => t.enabled && !t.muted && t.readyState === 'live');
    const read = headInput(targets, catching);
    const tick = async () => {
      if (!live()) return stop();
      try {
        const faces = await detector.detect(video);
        if (!live()) return stop();
        if (faces.length !== 1) return stop('נדרשות פנים ברורות של אדם אחד. ' + fallback);
        const b = faces[0].boundingBox;
        const result = read(
          { x: b.x + b.width / 2, y: b.y + b.height / 2, width: b.width },
          performance.now(),
        );
        const name = result.target?.name ?? '';
        if (result.phase === 'stop') return stop();
        if (result.phase === 'trigger') {
          closed = true;
          set('idle');
          commit(result.target?.id);
          return;
        }
        show(
          {
            calibrate: 'לכיול, נשארים לרגע במרכז התמונה',
            ready: 'זזים מעט לכיוון הדמות הרצויה',
            hold: 'נשארים רגע בכיוון של ' + name,
            locked: (catching ? 'לתפיסה' : 'לבחירה של ' + name) + ', מתקרבים מעט למצלמה',
          }[result.phase],
        );
        timer = window.setTimeout(tick, 100);
      } catch {
        stop(unavailable);
      }
    };
    const cancel = () => stop();
    const timeout = window.setTimeout(cancel, 15000);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', cancel);
    void tick();
    return () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', cancel);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', cancel);
    };
  }, [state]);
  return (
    <div className="head-trial">
      {state === 'idle' ? (
        <button onClick={() => set('intro')}>ניסוי תנועת ראש</button>
      ) : (
        <>
          {state === 'intro' ? (
            <>
              <strong>ניסוי למבוגרים מתנדבים בלבד</strong>
              {!Detector ? (
                <span>{unavailable}</span>
              ) : !local() ? (
                <span>נדרשת מצלמה פעילה. {fallback}</span>
              ) : (
                <>
                  <span>
                    לפעולה אחת נבדוק את מיקום הראש במצלמה הפעילה. העיבוד מקומי ונתוני התנועה אינם נשמרים.
                    הניסוי יכול לטעות.
                  </span>
                  <button
                    onClick={() => {
                      show('מתחילים כיול');
                      set('active');
                    }}
                  >
                    הסכמה והתחלת כיול
                  </button>
                </>
              )}
            </>
          ) : (
            <span role="status">{hint}</span>
          )}
          <button onClick={() => set('idle')}>
            {state === 'active' ? 'ביטול הניסוי' : 'חזרה ללחיצה'}
          </button>
        </>
      )}
    </div>
  );
}
