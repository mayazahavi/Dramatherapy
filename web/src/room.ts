import { useEffect, useRef, useState } from 'react';
import { resetDevices } from './devices';
import type { WorkshopState } from './Workshop';
import { io } from 'socket.io-client';
export type Scene = 'studio' | 'classroom' | 'garden' | 'home';
export interface Person {
  id: string;
  name: string;
  isHost: boolean;
  isCoHost: boolean;
  mediaLost: boolean;
  supervising: boolean;
  online: boolean;
  stage: boolean;
  size: number;
  role: string;
  simulated: boolean;
}
export interface Snapshot {
  director: import('./director').Director;
  seeded: boolean;
  demoMedia?: boolean;
  hostInvite?: string;
  workshop: WorkshopState;
  mode: 'group' | 'individual';
  started: boolean;
  exercise: boolean;
  roomId: string;
  selfId: string;
  isHost: boolean;
  status: 'active' | 'paused' | 'ended' | 'waiting' | 'removed';
  people: Person[];
  waiting: { id: string; name: string }[];
  movement: boolean;
  scene: Scene;
  backdropId?: string;
  swap: string | null;
}
export interface Ticket {
  url: string;
  token: string;
  generation: string;
}
export type Cmd = { op: string; [key: string]: unknown };
export type Availability = 'ready' | 'early' | 'ended' | 'invalid' | 'retry';
type Reply = {
  ok: boolean;
  error?: string;
  roomId?: string;
  selfId?: string;
  token?: string;
  availability?: Availability;
  image?: string;
};
type Cred = { roomId: string; token: string; isHost: boolean };
const storage = 'stage.room.v1';
export function invitation() {
  const q = new URLSearchParams(location.hash.slice(1));
  const host = q.has('joinHost');
  return { roomId: q.get(host ? 'joinHost' : 'join') || '', host, code: q.get('invitation') || '' };
}
export const cohostUrl = (roomId: string, invitation: string) =>
  location.origin + location.pathname + '#' + new URLSearchParams({ joinHost: roomId, invitation });
export const inviteUrl = (id: string) =>
  location.origin + location.pathname + '#join=' + encodeURIComponent(id);
export const secureDeployment = location.protocol === 'https:';
const socket = io({ autoConnect: false, ...(secureDeployment ? { transports: ['websocket'] } : {}) });
const send = (cmd: Cmd): Promise<Reply> =>
  new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: 'אין חיבור לשרת. אפשר לנסות שוב כשהחיבור יחזור.' });
      return;
    }
    socket
      .timeout(6500)
      .emit('command', cmd, (err: unknown, reply: Reply) =>
        resolve(
          err || !reply ? { ok: false, error: 'השרת לא השיב בזמן. כדאי לבדוק את החיבור.' } : reply,
        ),
      );
  });
