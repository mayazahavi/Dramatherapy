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
  allowPinch: boolean;
  commit: (id?: string) => void;
};

// The team trial still requires active camera and individual consent.
export const allowAdultTrial = hostedTrial || (import.meta.env.DEV && import.meta.env.VITE_STAGE_GESTURES === '1');
const fallback = 'אפשר להמשיך בלחיצה או במקלדת.';
const unavailable = 'הניסוי לא זמין בדפדפן הזה. ' + fallback;
const missing = 'מודל התנועה המקומי לא נטען. במחשב שמריץ את ההדגמה, הריצו בתיקיית הפרויקט';

// Consent belongs to one ball activity and one camera. A waiting participant
// keeps only the track reference, never a running detector or a pending grip.
export function HeadControl({ turnKey, ...props }: Props & { turnKey: string }) {
  const [camera, consent] = useState<MediaStreamTrack | null>(null);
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
  if (!props.catching && !props.targets.length) {
    return camera ? <div className="head-trial" data-trial="idle">
      <button onClick={() => consent(null)}>ביטול צביטה בתור הבא</button>
    </div> : null;
  }
  return <GestureTurn key={turnKey} {...props} camera={camera} consent={consent} />;
}

function GestureTurn({ local, targets, catching, allowPinch, commit, camera, consent }: Props & {
  camera: MediaStreamTrack | null;
  consent: (t: MediaStreamTrack | null) => void;
}) {
  const again = !!camera && allowPinch && !catching;
  const [state, set] = useState<'idle' | 'intro' | 'active' | 'stopped' | 'missing'>(again ? 'active' : 'idle');
  const [aimedId, aim] = useState<string>();
  useLayoutEffect(() => {
    if (state !== 'active' || !aimedId) return;
    const stage = local()?.closest('.shared-studio');
    const actor = stage?.querySelector<HTMLElement>('.studio-person[data-id="' + CSS.escape(aimedId) + '"]');
    if (!actor) return;
    actor.dataset.gestureTarget = '';
    return () => { delete actor.dataset.gestureTarget; };
  }, [state, aimedId]);
  const [hand, setHand] = useState(again);
  const [hint, show] = useState('');
  const available = gestureEnvironment;
  useLayoutEffect(() => {
    if (state !== 'active') return;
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
    if (hand) {
      if (!track || (camera && camera !== track)) {
        stop();
        return;
      }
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
      consent(track);
    }
    let detector: Awaited<ReturnType<typeof loadHeadVision>> | undefined;
    let lastFrame = -1;
    const live = () =>
      !closed &&
      !document.hidden &&
      (!hand || (track.enabled && !track.muted && track.readyState === 'live')) &&
      video === local() &&
      video.srcObject === source &&
      !video.paused &&
      video.readyState >= 2 &&
      source.getVideoTracks().some((t) => t.enabled && !t.muted && t.readyState === 'live');
    const direction = aimAt(targets);
    let pinch = pinchInput(direction);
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
        if (!face && !hand) return stop('נדרשות פנים ברורות של אדם אחד מול המצלמה. ' + fallback);
        if (!face) {
          pinch = pinchInput(direction);
          aim(undefined);
          show('מראים יד אחת פתוחה כדי להתחיל מחדש');
          timer = window.setTimeout(tick, 100);
          return;
        }
        const result = Array.isArray(face) ? pinch(face, performance.now()) : read(face, performance.now());
        aim(result.target?.id);
        const name = result.target?.name ?? '';
        if (result.phase === 'stop') {
          if (!hand) return stop('המסירה נעצרה. ' + fallback);
          pinch = pinchInput(direction);
          show('ננסה שוב עם יד פתוחה');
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
            grip: 'מזיזים את היד לכיוון הדמות כשהאצבעות צמודות',
            ready: hand ? 'מראים כף יד פתוחה לצד הגוף ואז מצמידים אגודל ואצבע' : 'מפנים את הראש או זזים מעט לכיוון הדמות הרצויה',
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
    let timeout = window.setTimeout(() => stop(missing, 'missing'), hostedTrial ? 60000 : 15000);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', cancel);
    void loadHeadVision(hand)
      .then((loaded) => {
        if (closed) return loaded.close();
        clearTimeout(timeout);
        if (!hand) timeout = window.setTimeout(() => stop('הזמן לניסיון הסתיים. ' + fallback), 15000);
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
                    {hand ? 'מציגים יד אחת לצד הגוף, ימין או שמאל. מצמידים אגודל ואצבע ומזיזים מעט מבעל הכדור לכיוון הדמות. כשמופיע השם הרצוי, פותחים את האצבעות.' :
                      catching ? 'לתפיסה מתקרבים אחרי הכיול.' :
                        'מפנים את הראש לכיוון הדמות ומחזיקים לרגע. למסירה למעלה או למטה מרימים או מורידים מעט את הסנטר.'}
                    {' '}{hand ? 'האישור תקף למשחק הכדור הנוכחי. אפשר לעצור בכל רגע.' : 'האישור לפעולה אחת.'}
                    {' '}העיבוד מקומי ונתוני התנועה אינם נשמרים.
                  </span>
                  <button
                    onClick={() => {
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
