export const permissionKeys = [
  'move',
  'role',
  'swap',
  'double',
  'size',
  'props',
  'draw',
  'background',
  'warmup',
] as const
import type { Director, Permission } from '../../server/src/director-types'
export type {
  Permission,
  Permissions,
  Phase,
  Movement,
  Warmup,
  Role,
  Prop,
  DrawStroke,
  Drawing,
  Director,
} from '../../server/src/director-types'
export const can = (d: Director, id: string, key: Permission) =>
  d.overrides[id]?.[key] ?? d.permissions[key]
export const directs = (d: Director, id: string, target: string, key: 'move' | 'draw' | 'props') =>
  !!d.leadDirecting &&
  d.lead === id &&
  target !== id &&
  d.stageOpen &&
  !d.activityPaused &&
  d.cast.some((actor) => actor.id === target) &&
  can(d, id, 'role') &&
  can(d, id, key) &&
  (key === 'move' ? d.movement !== 'locked' : d.artConsent.includes(target))
export const direct = (action: string, payload: Record<string, unknown> = {}) => ({
  op: 'director',
  action,
  ...payload,
})
export const faceChoices: Record<string, { icon: string; label: string }> = {
  joy: { icon: '🙂', label: 'שמחה' },
  surprise: { icon: '😮', label: 'הפתעה' },
  sad: { icon: '😢', label: 'עצב' },
  calm: { icon: '😌', label: 'רוגע' },
}
/* All director commands via direct(action,payload) below.
 settings {title?,capacity?,duration?,hosts?,startsAt?,mode?,permissions?} (also top-level create)
 invite {value:'revoke'|'regenerate'}, transfer {id}, canEnd {value:boolean}
 permission {key:Permission,value:boolean|null,id?:string}, all {value:boolean,id?}, restore {id?}, remove {id}
 requestAV {id,device:'mic'|'camera',on:boolean}, dismissAV {}
 phase {value:Phase}, stageOpen {value:boolean}, center {id:string|''}, movement {value:Movement}, position {id,x,y}, circle {}
 question {value:string}, turn {id}, warmup {value:Warmup}, instruction {value:string}, pass {value:'free'|'guided'}, warmupPaused {value:boolean}, resetWarmup {}, pose {id,value:string}
 launch {lead:string,cast:Role[]}, addActor {id,role}, removeActor {id}, role {id,value:string}, pauseActivity {value:boolean}, endActivity {value:'stage'|'circle'}
 replaceActor {id,next}, resetPositions {}, resetSizes {}
 leadDirecting {id:lead,value:boolean}, inviteActor {id,role}, cancelRole {id}, respondRole {ref,value:boolean}
 roleBreak {value:boolean}, declineRole {}, artConsent {value:boolean}
 swap {from,to,asRequest?}, approveSwap {}, acceptSwap {}, cancelSwap {}, restoreRoles {}
 double {id,target,body:boolean,asRequest?}, approveDouble {}, acceptDouble {}, stopDouble {}, doubleBody {value:boolean}
 chair {visible?,name?,x?,y?}, prop {kind,target?,x?,y?,color?,label?,scale?,rotation?}, editProp {id,target?,x?,y?,color?,label?,scale?,rotation?}, removeProp {id}, clearProps {}
 drawing {target,strokes:DrawStroke[]}, object {value:string}, alias {value:string}
 Existing op:'size' and op:'scene'; drawing and cloth via op:'workshop' unchanged. x/y 0-100, size multipliers.
*/
