import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { direct, type Prop } from './director';
import type { Snapshot, useRoom } from './room';
import { catalog, type Kind } from './CreativeArt';

type Send = ReturnType<typeof useRoom>['command'];

// During a drag the artist gets a local preview. Commit once, against the
// revision on which the gesture started. A newer snapshot cancels this grip.
function ResizeGrip({ object, item, send }: { object: HTMLElement; item: Prop; send: Send }) {
  const held = useRef<{ id: number; x: number; y: number; next: number } | null>(null);
  const art = object.querySelector<HTMLElement>(':scope > div');
  const cancel = () => {
    held.current = null;
    if (art) art.style.scale = '';
  };
  useLayoutEffect(() => cancel, [art]);
  return createPortal(
    <button
      type="button"
      className="prop-grip"
      title="גרירה לשינוי הגודל"
      aria-label="שינוי גודל בגרירה"
      tabIndex={-1}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, next: item.scale };
      }}
      onPointerMove={(e) => {
        const from = held.current;
        if (!from || from.id !== e.pointerId) return;
        e.stopPropagation();
        const by = (e.clientX - from.x + e.clientY - from.y) / Math.max(24, object.offsetWidth);
        from.next = Math.max(0.5, Math.min(2, Math.round(item.scale * (1 + by) * 20) / 20));
        if (art) art.style.scale = String(from.next / item.scale);
      }}
      onPointerUp={(e) => {
        const from = held.current;
        if (!from || from.id !== e.pointerId) return;
        e.stopPropagation();
        cancel();
        if (from.next !== item.scale)
          void send(direct('editProp', { id: item.id, rev: item.rev, scale: from.next }));
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onClick={(e) => e.stopPropagation()}
    >
      ↘
    </button>,
    object,
  );
}

// Store just an id. New snapshots can revoke access or replace the selected version.
export function PropTools({
  item,
  room,
  send,
  done,
}: {
  item: Prop;
  room: Snapshot;
  send: Send;
  done: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const node = panel.current;
    const stage = node?.closest<HTMLElement>('.shared-studio');
    if (!stage || !node) return;
    const object = Array.from(stage.querySelectorAll<HTMLElement>('[data-prop]')).find(
      (el) => el.dataset.prop === item.id,
    );
    if (!object) return;
    setAnchor(object);
    object.dataset.editing = 'true';
    const position = () => {
      const box = stage.getBoundingClientRect(),
        prop = object.getBoundingClientRect();
      const w = node.offsetWidth,
        h = node.offsetHeight;
      const left = Math.max(
        4,
        Math.min(box.width - w - 4, prop.left + prop.width / 2 - box.left - w / 2),
      );
      const faces = Array.from(stage.querySelectorAll('.figure .face')).map((el) =>
        el.getBoundingClientRect(),
      );
      const y = [prop.bottom + 8, prop.top - h - 8, box.top + 6, box.bottom - h - 6].find(
        (top) =>
          top >= box.top &&
          top + h <= box.bottom &&
          faces.every(
            (face) =>
              face.top > top + h ||
              face.bottom < top ||
              face.left > box.left + left + w ||
              face.right < box.left + left,
          ),
      );
      node.style.left = (y === undefined ? 4 : left) + 'px';
      node.style.top = (y === undefined ? 6 : y - box.top) + 'px';
    };
    const observer = new ResizeObserver(position);
    observer.observe(stage);
    observer.observe(node);
    object.addEventListener('transitionend', position);
    position();
    return () => {
      delete object.dataset.editing;
      observer.disconnect();
      object.removeEventListener('transitionend', position);
    };
  }, [item.id, item.rev]);
  useEffect(() => {
    const dismiss = (e: Event) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === 'Escape'
          : e.target instanceof Element && !e.target.closest('.prop-tools,[data-prop]')
      )
        done();
    };
    document.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', dismiss);
    };
  }, [done]);
  const { id, rev, scale, rotation, locked, color } = item;
  const edit = (fields: Partial<Prop>) => void send(direct('editProp', { id, rev, ...fields }));
  const palette = ['#743eb2', '#c33f76', '#edb43b', '#428669', '#2974b4', '#352a4b'];
  const next = palette[(palette.indexOf(color) + 1) % palette.length];
  return (
    <div
      className="prop-tools"
      ref={panel}
      dir="rtl"
      role="group"
      aria-label={'כלים לאביזר ' + catalog[item.kind as Kind]}
    >
      {anchor?.dataset.prop === item.id && (
        <ResizeGrip key={item.rev} object={anchor} item={item} send={send} />
      )}
      <button
        aria-label="הקטנת אביזר"
        disabled={scale <= 0.5}
        onClick={() => edit({ scale: Math.max(0.5, scale - 0.1) })}
      >
        −
      </button>
      <button
        aria-label="הגדלת אביזר"
        disabled={scale >= 2}
        onClick={() => edit({ scale: Math.min(2, scale + 0.1) })}
      >
        +
      </button>
      <button
        aria-label="סיבוב אביזר"
        onClick={() => edit({ rotation: ((rotation + 555) % 360) - 180 })}
      >
        ↻
      </button>
      <button aria-label="צבע הבא לאביזר" onClick={() => edit({ color: next })}>
        <i style={{ background: next }} />
      </button>
      <button
        aria-label="שינוי שקיפות האביזר"
        title="שקיפות"
        onClick={() => edit({ opacity: item.opacity === 1 ? 0.7 : item.opacity === 0.7 ? 0.4 : 1 })}
      >
        {Math.round((item.opacity ?? 1) * 100)}%
      </button>
      <button
        aria-label="שכפול אביזר"
        title="שכפול"
        onClick={() => {
          const { kind, target, x, y, scope, opacity, label } = item;
          void send(
            direct('prop', {
              kind,
              target,
              scope,
              scale,
              rotation,
              color,
              opacity,
              label,
              x: x > 80 ? x - 15 : x + 15,
              y,
            }),
          );
        }}
      >
        ⧉
      </button>
      {item.target && <button onClick={() => edit({ target: '', x: 50, y: 50 })}>ניתוק</button>}
      {room.isHost && (
        <button onClick={() => edit({ locked: !locked })}>{locked ? 'שחרור' : 'נעילה'}</button>
      )}
      <button onClick={() => void send(direct('removeProp', { id, rev }))}>הסרה</button>
      <button aria-label="סגירת כלי האביזר" onClick={done}>
        ×
      </button>
    </div>
  );
}

