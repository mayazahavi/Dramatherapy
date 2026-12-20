/// <reference types="vite/client" />
import { useLayoutEffect, useState } from 'react';
import { aimAt, headInput, type Target } from './headInput';

import { pinchInput } from './pinchInput';
import { loadHeadVision, gestureEnvironment, hostedTrial } from './headVision';
import './headTrial.css';
type Props = {
  local: () => HTMLVideoElement | null;
  targets: Target[];
  catching: boolean;
  ball: boolean;
  suggesting: boolean;
  commit: (id?: string) => void;
};
type Approval = {
  track: MediaStreamTrack;
  hand: boolean;
  model: ReturnType<typeof loadHeadVision>;
};

// The team trial still requires active camera and individual consent.
export const allowAdultTrial = hostedTrial || (import.meta.env.DEV && import.meta.env.VITE_STAGE_GESTURES === '1');
const fallback = 'אפשר להמשיך בלחיצה או במקלדת.';
const unavailable = 'הניסוי לא זמין בדפדפן הזה. ' + fallback;
const missing = 'מודל התנועה המקומי לא נטען. במחשב שמריץ את ההדגמה, הריצו בתיקיית הפרויקט';

// Consent belongs to one ball activity and one camera. A waiting participant
// can load the model before the four-second catch window. No frames are
// processed while waiting and a grip never carries across turns.
export function HeadControl({ turnKey, ...props }: Props & { turnKey: string }) {
  const [approval, consent] = useState<Approval | null>(null);
  const camera = approval?.track;
  useLayoutEffect(() => {
    if (!approval) return;
    return () => { void approval.model.then(model => model.close(), () => {}); };
  }, [approval]);
  useLayoutEffect(() => {
    if (!camera) return;
    const revoke = () => consent(null);
    window.addEventListener('blur', revoke);
    document.addEventListener('visibilitychange', revoke);
    camera.addEventListener('ended', revoke);
    camera.addEventListener('mute', revoke);
    const timer = window.setInterval(() => {
      const stream = props.local()?.srcObject;
      if (!camera.enabled || camera.readyState !== 'live' ||
          !(stream instanceof MediaStream) || !stream.getVideoTracks().includes(camera)) revoke();
    }, 300);
    return () => {
      clearInterval(timer);
      window.removeEventListener('blur', revoke);
      document.removeEventListener('visibilitychange', revoke);
      camera.removeEventListener('ended', revoke);
      camera.removeEventListener('mute', revoke);
    };
  }, [camera]);
  return <GestureTurn key={turnKey} {...props} approval={approval} consent={consent} />;
}

