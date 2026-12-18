import type { Snapshot } from './room';
import type { Permission } from './director';

export function childActions(r: Snapshot) {
  const { director: d, selfId: id } = r;
  const me = r.people.find((p) => p.id === id);
  const allowed = (k: Permission) => d.overrides[id]?.[k] ?? d.permissions[k];
  const active =
    !!me?.online &&
    !r.isHost &&
    r.started &&
    r.status === 'active' &&
    r.people.some((p) => p.isHost && p.supervising);
  const play = active && !d.activityPaused && !d.warmupPaused;
  const actor = d.cast.find((p) => p.id === id);
  const shadow = d.double?.id === id && d.double.accepted && d.double.approved;
  const body = !!me?.stage || !!(shadow && d.double?.body);
  const audience = d.stageOpen && !!d.cast.length && !body;
  const passing = d.phase !== 'stage' && ['ball', 'object'].includes(d.warmup);
  const round = !passing && (d.phase === 'sharing' || d.phase === 'checkin' || d.warmup === 'stick');
  const directing = play && d.lead === id && d.leadDirecting && allowed('role');
  const props = play && d.stageOpen && allowed('props');
  const draw = play && d.stageOpen && allowed('draw');
  const background = play && d.stageOpen && allowed('background') && (!audience || allowed('draw'));
  const motion = d.phase === 'warmup' && d.warmup === 'motion' && allowed('warmup');
  const improvising = d.phase === 'warmup' && d.warmup === 'theatre' && (d.turn === id || d.improvPartner === id);
  const pose = play && allowed('warmup') && (body || motion || improvising);
  const size = play && r.exercise && !!me?.stage && allowed('size');
  const joinStage =
    play &&
    d.stageOpen &&
    d.phase === 'stage' &&
    !r.workshop?.enabled &&
    !body &&
    !shadow &&
    !d.swapBusy &&
    d.double?.id !== id &&
    !d.roleInvites?.some((q) => q.id === id) &&
    (d.cast.length > 0 || !r.people.some((p) => p.stage)) &&
    allowed('role') &&
    allowed('move') &&
    d.movement !== 'locked';
  const move =
    play &&
    !shadow &&
    allowed('move') &&
    !audience &&
    d.movement !== 'locked' &&
    (d.movement === 'free' || (!d.stageOpen && (!d.centerId || d.centerId === id)));
  const other = d.cast.some((a) => a.id !== id && r.people.some((p) => p.id === a.id && p.online));
  const swap = play && !!actor && !d.swapBusy && !d.swap && !d.double?.requestedHost && other && allowed('swap');
  const hostDoubles = play && !!actor && d.phase === 'stage' && d.stageOpen && allowed('double') &&
    !d.doubleBusy && !d.double && !d.swapBusy && !d.swap
    ? r.people.filter(p => p.online && p.isHost && p.supervising)
    : [];
  const double = play && !actor && !d.doubleBusy && !d.double && other && allowed('double');
  const canInviteDouble = (who: string) =>
    directing && d.phase === 'stage' && d.stageOpen && allowed('double') &&
    !d.doubleBusy && !d.double && !d.swapBusy && !d.swap &&
    !d.roleInvites?.some(q => q.id === who) &&
    r.people.some(p => p.id === who && p.online && !p.stage && !p.isHost && p.id !== id);
  const pass = play && passing && d.turn === id && d.pass !== 'guided' && !d.catchUntil && allowed('warmup');
  return {
    active,
    play,
    actor,
    body,
    round,
    passing,
    directing,
    props,
    draw,
    background,
    pose,
    motion: play && motion,
    size,
    joinStage,
    move,
    swap,
    hostDoubles,
    double,
    canInviteDouble,
    pass,
    shadow,
  };
}
