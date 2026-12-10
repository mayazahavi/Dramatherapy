import { useEffect, useState } from 'react';
import type { WorkshopState } from './Workshop';
import { io } from 'socket.io-client';
export type Scene = 'studio' | 'classroom' | 'garden';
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
  swap: string | null;
}
export interface Ticket {
  url: string;
  token: string;
  generation: string;
}
export type Cmd = { op: string; [key: string]: unknown };
type Reply = { ok: boolean; error?: string; roomId?: string; selfId?: string; token?: string };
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
function saved(): Cred | null {
  try {
    return JSON.parse(sessionStorage.getItem(storage) || 'null');
  } catch {
    return null;
  }
}
export function useRoom() {
  const [localRecovery, setLocalRecovery] = useState(false);
  const [email, setEmail] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [mediaProfile, setMediaProfile] = useState<string>('');
  const [state, setState] = useState<Snapshot | null>(null),
    [online, setOnline] = useState(socket.connected),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [ticket, setTicket] = useState<Ticket | null>(null);
  useEffect(() => {
    let live = true;
    const connected = async () => {
      setOnline(true);
      const c = saved(),
        inv = invitation();
      if (c && !inv.host && (!inv.roomId || (!c.isHost && c.roomId === inv.roomId))) {
        const r = await send({ op: 'resume', roomId: c.roomId, token: c.token });
        if (live && !r.ok) {
          sessionStorage.removeItem(storage);
          setState(null);
          setError(r.error || 'המפגש אינו זמין.');
        }
      }
    };
    const disconnected = () => {
      setEmail('');
      setOnline(false);
      setSignedIn(false);
      setTicket(null);
    };
    const update = (v: Snapshot) => {
      setState(v);
      if (v.status !== 'active') setTicket(null);
      if (['removed', 'ended'].includes(v.status)) sessionStorage.removeItem(storage);
    };
    socket.on('connect', connected);
    socket.on('disconnect', disconnected);
    socket.on('state', update);
    socket.on('media:ticket', setTicket);
    socket.on('media:profile', setMediaProfile);
    socket.on('staff:localRecovery', setLocalRecovery);
    socket.connect();
    return () => {
      live = false;
      socket.off('connect', connected);
      socket.off('disconnect', disconnected);
      socket.off('state', update);
      socket.off('media:ticket', setTicket);
      socket.off('media:profile', setMediaProfile);
      socket.off('staff:localRecovery', setLocalRecovery);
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
        sessionStorage.setItem(
          storage,
          JSON.stringify({
            token: r.token,
            roomId: r.roomId,
            isHost: cmd.op === 'create' || cmd.op === 'joinHost',
          }),
        );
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
  function home() {
    setState(null);
    setTicket(null);
    setError('');
    sessionStorage.removeItem(storage);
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
    localRecovery,
    state,
    online,
    busy,
    error,
    setError,
    ticket,
    command,
    home,
  };
}
