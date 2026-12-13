import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Art';
import { SymbolIcon } from './FoyerParts';
import { chooseDevices, readDeviceChoice } from './devices';

type Kind = 'camera' | 'microphone';
type Sink = AudioContext & { setSinkId?: (id: string) => Promise<void> };
const stopStream = (stream?: MediaStream) => stream?.getTracks().forEach((track) => track.stop());

function usePreview(kind: Kind, refresh: () => void, child: boolean) {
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
            setError(
              child
                ? 'החיבור לציוד נותק. אפשר לבחור ציוד אחר בהגדרות או להמשיך למפגש.'
                : 'ההתקן נותק. אפשר לבחור התקן אחר ולנסות שוב.',
            );
            refresh();
          }
        },
        { once: true },
      );
    } catch (e) {
      if (request !== generation.current) return;
      const reason = e instanceof DOMException ? e.name : '';
      const noun = kind === 'camera' ? 'למצלמה' : 'למיקרופון';
      if (child) {
        setError(
          reason === 'NotAllowedError'
            ? 'אין כרגע הרשאה ' + noun + '. אפשר לשנות את ההרשאה בדפדפן או להמשיך למפגש.'
            : kind === 'camera'
              ? 'לא הצלחנו להפעיל את המצלמה. אפשר להמשיך גם בלעדיה.'
              : 'לא הצלחנו להפעיל את המיקרופון. כדאי לבדוק את הגדרות הציוד.',
        );
        return;
      }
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
  child?: boolean;
  online: boolean;
  busy: boolean;
  back: () => void;
  start: () => Promise<boolean>;
  alias: string;
  cloud: boolean;
};
export function Preflight({ online, busy, back, start, alias, cloud, child = false }: Props) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selected, setSelected] = useState(() => ({
    ...readDeviceChoice(), cameraOn: child, microphoneOn: child,
  }));
  const [sound, setSound] = useState(''),
    [testing, setTesting] = useState(false);
  const speaker = useRef<Sink | null>(null);
  const refresh = useCallback(() => {
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((list) => setDevices(list))
      .catch(() => setDevices([]));
  }, []);
  const camera = usePreview('camera', refresh, child),
    microphone = usePreview('microphone', refresh, child);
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
          setSound(
            child
              ? 'לא שמעת צליל? כדאי לבדוק את עוצמת הקול במכשיר.'
              : 'אם לא שמעתם צליל, בדקו את עוצמת הקול ואת התקן הפלט.',
          );
          stopSound();
        }
      };
      osc.start(t);
      osc.stop(t + 0.72);
    } catch {
      stopSound();
      setSound(
        child
          ? 'לא הצלחנו להשמיע צליל. כדאי לבדוק את הגדרות השמע.'
          : 'לא ניתן להשמיע צליל. בדקו את הגדרות השמע בדפדפן.',
      );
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
  function proceed() {
    chooseDevices({
      ...selected,
      cameraOn: selected.cameraOn && !camera.error,
      microphoneOn: selected.microphoneOn && !microphone.error,
    });
    camera.stop();
    microphone.stop();
    stopSound();
    void start();
  }
  if (child) {
    const toggle = (kind: Kind) => {
      const video = kind === 'camera';
      const preview = video ? camera : microphone;
      const name = video ? 'מצלמה' : 'מיקרופון';
      const id = video ? selected.cameraId : selected.microphoneId;
      return (
        <button
          type="button"
          className="child-device"
          aria-pressed={!!preview.current}
          aria-label={(preview.busy ? 'ביטול בדיקת ' : preview.current ? 'כיבוי ' : 'בדיקת ') + name}
          onClick={() => {
            if (preview.busy || preview.current) {
              preview.stop();
              setSelected({ ...selected, [video ? 'cameraOn' : 'microphoneOn']: false });
            } else void preview.open(id);
          }}
        >
          <Icon name={video ? 'camera' : 'mic'} />
          <span>
            {name}
            <small>
              {preview.busy ? 'ביטול הבדיקה' : preview.current ? (video ? 'מוכנה' : 'מוכן') : 'לבדיקה'}
            </small>
          </span>
          {preview.current && <SymbolIcon name="check" />}
        </button>
      );
    };
    return (
      <section className="child-equipment">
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
        <div className="child-checks">
          {toggle('camera')}
          {toggle('microphone')}
          <button
            type="button"
            className="child-device"
            disabled={testing}
            onClick={() => void checkSound()}
          >
            <SymbolIcon name="sound" />
            <span>{testing ? 'משמיע צליל' : 'בדיקת שמע'}</span>
          </button>
        </div>
        {microphone.current && <Level stream={microphone.current} />}
        {sound && <p role="status">{sound}</p>}
        {camera.error && <p role="alert">{camera.error}</p>}
        {microphone.error && <p role="alert">{microphone.error}</p>}
        <details className="child-equipment-settings">
          <summary>
            <SymbolIcon name="gear" />
            הגדרות ציוד
            <SymbolIcon name="chevron" />
          </summary>
          {(['cameraId', 'microphoneId'] as const).map((key) => {
            const video = key === 'cameraId';
            const preview = video ? camera : microphone;
            const label = video ? 'מצלמה' : 'מיקרופון';
            return (
              <label key={key}>
                בחירת {label}
                <select
                  value={selected[key]}
                  onChange={(event) => {
                    const id = event.target.value;
                    setSelected({ ...selected, [key]: id });
                    if (preview.current || preview.busy) void preview.open(id);
                  }}
                >
                  <option value="">ברירת המחדל במכשיר</option>
                  {items(video ? 'videoinput' : 'audioinput', label)}
                </select>
              </label>
            );
          })}
        </details>
        <div className="child-join-devices" role="group" aria-label="שיתוף בכניסה למפגש">
          <strong>בכניסה למפגש</strong>
          <label><input type="checkbox" checked={selected.cameraOn && !camera.error}
            disabled={!!camera.error} onChange={e => setSelected({ ...selected, cameraOn: e.target.checked })} />
            מצלמה</label>
          <label><input type="checkbox" checked={selected.microphoneOn && !microphone.error}
            disabled={!!microphone.error} onChange={e => setSelected({ ...selected, microphoneOn: e.target.checked })} />
            מיקרופון</label>
        </div>
        <p className="child-privacy">
          בזמן ההמתנה אף אחד לא רואה או שומע אותך. מה שמסומן יופעל אוטומטית בכניסה לחדר. ייתכן שהדפדפן יבקש אישור.
          {cloud && ' השיחה במפגש עוברת דרך LiveKit Cloud.'}
        </p>
        {!online && <p role="status">החיבור לאינטרנט נקטע. מנסים להתחבר מחדש.</p>}
        <div className="child-buttons">
          <button type="button" className="foyer-quiet" disabled={busy} onClick={back}>
            חזרה
          </button>
          <button type="button" className="foyer-primary" disabled={!online || busy} onClick={proceed}>
            {busy ? 'שולחים בקשה…' : 'הצטרפות למפגש'} <Icon name="left" />
          </button>
        </div>
      </section>
    );
  }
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
          onClick={proceed}
        >
          התחלת המפגש
          <Icon name="left" />
        </button>
      </div>
    </section>
  );
}
