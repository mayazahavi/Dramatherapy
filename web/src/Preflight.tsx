import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Art';
import { SymbolIcon } from './FoyerParts';
import { chooseDevices, readDeviceChoice } from './devices';

type Kind = 'camera' | 'microphone';
type Sink = AudioContext & { setSinkId?: (id: string) => Promise<void> };
const stopStream = (stream?: MediaStream) => stream?.getTracks().forEach((track) => track.stop());

function usePreview(kind: Kind, refresh: () => void) {
  const [current, setCurrent] = useState<MediaStream>();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    stream = useRef<MediaStream | undefined>(undefined);
  const stop = useCallback(() => {
    generation.current++;
    stopStream(stream.current);
    stream.current = undefined;
    setCurrent(undefined);
    setBusy(false);
    setError('');
  }, []);
  useEffect(() => {
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [stop]);
  async function open(deviceId: string) {
    stop();
    const request = generation.current;
    setBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new DOMException('Unavailable', 'NotSupportedError');
      const constraints = deviceId ? { deviceId: { exact: deviceId } } : {};
      const acquired = await navigator.mediaDevices.getUserMedia(
        kind === 'camera'
          ? { video: { ...constraints, width: { ideal: 720 }, height: { ideal: 480 } }, audio: false }
          : { audio: constraints, video: false },
      );
      if (request !== generation.current) {
        stopStream(acquired);
        return;
      }
      const track = acquired.getTracks()[0];
      if (!track || track.readyState !== 'live') {
        stopStream(acquired);
        throw new DOMException('Disconnected', 'NotFoundError');
      }
      stream.current = acquired;
      setCurrent(acquired);
      refresh();
      track.addEventListener(
        'ended',
        () => {
          if (stream.current === acquired) {
            stop();
            setError('ההתקן נותק. אפשר לבחור התקן אחר ולנסות שוב.');
            refresh();
          }
        },
        { once: true },
      );
    } catch (e) {
      if (request !== generation.current) return;
      const reason = e instanceof DOMException ? e.name : '';
      const noun = kind === 'camera' ? 'למצלמה' : 'למיקרופון';
      setError(
        reason === 'NotAllowedError'
          ? 'לא התקבלה הרשאת גישה ' + noun + '. אפשר לשנות את ההרשאה בדפדפן ולנסות שוב.'
          : reason === 'NotFoundError' || reason === 'OverconstrainedError'
            ? 'ההתקן לא נמצא. בדקו את החיבור ובחרו התקן זמין.'
            : 'אין גישה ' + noun + '. בדקו שהדפדפן תומך בהתקן ושהוא זמין.',
      );
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  return { current, error, busy, open, stop };
}
function Camera({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current!;
    v.srcObject = stream;
    return () => {
      v.srcObject = null;
    };
  }, [stream]);
  return <video ref={ref} playsInline muted autoPlay aria-label="תצוגה מקדימה של המצלמה" />;
}
function Level({ stream }: { stream: MediaStream }) {
  const meter = useRef<HTMLMeterElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode, analyser: AnalyserNode;
    try {
      context = new AudioContext();
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
    } catch {
      if (context) void context.close().catch(() => {});
      setUnavailable(true);
      return;
    }
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      const volume = Math.sqrt(data.reduce((s, n) => s + (n - 128) ** 2, 0) / data.length);
      if (meter.current) meter.current.value = Math.min(1, volume / 25);
    }, 90);
    return () => {
      window.clearInterval(timer);
      source.disconnect();
      analyser.disconnect();
      void context?.close().catch(() => {});
    };
  }, [stream]);
  return unavailable ? (
    <p role="status">מד עוצמת השמע אינו זמין בדפדפן הזה.</p>
  ) : (
    <meter ref={meter} aria-label="עוצמת הקלט מהמיקרופון" min="0" max="1" />
  );
}
type Props = {
  online: boolean;
  busy: boolean;
  back: () => void;
  start: () => Promise<boolean>;
  alias: string;
  cloud: boolean;
};
export function Preflight({ online, busy, back, start, alias, cloud }: Props) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selected, setSelected] = useState(readDeviceChoice);
  const [sound, setSound] = useState(''),
    [testing, setTesting] = useState(false);
  const speaker = useRef<Sink | null>(null);
  const refresh = useCallback(() => {
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((list) => setDevices(list))
      .catch(() => setDevices([]));
  }, []);
  const camera = usePreview('camera', refresh),
    microphone = usePreview('microphone', refresh);
  const stopSound = useCallback(() => {
    const context = speaker.current;
    speaker.current = null;
    if (context) void context.close().catch(() => {});
    setTesting(false);
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
      stopSound();
    };
  }, [refresh, stopSound]);
  const outputSupported = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  async function checkSound() {
    stopSound();
    setSound('');
    setTesting(true);
    try {
      const ac: Sink = new AudioContext();
      speaker.current = ac;
      if (selected.speakerId && ac.setSinkId) await ac.setSinkId(selected.speakerId);
      await ac.resume();
      if (ac !== speaker.current) return;
      const osc = ac.createOscillator(),
        gain = ac.createGain(),
        t = ac.currentTime;
      osc.frequency.setValueAtTime(392, t);
      osc.frequency.setValueAtTime(523, t + 0.3);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.03);
      gain.gain.linearRampToValueAtTime(0, t + 0.68);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.onended = () => {
        if (speaker.current === ac) {
          setSound('אם לא שמעתם צליל, בדקו את עוצמת הקול ואת התקן הפלט.');
          stopSound();
        }
      };
      osc.start(t);
      osc.stop(t + 0.72);
    } catch {
      stopSound();
      setSound('לא ניתן להשמיע צליל. בדקו את הגדרות השמע בדפדפן.');
    }
  }
  const items = (kind: MediaDeviceKind, display: string) =>
    devices
      .filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default')
      .map((d, i) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label || display + ' ' + (i + 1)}
        </option>
      ));
  function device(kind: Kind) {
    const video = kind === 'camera',
      label = video ? 'מצלמה' : 'מיקרופון',
      preview = video ? camera : microphone,
      key = video ? 'cameraId' : 'microphoneId';
    return (
      <div className="foyer-device" data-tested={!!preview.current}>
        <label>
          <span>
            <Icon name={video ? 'camera' : 'mic'} />
            {label}
            {preview.current && <SymbolIcon name="check" />}
          </span>
          <select
            value={selected[key]}
            aria-label={'בחירת ' + label}
            onChange={(e) => {
              const id = e.target.value;
              setSelected({ ...selected, [key]: id });
              if (preview.current || preview.busy) void preview.open(id);
            }}
          >
            <option value="">ברירת המחדל במחשב</option>
            {items(video ? 'videoinput' : 'audioinput', label)}
          </select>
        </label>
        <button
          type="button"
          className="foyer-small"
          aria-pressed={!!preview.current}
          onClick={() =>
            preview.busy || preview.current ? preview.stop() : void preview.open(selected[key])
          }
        >
          {preview.busy ? 'ביטול הבקשה' : preview.current ? 'כיבוי ' + label : 'בדיקת ' + label}
        </button>
        {!video && preview.current && <Level stream={preview.current} />}
        {preview.error && (
          <p role="alert" className="foyer-device-issue">
            {preview.error}
          </p>
        )}
      </div>
    );
  }
  return (
    <section className="foyer-sheet foyer-prepare">
      <div className="foyer-panel-title">
        <h2>בדיקת ציוד</h2>
        <p>בדקי את התמונה והקול לפני הכניסה לחדר.</p>
      </div>
      <div className="foyer-preflight-grid">
        <div>
          <div className="foyer-preview">
            {camera.current ? (
              <Camera stream={camera.current} />
            ) : (
              <div>
                <Icon name="camera" />
                <span>{camera.busy ? 'ממתינים לאישור בדפדפן' : 'המצלמה כבויה'}</span>
              </div>
            )}
            <bdi>{alias}</bdi>
          </div>
          <p className="foyer-connection" role="status" data-ok={online}>
            {online ? <SymbolIcon name="check" /> : <i />}
            {online ? 'יש חיבור לשרת המפגש' : 'החיבור לשרת אבד. מנסים להתחבר מחדש.'}
          </p>
        </div>
        <div className="foyer-devices">
          {device('camera')}
          {device('microphone')}
          <div className="foyer-device">
            <label>
              <span>
                <SymbolIcon name="sound" />
                רמקולים
              </span>
              <select
                aria-label="בחירת רמקולים"
                value={selected.speakerId}
                disabled={!outputSupported}
                onChange={(e) => {
                  stopSound();
                  setSelected({ ...selected, speakerId: e.target.value });
                }}
              >
                <option value="">ברירת המחדל במחשב</option>
                {outputSupported && items('audiooutput', 'רמקול')}
              </select>
            </label>
            <button className="foyer-small" onClick={() => void checkSound()} disabled={testing}>
              {testing ? 'משמיע צליל' : 'בדיקת רמקולים'}
            </button>
            {sound && <p role="status">{sound}</p>}
          </div>
        </div>
      </div>
      <p className="foyer-explainer">
        הבדיקה מקומית בלבד. בכניסה לחדר המצלמה והמיקרופון יישארו כבויים עד שתפעילי אותם.
        {cloud ? ' בחדר, השמע והתמונה עוברים דרך LiveKit Cloud.' : ''}
      </p>
      <div className="foyer-actions">
        <button onClick={back} className="foyer-quiet">
          חזרה להזמנה
        </button>
        <button
          className="foyer-primary"
          disabled={!online || busy || camera.busy || microphone.busy}
          onClick={() => {
            chooseDevices({ ...selected, cameraOn: false, microphoneOn: false });
            camera.stop();
            microphone.stop();
            stopSound();
            void start();
          }}
        >
          התחלת המפגש
          <Icon name="left" />
        </button>
      </div>
    </section>
  );
}
