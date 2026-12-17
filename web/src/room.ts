import { useEffect, useRef, useState } from 'react';
import { resetDevices } from './devices';
import type { WorkshopState } from './Workshop';
import { io } from 'socket.io-client';
import { mediaKeys } from './mediaKey';
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
export type Scene = 'studio' | 'classroom' | 'garden' | 'home';
export interface Person {
  id: string;
  name: string;
  summaryAlias?: string;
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
  tools?: ReturnType<import('../../server/src/sessionTools').SessionTools['view']>;
  director: import('./director').Director;
  seeded: boolean;
  demoMedia?: boolean;
  hostInvite?: string;
  guestInvite?: string;
  personalInvites?: { id: string; expiresAt: number }[];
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
  secret: ArrayBuffer;
  url: string;
  token: string;
  generation: string;
}
export type Cmd = { op: string; [key: string]: unknown };
export type Availability = 'ready' | 'early' | 'ended' | 'invalid' | 'retry';
export type Staff = {
  id: string;
  role: 'therapist' | 'admin';
  name: string;
  address: string;
  scheduling: boolean;
};
type Reply = {
  data?: unknown;
  staff?: Staff;
  securityAdmin?: boolean;
  ok: boolean;
  error?: string;
  roomId?: string;
  selfId?: string;
  token?: string;
  availability?: Availability;
  image?: string;
};
type Cred = { roomId: string; token: string; isHost: boolean; guestInvite?: string };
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
export const send = (cmd: Cmd): Promise<Reply> =>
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
export const notifyMedia = (generation: string) => socket.emit('media:connected', { generation, protection: 'e2ee-v1' });
export function useBackdrop(id: string | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; image: string }>();
  useEffect(() => {
    setLoaded(undefined);
    if (!id) return;
    let canceled = false;
    void send({ op: 'getBackdrop', id }).then(({ image }) => {
      if (image && !canceled) setLoaded({ id, image });
    });
    return () => {
      canceled = true;
    };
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
  const accountEntry = useRef(/^#(?:activate|reset)=/.test(location.hash));
  const [childLeft, setChildLeft] = useState(false);
  const [childAdmitted, setChildAdmitted] = useState(false);
  const exiting = useRef(false);
  const withdraw = useRef<Cred | null>(null);
  const [localRecovery, setLocalRecovery] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [email, setEmail] = useState('');
  const [staff, setStaff] = useState<Staff>();
  const [managed, setManaged] = useState(false);
  const [hardened, setHardened] = useState(false);
  const [securityAdmin, setSecurityAdmin] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [mediaProfile, setMediaProfile] = useState<string>('');
  const [demoMediaAvailable, setDemoMediaAvailable] = useState(false);
  const [incompatibleServer, setIncompatibleServer] = useState(false);
  const [state, setState] = useState<Snapshot | null>(null),
    [online, setOnline] = useState(socket.connected),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [ticket, setTicket] = useState<Ticket | null>(null);
  useEffect(() => {
    let live = true;
    let mediaAllowed = false;
    const keys = mediaKeys(socket);
    let pendingKey = 0;
    function clearMedia() {
      pendingKey++;
      keys.clear();
      setTicket(null);
    }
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
      const sameEntry =
        !inv.host &&
        !accountEntry.current &&
        (childLink() === null || (!c?.isHost && (c?.guestInvite ?? c?.roomId) === inv.roomId));
      if (c && (temporary || sameEntry)) {
        const r = await send({ op: 'resume', roomId: c.roomId, token: c.token });
        if (!current()) return;
        if (!r.ok) {
          remember(null);
          setState(null);
          if (c.isHost) setError(r.error || 'המפגש אינו זמין.');
          else {
            setChildInvite(c.guestInvite ?? c.roomId);
            setChildAdmitted(false);
            resetDevices();
          }
        } else if (r.token) remember({ ...c, token: r.token });
      }
      if (current()) setOnline(true);
    };
    const disconnected = (reason: string) => {
      mediaAllowed = false;
      setEmail('');
      setOnline(false);
      setStaff(undefined);
      setSecurityAdmin(false);
      setSignedIn(false);
      clearMedia();
      if (reason === 'io server disconnect' && live && !exiting.current) socket.connect();
    };
    const update = (v: Snapshot) => {
      if (exiting.current) return;
      mediaAllowed = v.status === 'active' && v.started && (!v.seeded || !!v.demoMedia);
      setState(v);
      if (!v.isHost && v.status !== 'removed' && v.status !== 'ended')
        setChildAdmitted(v.status === 'active' || v.status === 'paused');
      if (!mediaAllowed) clearMedia();
      if (['removed', 'ended'].includes(v.status)) {
        remember(null);
        if (!v.isHost) resetDevices();
      }
    };
    const mediaTicket = async (value: (Omit<Ticket, 'secret'> & { first: boolean }) | null) => {
      clearMedia();
      if (!value || !mediaAllowed || exiting.current) return;
      const attempt = pendingKey;
      try {
        const secret = await keys.receive(value.generation, value.first === true);
        if (live && socket.connected && attempt === pendingKey && mediaAllowed && !exiting.current)
          setTicket({ ...value, secret });
      } catch {
        if (live && socket.connected && attempt === pendingKey && !exiting.current) {
          setError('לא הצלחנו להפעיל הצפנה לשיחה. נסו לרענן את הדף בדפדפן מעודכן.');
          lostMedia(value.generation);
        }
      }
    };
    const updateMediaProfile = (profile: string, demoMedia: boolean, roomProtocol?: number) => {
      // Vite updates the client even if the previous dev API is still running.
      setIncompatibleServer(import.meta.env.DEV && roomProtocol !== 4);
      setMediaProfile(profile);
      setDemoMediaAvailable(demoMedia === true);
    };
    const revoked = () => {
      remember(null);
      mediaAllowed = false;
      clearMedia();
      setState(null);
      setStaff(undefined);
      setSecurityAdmin(false);
      setSignedIn(false);
      resetDevices();
      setError('הגישה לחשבון השתנתה. יש להתחבר מחדש.');
    };
    const draftError = () => setError('לא ניתן להכין טיוטה כרגע. אפשר להמשיך במפגש.');
    socket.on('draft:error', draftError);
    socket.on('staff:profile', setStaff);
    socket.on('staff:managed', setManaged);
    socket.on('staff:hardened', setHardened);
    socket.on('staff:revoked', revoked);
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
      keys.dispose();
      window.removeEventListener('hashchange', hashChanged);
      socket.off('draft:error', draftError);
      socket.off('staff:profile', setStaff);
      socket.off('staff:managed', setManaged);
      socket.off('staff:hardened', setHardened);
      socket.off('staff:revoked', revoked);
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
      const inRoom = state && (state.status === 'active' || state.status === 'paused');
      const r = await send(
        inRoom
          ? {
              ...cmd,
              roomId: state.roomId,
              actionId: crypto.randomUUID(),
              ...(cmd.op === 'director' && ['turn', 'objectLook', 'catch'].includes(String(cmd.action))
                ? { turnSeq: state.director.turnSeq }
                : {}),
            }
          : cmd,
      );
      if (r.ok && (cmd.op === 'signIn' || (cmd.op === 'passkeyFinish' && !cmd.joinHost))) {
        setSignedIn(true);
        setStaff(r.staff);
        setSecurityAdmin(r.securityAdmin === true);
        const login = cmd.credential as { username?: string } | undefined;
        setEmail(cmd.op === 'passkeyFinish' ? String(cmd.username ?? '') : login?.username || '');
      }
      if (r.ok && cmd.op === 'signOut') {
        setSignedIn(false);
        setStaff(undefined);
        setSecurityAdmin(false);
        setEmail('');
      }
      if (!r.ok) setError(r.error || 'הפעולה לא התבצעה.');
      else if (r.token && r.roomId) {
        remember({
          token: r.token,
          roomId: r.roomId,
          ...(cmd.op === 'join' && typeof cmd.roomId === 'string' && cmd.roomId !== r.roomId
            ? { guestInvite: cmd.roomId }
            : {}),
          isHost: cmd.op === 'create' || cmd.op === 'joinHost' || (cmd.op === 'passkeyFinish' && !!cmd.joinHost),
        });
        // Keep invitation secrets out of the URL after successful admission.
        if (cmd.op === 'joinHost' || (cmd.op === 'passkeyFinish' && cmd.joinHost) || (cmd.op === 'join' && cmd.roomId !== r.roomId))
          history.replaceState(null, '', location.pathname + location.search);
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
  async function passkeyLogin(credential: { username: string; password: string; siteKey: string; enrollmentCode?: string },
    joinHost?: { roomId: string; invitation: string; name: string }) {
    setBusy(true);
    setError('');
    const connection = socket.id;
    const current = () => socket.connected && socket.id === connection;
    try {
      const { browserSupportsWebAuthn, startRegistration, startAuthentication } = await import('@simplewebauthn/browser');
      if (!browserSupportsWebAuthn()) {
        setError('המכשיר או הדפדפן אינם תומכים באימות Passkey. יש לפנות למנהל המערכת.');
        return false;
      }
      if (!current()) return false;
      const begin = await send({ op: 'passkeyBegin', credential });
      if (!begin.ok) {
        setError(begin.error || 'לא ניתן להתחיל אימות Passkey');
        return false;
      }
      if (!current()) return false;
      const ceremony = begin.data as
        { kind: 'registration'; options: PublicKeyCredentialCreationOptionsJSON } |
        { kind: 'authentication'; options: PublicKeyCredentialRequestOptionsJSON } | undefined;
      if (!ceremony || !['registration', 'authentication'].includes(ceremony.kind)) throw Error();
      const response = ceremony.kind === 'registration'
        ? await startRegistration({ optionsJSON: ceremony.options })
        : await startAuthentication({ optionsJSON: ceremony.options });
      if (!current()) { setError('החיבור השתנה. יש להתחיל את האימות מחדש.'); return false; }
      return await command({ op: 'passkeyFinish', response, username: credential.username, ...(joinHost ? { joinHost } : {}) });
    } catch {
      if (current()) void send({ op: 'passkeyCancel' });
      setError('אימות Passkey בוטל או לא הצליח. נסו שוב במכשיר תומך.');
      return false;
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
    const returnLink = previous?.guestInvite || childInvite || state.roomId;
    setChildInvite(returnLink);
    history.replaceState(null, '', inviteUrl(returnLink));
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
    staff,
    managed,
    hardened,
    securityAdmin,
    signedIn,
    mediaProfile,
    demoMediaAvailable,
    incompatibleServer,
    localRecovery,
    testEmail,
    state,
    online,
    busy,
    error,
    setError,
    ticket,
    command,
    passkeyLogin,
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