export const lostMedia = (generation: string) => {
  if (socket.connected) socket.emit('media:lost', { generation });
};
export const notifyMedia = (generation: string) => socket.emit('media:connected', { generation });
export function useBackdrop(id: string | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; image: string }>();
  useEffect(() => {
    if (!id) return;
    let canceled = false;
    void send({ op: 'getBackdrop', id }).then(({ image }) => {
      if (image && !canceled) setLoaded({ id, image });
    });
    return () => { canceled = true; };
  }, [id]);
  return id && loaded?.id === id ? loaded.image : undefined;
}
export async function checkInvite(roomId: string): Promise<Availability> {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(roomId)) return 'invalid';
  const r = await send({ op: 'checkInvite', roomId });
  return r.ok && r.availability ? r.availability : 'retry';
}
function childLink() {
  const query = new URLSearchParams(location.hash.slice(1));
  return query.has('joinHost') ? null : query.get('join');
}
let temporary: Cred | null = null;
function remember(cred: Cred | null) {
  temporary = cred;
  try {
    if (cred) sessionStorage.setItem(storage, JSON.stringify(cred));
    else sessionStorage.removeItem(storage);
  } catch {
    // In private contexts, only this live tab can restore the connection.
  }
}
function saved(): Cred | null {
  try {
    return temporary ?? JSON.parse(sessionStorage.getItem(storage) || 'null');
  } catch {
    return temporary;
  }
}
export function useRoom() {
  const [childInvite, setChildInvite] = useState(childLink);
  const [childLeft, setChildLeft] = useState(false);
  const [childAdmitted, setChildAdmitted] = useState(false);
  const exiting = useRef(false);
  const withdraw = useRef<Cred | null>(null);
  const [localRecovery, setLocalRecovery] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [email, setEmail] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [mediaProfile, setMediaProfile] = useState<string>('');
  const [demoMediaAvailable, setDemoMediaAvailable] = useState(false);
  const [state, setState] = useState<Snapshot | null>(null),
    [online, setOnline] = useState(socket.connected),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [ticket, setTicket] = useState<Ticket | null>(null);
  useEffect(() => {
    let live = true;
    let mediaAllowed = false;
    const hashChanged = () => {
      setChildInvite(childLink());
      setChildLeft(false);
      setError('');
    };
    window.addEventListener('hashchange', hashChanged);
    const connected = async () => {
      const connection = socket.id;
      const current = () => live && socket.connected && socket.id === connection && !exiting.current;
      if (withdraw.current) {
        const { roomId, token } = withdraw.current;
        await send({ op: 'withdraw', roomId, token });
        if (!current()) return;
        // This is a one-shot withdrawal, never reuse an old token for another room.
        withdraw.current = null;
      }
      const c = saved(),
        inv = invitation();
      // A different or malformed invitation must never restore another tab's staff session.
      const sameEntry = !inv.host && (childLink() === null || (!c?.isHost && c?.roomId === inv.roomId));
      if (c && (temporary || sameEntry)) {
        const r = await send({ op: 'resume', roomId: c.roomId, token: c.token });
        if (!current()) return;
        if (!r.ok) {
          remember(null);
          setState(null);
          if (c.isHost) setError(r.error || 'המפגש אינו זמין.');
          else {
            setChildInvite(c.roomId);
            setChildAdmitted(false);
            resetDevices();
          }
        } else temporary = c;
      }
      if (current()) setOnline(true);
    };
    const disconnected = () => {
      mediaAllowed = false;
      setEmail('');
      setOnline(false);
      setSignedIn(false);
      setTicket(null);
    };
    const update = (v: Snapshot) => {
      if (exiting.current) return;
      mediaAllowed = v.status === 'active' && v.started && (!v.seeded || !!v.demoMedia);
      setState(v);
      if (!v.isHost && v.status !== 'removed' && v.status !== 'ended')
        setChildAdmitted(v.status === 'active' || v.status === 'paused');
      if (!mediaAllowed) setTicket(null);
      if (['removed', 'ended'].includes(v.status)) {
        remember(null);
        if (!v.isHost) resetDevices();
      }
    };
    const mediaTicket = (value: Ticket | null) =>
      setTicket(mediaAllowed && !exiting.current ? value : null);
    const updateMediaProfile = (profile: string, demoMedia: boolean) => {
      setMediaProfile(profile);
      setDemoMediaAvailable(demoMedia === true);
    };
    socket.on('connect', connected);
    socket.on('disconnect', disconnected);
    socket.on('state', update);
    socket.on('media:ticket', mediaTicket);
    socket.on('media:profile', updateMediaProfile);
    socket.on('staff:localRecovery', setLocalRecovery);
    socket.on('staff:testEmail', setTestEmail);
    socket.connect();
    return () => {
      live = false;
      window.removeEventListener('hashchange', hashChanged);
      socket.off('connect', connected);
      socket.off('disconnect', disconnected);
      socket.off('state', update);
      socket.off('media:ticket', mediaTicket);
      socket.off('media:profile', updateMediaProfile);
      socket.off('staff:localRecovery', setLocalRecovery);
      socket.off('staff:testEmail', setTestEmail);
      socket.disconnect();
    };
  }, []);
  async function command(cmd: Cmd) {
    setBusy(true);
    setError('');
    try {
      const r = await send(cmd);
      if (r.ok && cmd.op === 'signIn') {
        setSignedIn(true);
        const login = cmd.credential as { username?: string } | undefined;
        setEmail(login?.username || '');
      }
      if (r.ok && cmd.op === 'signOut') {
        setSignedIn(false);
        setEmail('');
      }
      if (!r.ok) setError(r.error || 'הפעולה לא התבצעה.');
      else if (r.token && r.roomId) {
        remember({
          token: r.token,
          roomId: r.roomId,
          isHost: cmd.op === 'create' || cmd.op === 'joinHost',
        });
        // Keep invitation secrets out of the URL after successful admission.
        if (cmd.op === 'joinHost') history.replaceState(null, '', location.pathname + location.search);
      }
      // An intentional host exit must not silently restore supervision if Wi-Fi returns.
      // The explicit return button reloads the page and restores this tab's credential.
      if (r.ok && cmd.op === 'leave' && state?.isHost) {
        setTicket(null);
        socket.disconnect();
      }
      return r.ok;
    } finally {
      setBusy(false);
    }
  }
  async function exitChild() {
    if (!state || state.isHost || exiting.current) return;
    exiting.current = true;
    const previous = saved();
    const waiting = state.status === 'waiting';
    setChildLeft(!waiting);
    setChildAdmitted(false);
    setChildInvite(state.roomId);
    history.replaceState(null, '', inviteUrl(state.roomId));
    setState(null);
    setTicket(null);
    setOnline(false);
    setError('');
    remember(null);
    resetDevices();
    const result = await send({ op: 'leave' });
    if (!result.ok && previous && !previous.isHost && previous.roomId === state.roomId)
      withdraw.current = previous;
    socket.disconnect();
    exiting.current = false;
    socket.connect();
  }
  function home() {
    setState(null);
    setChildInvite(null);
    setChildLeft(false);
    setChildAdmitted(false);
    setTicket(null);
    setError('');
    remember(null);
    history.replaceState(null, '', location.pathname + location.search);
    if (!signedIn || !socket.connected) {
      socket.disconnect();
      socket.connect();
    }
  }
  return {
    email,
    signedIn,
    mediaProfile,
    demoMediaAvailable,
    localRecovery,
    testEmail,
    state,
    online,
    busy,
    error,
    setError,
    ticket,
    command,
    home,
    childInvite,
    childLeft,
    childAdmitted,
    exitChild,
    rejoin: () => setChildLeft(false),
    retry: () => {
      if (!socket.connected && !exiting.current) socket.connect();
    },
  };
}
