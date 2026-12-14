import { useEffect, useRef, useState } from 'react';

// The rehearsal stream stays in this tab. It never enters the room transport.
export function useDemoCamera(enabled: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<MediaStream | null>(null);
  const generation = useRef(0);

  function stop() {
    generation.current++;
    current.current?.getTracks().forEach((track) => track.stop());
    current.current = null;
    setStream(null);
    setWaiting(false);
    setError('');
  }

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [enabled]);

  async function toggle() {
    if (waiting || current.current) return stop();
    if (!enabled) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('אין גישה למצלמה בדפדפן הזה. נסו לפתוח את ההדגמה ב־Chrome.');
      return;
    }
    const request = ++generation.current;
    setError('');
    setWaiting(true);
    try {
      const local = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (generation.current !== request) {
        local.getTracks().forEach((track) => track.stop());
        return;
      }
      current.current = local;
      const track = local.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') {
        stop();
        setError('אין תמונה מהמצלמה. בדקו את החיבור ונסו שוב.');
        return;
      }
      track.addEventListener(
        'ended',
        () => {
          if (current.current !== local) return;
          stop();
          setError('המצלמה נותקה. אפשר להפעיל אותה מחדש.');
        },
        { once: true },
      );
      setStream(local);
    } catch (e) {
      if (generation.current !== request) return;
      const reason = e instanceof DOMException ? e.name : '';
      setError(
        reason === 'NotAllowedError'
          ? 'אין גישה למצלמה. אפשר לאשר גישה בהגדרות האתר ולנסות שוב.'
          : reason === 'NotFoundError'
            ? 'לא נמצאה מצלמה מחוברת.'
            : 'לא ניתן להפעיל את המצלמה. בדקו אם היא בשימוש ונסו שוב.',
      );
    } finally {
      if (generation.current === request) setWaiting(false);
    }
  }
  return { stream: enabled ? stream : null, waiting, error, toggle, stop };
}

export function DemoFace({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current!;
    element.srcObject = stream;
    return () => {
      element.srcObject = null;
    };
  }, [stream]);
  return (
    <video
      className="demo-camera"
      ref={video}
      muted
      autoPlay
      playsInline
      aria-label="תצוגת המצלמה שלי בלבד"
    />
  );
}