type Destination = { target: string; x: number; y: number; node: HTMLElement };

// Pointer capture keeps touch drags usable even when the pointer leaves the palette.
export function usePropDrop(
  room: Snapshot,
  allowed: string[],
  add: (kind: Kind, spot: Destination) => void,
) {
  const [placing, setPlacing] = useState<Kind | null>(null);
  const held = useRef<{ id: number; x: number; y: number } | null>(null);
  const highlighted = useRef<HTMLElement | null>(null);
  const clear = () => {
    if (highlighted.current) delete highlighted.current.dataset.dropReady;
    highlighted.current = null;
  };
  const stage = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-paint-room]')).find(
      (node) => node.dataset.paintRoom === room.roomId,
    );
  function find(x: number, y: number): Destination | null {
    const surface = stage();
    const root = surface?.closest('.shared-studio');
    if (!surface || !root) return null;
    const inside = (el: Element) => {
      const b = el.getBoundingClientRect();
      return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    };
    if (Array.from(root.querySelectorAll('.face')).some(inside)) return null;
    const body = Array.from(
      root.querySelectorAll<HTMLElement>('.studio-person[data-id] .actor-body'),
    ).find(inside);
    const node = body ?? surface;
    const target = body?.closest<HTMLElement>('[data-id]')?.dataset.id ?? '';
    if ((target && !allowed.includes(target)) || !inside(node)) return null;
    const box = node.getBoundingClientRect();
    return {
      node,
      target,
      x: Math.round((100 * (x - box.left)) / box.width),
      y: Math.round((100 * (y - box.top)) / box.height),
    };
  }
  useEffect(() => {
    if (!placing) return;
    const root = stage()?.closest('.shared-studio');
    const click = (e: Event) => {
      if (
        !(e instanceof MouseEvent) ||
        !(e.target instanceof Element) ||
        e.target.closest('button,input,select,[data-prop]')
      )
        return;
      const destination = find(e.clientX, e.clientY);
      if (destination) {
        e.stopPropagation();
        add(placing, destination);
        setPlacing(null);
      }
    };
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlacing(null);
    };
    root?.setAttribute('data-placing', 'true');
    root?.addEventListener('click', click, true);
    document.addEventListener('keydown', cancel);
    return () => {
      root?.removeAttribute('data-placing');
      root?.removeEventListener('click', click, true);
      document.removeEventListener('keydown', cancel);
    };
  });
  useEffect(() => clear, []);
  const bind = (kind: Kind, choose: (value: Kind) => void) => ({
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      held.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
      if (held.current?.id !== e.pointerId) return;
      const destination = find(e.clientX, e.clientY);
      clear();
      if (destination) {
        highlighted.current = destination.node;
        destination.node.dataset.dropReady = 'true';
      }
    },
    onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
      const from = held.current;
      if (!from || from.id !== e.pointerId) return;
      held.current = null;
      clear();
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
      const destination = find(e.clientX, e.clientY);
      if (destination) add(kind, destination);
      setPlacing(null);
    },
    onLostPointerCapture() {
      held.current = null;
      clear();
    },
    onClick(e: React.MouseEvent<HTMLButtonElement>) {
      choose(kind);
      const b = e.currentTarget.getBoundingClientRect();
      if (
        !e.detail ||
        (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom)
      )
        setPlacing(placing === kind ? null : kind);
    },
  });
  return { bind, placing, cancel: () => setPlacing(null) };
}
