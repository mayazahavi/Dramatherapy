import { useContext, useEffect, useRef, useState } from 'react';
import { Icon } from './Art';
import { Glyph } from './Glyph';
import { catalog, PropArt, type Kind } from './CreativeArt';
import { ArtShortcuts, choices, DrawingMode, scenes, updateXY } from './CreativePanel';
import { usePropDrop } from './CreativeProps';
import { can, direct } from './director';
import type { Base } from './RoomKit';
import type { Scene } from './room';

function PropShelf({ r, send, close }: Base & { close: () => void }) {
  const add = (kind: Kind, { target, x, y }: { target: string; x: number; y: number }) => {
    void send(direct('prop', { kind, target, x, y, color: '#854aba', scale: 1, rotation: 0, label: '' }));
    close();
  };
  const targets = choices(r).map(p => p.id);
  const drop = usePropDrop(r, targets, add);
  const putting = drop.placing;
  const row = useRef<HTMLDivElement>(null);
  const scroll = (direction: number) => {
    const el = row.current;
    if (el) el.scrollBy({ left: direction * Math.max(60, el.clientWidth - 50) });
  };
  return (
    <div className="child-tray" role="group" aria-label="בחירת אביזר">
      {drop.preview}
      {!putting && <button className="shelf-arrow" aria-label="אביזרים קודמים" onClick={() => scroll(1)}>→</button>}
      <div className="child-props" ref={row} hidden={!!putting}>
        {(Object.keys(catalog) as Kind[]).map(k => (
          <button key={k} {...drop.bind(k, () => {})} aria-pressed={putting === k}>
            <PropArt kind={k} color="#854aba" />{catalog[k]}
          </button>
        ))}
      </div>
      {!putting && <button className="shelf-arrow" aria-label="אביזרים נוספים" onClick={() => scroll(-1)}>←</button>}
      {putting && <button onClick={drop.cancel}>חזרה</button>}
      {putting && targets.includes(r.selfId) &&
        <button onClick={() => add(putting, { target: r.selfId, ...updateXY(putting, r.selfId, r) })}>
          על הדמות שלי
        </button>}
      {putting && <button onClick={() => add(putting, { target: '', x: 50, y: 50 })}>
        הוספת {catalog[putting]} למרכז הבמה
      </button>}
    </div>
  );
}

export function ChildStageTools(props: Base & { pencil?: () => void }) {
  const { r, send, pencil } = props;
  const d = r.director;
  const mode = useContext(DrawingMode);
  const draw = can(d, r.selfId, 'draw');
  const items = !d.creationPaused && can(d, r.selfId, 'props');
  const scenesAllowed = can(d, r.selfId, 'background') && !d.backdropLocked &&
    (!d.cast.length || r.people.some(p => p.id === r.selfId && p.stage));
  const [tray, setTray] = useState<'props' | 'scene' | null>(null);
  const close = () => setTray(null);
  useEffect(() => { if (mode) setTray(null); }, [mode]);
  if (mode || !(draw || items || scenesAllowed)) return null;
  return (
    <div className="child-stage-tools" role="group" aria-label="כלי הבמה שלי"
      onKeyDown={e => { if (e.key === 'Escape') close(); }}>
      {items && tray === 'props' && <PropShelf r={r} send={send} close={close} />}
      {scenesAllowed && tray === 'scene' && (
        <div className="child-tray" role="group" aria-label="בחירת תפאורה">
          {(Object.keys(scenes) as Scene[]).map(scene => (
            <button key={scene} aria-pressed={!r.backdropId && r.scene === scene}
              onClick={() => {
                if (r.backdropId || r.scene !== scene)
                  void send({ op: 'scene', value: scene, rev: d.backdropRev });
                close();
              }}>
              <span aria-hidden="true" className={'scene-sample scenery-' + scene} />
              {scenes[scene]}
            </button>
          ))}
        </div>
      )}
      {tray ? (
        <button className="shelf-close" aria-label="סגירת כלי הבמה" onClick={close}><Icon name="close" /></button>
      ) : (
        <>
          {draw && <ArtShortcuts room={r} />}
          {pencil && <button onClick={pencil}><Icon name="pencil" />עיפרון משותף</button>}
          {items && <button onClick={() => setTray('props')}>
            <Glyph name="kit" />ארגז אביזרים
          </button>}
          {scenesAllowed && <button onClick={() => setTray('scene')}>
            <Icon name="picture" />תפאורה
          </button>}
        </>
      )}
    </div>
  );
}