function GestureTurn({ local, targets, catching, ball, suggesting, commit, approval, consent }: Props & {
  approval: Approval | null;
  consent: (t: Approval | null) => void;
}) {
  const waiting = !catching && !targets.length;
  const [state, set] = useState<'idle' | 'intro' | 'active' | 'stopped' | 'missing'>(approval ? 'active' : 'idle');
  const [aimedId, aim] = useState<string>();
  useLayoutEffect(() => {
    if (state !== 'active' || !aimedId) return;
    const stage = local()?.closest('.shared-studio');
    const actor = stage?.querySelector<HTMLElement>('.studio-person[data-id="' + CSS.escape(aimedId) + '"]');
    if (!actor) return;
    actor.dataset.gestureTarget = '';
    return () => { delete actor.dataset.gestureTarget; };
  }, [state, aimedId]);
  const [hand, setHand] = useState(approval?.hand ?? false);
  const [hint, show] = useState('');
  const available = gestureEnvironment;
  useLayoutEffect(() => {
    if (state !== 'active') return;
    if (ball && !approval) {
      set('idle');
      return;
    }
    if (waiting) return;
    let timer = 0,
      closed = false;
    const stop = (reason = fallback, next: 'stopped' | 'missing' = 'stopped') => {
      if (closed) return;
      closed = true;
      consent(null);
      show(reason);
      set(next);
    };
    const video = local();
    const source = video?.srcObject;
    if (!video || !(source instanceof MediaStream)) {
      stop('אין מצלמה פעילה. ' + fallback);
      return;
    }
    const track = source.getVideoTracks()[0];
    const face = video.closest<HTMLElement>('.face');
    if (!track || (approval && approval.track !== track)) {
      stop();
      return;
    }
    if (hand) {
      // Reveal the camera's full field at its existing position rather than
      // adding a second video in the middle of the playing area.
      if (face) {
        const rect = face.getBoundingClientRect();
        const center = rect.x + rect.width / 2;
        const stage = face.closest('.shared-studio');
        if (stage) {
          const bounds = stage.getBoundingClientRect();
          let room = Math.min(center - bounds.left, bounds.right - center);
          for (const other of stage.querySelectorAll('.studio-person .face')) {
            if (other === face) continue;
            const box = other.getBoundingClientRect();
            if (box.top < rect.bottom && box.bottom > rect.top)
              room = Math.min(room, Math.abs(box.x + box.width / 2 - center) - box.width / 2);
          }
          face.style.setProperty('--hand-space', Math.max(rect.width, 2 * (room - 6)) + 'px');
        }
        face.dataset.handPreview = '';
      }
    }
    let detector: Awaited<ReturnType<typeof loadHeadVision>> | undefined;
    let lastFrame = -1;
    const live = () =>
      !closed &&
      !document.hidden &&
      track.enabled && !track.muted && track.readyState === 'live' &&
      video === local() &&
      video.srcObject === source &&
      !video.paused &&
      video.readyState >= 2 &&
      source.getVideoTracks().some((t) => t.enabled && !t.muted && t.readyState === 'live');
    const direction = aimAt(targets);
    let pinch = pinchInput(direction, catching);
    let read = headInput(targets, catching);
    const tick = () => {
      if (!live()) return stop();
      try {
        if (lastFrame === video.currentTime) {
          // Retry sooner on a duplicate camera frame without processing it twice.
          timer = window.setTimeout(tick, hand ? 20 : 100);
          return;
        }
        lastFrame = video.currentTime;
        const face = detector?.detect(video);
        if (!live()) return stop();
        if (!face) {
          // Loss, occlusion or multiple people cancel the candidate, not
          // the whole activity. Always recalibrate from scratch.
          pinch = pinchInput(direction, catching);
          read = headInput(targets, catching);
          aim(undefined);
          show(hand ? 'מראים יד אחת פתוחה כדי להתחיל מחדש' : 'נדרשות פנים ברורות של אדם אחד מול המצלמה.');
          timer = window.setTimeout(tick, 100);
          return;
        }
        const result = Array.isArray(face) ? pinch(face, performance.now()) : read(face, performance.now());
        aim(result.target?.id);
        const name = result.target?.name ?? '';
        if (result.phase === 'stop') {
          pinch = pinchInput(direction, catching);
          read = headInput(targets, catching);
          show(hand ? 'ננסה שוב עם יד פתוחה' : 'חוזרים למרכז התמונה לכיול מחדש');
          timer = window.setTimeout(tick, 100);
          return;
        }
        if (result.phase === 'trigger') {
          closed = true;
          set('idle');
          commit(result.target?.id);
          return;
        }
        show(
          {
            calibrate: 'לכיול, נשארים לרגע במרכז התמונה',
            grip: catching ? 'מחזיקים לרגע את הצביטה' : 'מזיזים את היד לכיוון הדמות כשהאצבעות צמודות',
            ready: hand ? (catching ? 'לתפיסה מראים כף יד פתוחה ומצמידים אגודל ואצבע' :
              Array.isArray(face) && face.length ? 'כף יד פתוחה בצד הגוף. מצמידים אגודל ואצבע' : 'מראים כף יד פתוחה לצד הפנים') :
              'מפנים את הראש או זזים מעט לכיוון הדמות הרצויה',
            hold: hand ? (suggesting ? 'להצעת התור ל' : 'למסירה אל ') + name + ' פותחים את האצבעות' :
              'נשארים רגע בכיוון של ' + name,
            locked: 'לתפיסה, מתקרבים מעט למצלמה',
          }[result.phase],
        );
        timer = window.setTimeout(tick, hand ? 60 : 100);
      } catch {
        stop(unavailable);
      }
    };
    const cancel = () => stop();
    let timeout = window.setTimeout(() => stop(missing, 'missing'), hostedTrial ? 60000 : 15000);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', cancel);
    void (approval?.model ?? loadHeadVision(hand))
      .then((loaded) => {
        if (closed) {
          if (!approval) loaded.close();
          return;
        }
        clearTimeout(timeout);
        if (!ball) timeout = window.setTimeout(() => stop('הזמן לניסיון הסתיים. ' + fallback), 15000);
        detector = loaded;
        tick();
      })
      .catch(() => stop(missing, 'missing'));
    return () => {
      closed = true;
      if (hand && face) {
        delete face.dataset.handPreview;
        face.style.removeProperty('--hand-space');
      }
      if (!approval) detector?.close();
      clearTimeout(timer);
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', cancel);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', cancel);
    };
  }, [state, hand, approval]);

  if (!available) return null;
  const begin = (useHand: boolean) => {
    setHand(useHand);
    if (import.meta.env.VITE_HEAD_ASSETS === '0') {
      show(missing);
      set('missing');
    } else set('intro');
  };
  if (state === 'active' && waiting && approval)
    return <div className="head-trial" data-trial="idle">
      <button onClick={() => consent(null)}>{hand ? 'צביטה' : 'תנועת ראש'} בתור הבא · ביטול</button>
    </div>;
  return (
    <div className="head-trial" data-trial={state}>
      {state === 'idle' ? (
        <>
          <button onClick={() => begin(false)}>ניסוי תנועת ראש</button>
          <button onClick={() => begin(true)}>ניסוי צביטה ביד</button>
        </>
      ) : (
        <>
          {state === 'intro' ? (
            <>
              <strong>ניסוי למבוגרים מתנדבים בלבד</strong>
              {!local() ? (
                <span>נדרשת מצלמה פעילה. {fallback}</span>
              ) : (
                <>
                  <button onClick={() => setHand(!hand)}>
                    {hand ? 'חזרה לתנועת ראש' : 'ניסוי צביטה ביד'}
                  </button>
                  <span>
                    {suggesting && 'המטפלת תקבל את ההצעה שלך ותחליט למי יעבור התור. '}
                    {hand ? 'מראים כף יד פתוחה בצד הגוף, ימין או שמאל. לתפיסה מצמידים אגודל ואצבע. לבחירה צובטים מחדש, מזיזים מעט לכיוון הדמות ופותחים כשהשם שלה מופיע.' :
                      catching ? 'לתפיסה מתקרבים אחרי הכיול.' :
                        'מפנים את הראש לכיוון הדמות ומחזיקים לרגע. למסירה למעלה או למטה מרימים או מורידים מעט את הסנטר.'}
                    {' '}{ball ? 'האישור לתורות שלך במשחק הכדור הנוכחי בלבד. אפשר לעצור בכל רגע.' : 'האישור לפעולה אחת.'}
                    {' '}העיבוד מקומי ונתוני התנועה אינם נשמרים.
                  </span>
                  <button
                    onClick={() => {
                      if (ball) {
                        const source = local()?.srcObject;
                        const track = source instanceof MediaStream && source.getVideoTracks()[0];
                        if (!track || !track.enabled || track.muted || track.readyState !== 'live') {
                          show('אין מצלמה פעילה. ' + fallback);
                          set('stopped');
                          return;
                        }
                        const model = loadHeadVision(hand);
                        // An early failure must be handled even while waiting.
                        void model.catch(() => {});
                        consent({ track, hand, model });
                      }
                      aim(undefined);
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
              {hostedTrial ? 'מודל התנועה לא נטען. בדקו את החיבור ונסו שוב.' :
                <>{hint} <code dir="ltr">node scripts/setup-head.mjs</code> והפעילו מחדש את השרת.</>} {fallback}
            </span>
          ) : (
            <span role="status">{hint}</span>
          )}
          <button onClick={() => { consent(null); set('idle'); }}>{state === 'active' ? 'ביטול הניסוי' : 'חזרה ללחיצה'}</button>
        </>
      )}
    </div>
  );
}
