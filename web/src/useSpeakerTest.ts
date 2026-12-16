import { useCallback, useEffect, useRef, useState } from 'react';

type Sink = AudioContext & { setSinkId?: (id: string) => Promise<void> };

// Play a local tone on the selected output. No microphone or room track is needed.
export function useSpeakerTest(speakerId: string, child = false) {
  const [sound, setSound] = useState(''),
    [testing, setTesting] = useState(false);
  const speaker = useRef<Sink | null>(null);
  const stopSound = useCallback(() => {
    const context = speaker.current;
    speaker.current = null;
    if (context) void context.close().catch(() => {});
    setTesting(false);
  }, []);
  useEffect(() => {
    setSound('');
    return stopSound;
  }, [speakerId, stopSound]);
  async function checkSound() {
    stopSound();
    setSound('');
    setTesting(true);
    let ac: Sink | null = null;
    try {
      ac = new AudioContext();
      speaker.current = ac;
      if (speakerId) {
        if (!ac.setSinkId) throw Error('Output selection unavailable');
        await ac.setSinkId(speakerId);
        if (ac !== speaker.current) return;
      }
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
      if (speaker.current !== ac) return;
      stopSound();
      setSound(
        child
          ? 'לא הצלחנו להשמיע צליל. כדאי לבדוק את הגדרות השמע.'
          : 'לא ניתן להשמיע צליל. בדקו את הגדרות השמע בדפדפן.',
      );
    }
  }
  return { sound, testing, checkSound, stopSound };
}
