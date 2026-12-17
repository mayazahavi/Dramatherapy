export type Point = [number, number]
type Entry = {
  id: string
  stage: boolean
  size: number
  body: boolean
  compact?: boolean
  pairedWith?: string
}
export type Slot = Entry & {
  x: number
  y: number
  w: number
  h: number
  face: number
  label: number
  bodyHeight: number
  cushionWidth?: number
}
type Box = Pick<Slot, 'w' | 'h'>
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export function project([x, y]: Point, b: Box, W: number, H: number): Point {
  return [
    b.w / 2 + 4 + (clamp(x, 0, 100) * (W - b.w - 8)) / 100,
    b.h / 2 + 4 + (clamp(y, 0, 100) * (H - b.h - 8)) / 100,
  ]
}
export function unproject([x, y]: Point, b: Box, W: number, H: number): Point {
  return [
    Math.round(clamp((100 * (x - b.w / 2 - 4)) / (W - b.w - 8), 0, 100)),
    Math.round(clamp((100 * (y - b.h / 2 - 4)) / (H - b.h - 8), 0, 100)),
  ]
}
type Region = Box & { x: number; y: number }
export function chairWidth([w, h]: Point) {
  return Math.min(w * 0.21, h * 0.49)
}
export function chairRegion(
  span: Point,
  center: number,
  top: number,
  chair: { x: number; y: number },
): Region {
  const [width, height] = span
  const w = chairWidth(span)
  const h = w * 1.21
  const label = 24
  return {
    w,
    h: h + label,
    x: center + ((width - w) * (chair.x - 50)) / 100,
    y: top + (h + label) / 2 + ((height - h) * chair.y) / 100,
  }
}
const collides = (a: Region, b: Region) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 2
const bounded = (a: Slot, W: number, H: number) => ({
  ...a,
  x: clamp(a.x, a.w / 2 + 4, W - a.w / 2 - 4),
  y: clamp(a.y, a.h / 2 + 4, H - a.h / 2 - 4),
})
// Reflow in stage-local pixels on resize. A single roster key always maps to one position.
export function arrange(
  W: number,
  H: number,
  roster: Entry[],
  open: boolean,
  center: string,
  positions: Record<string, Point>,
  roles: readonly { id: string; slot?: number }[] = [],
  chair?: Region,
  theater = { height: H, offset: 0 },
): Slot[] {
  const cast = roster.filter((p) => p.stage),
    seats = roster.filter((p) => !p.stage && p.id !== center)
  // The actor takes the character's place. The audience stays in roster order.
  const rank = new Map(roles.map((q, i) => [q.id, q.slot ?? i]))
  cast.sort((a, b) => (rank.get(a.id) ?? roles.length) - (rank.get(b.id) ?? roles.length))
  const portrait = (open || W < 620) && H > W * 1.12
  const n = seats.length,
    m = cast.length,
    narrow = W < 570,
    cols = Math.max(1, m)
  // Keep the double beside its partner without reordering other actors.
  for (const twin of cast.filter((q) => q.pairedWith)) {
    const target = cast.find((q) => q.id === twin.pairedWith)
    if (!target) continue
    cast.splice(cast.indexOf(twin), 1)
    const index = cast.indexOf(target)
    if (cast.length === 2) {
      // Reserve the centre gap for the double on either side of a role exchange.
      cast.splice(1, 0, twin)
    } else cast.splice(index + 1, 0, twin)
  }
  const label = clamp(Math.round(W * 0.036), 18, 26)
  const seatRows = portrait && n > 5 ? 2 : 1,
    seatCols = Math.max(1, Math.ceil(n / seatRows))
  // The deck in playhouse.webp spans 54-69% of the full theater, including
  // the area under floating controls. The field itself excludes those controls.
  const baseline = theater.height * (seatRows === 2 ? 0.61 : 0.635) - theater.offset
  const seating = portrait ? Math.min(H - baseline, H * (seatRows === 2 ? 0.38 : 0.265)) : 0
  const cropped = W / theater.height < 0.8
  let slotWidth = portrait
    ? Math.min((W * (cropped ? 0.9 : 0.69)) / cols, W * 0.435)
    : Math.min((W * (m > 4 ? 0.68 : 0.81)) / cols, W * 0.267)
  // Reserve the chair's footprint in the row. Searching radially for room
  // would otherwise put the cast above the floor or down among the seats.
  let beforeChair = 0
  if (chair && m) {
    const margin = W * (cropped ? 0.065 : 0.17)
    const left = chair.x - chair.w / 2 - margin - 1
    const right = W - chair.x - chair.w / 2 - margin - 1
    let best = 0
    for (let i = 0; i <= m; i++) {
      const pitch = Math.min(slotWidth, i ? left / i : Infinity, i < m ? right / (m - i) : Infinity)
      // Keep a pair together if they can fit on one side.
      const score = pitch * (cast[i]?.pairedWith ? 0.48 : 1)
      if (score > best) {
        best = score
        beforeChair = i
      }
    }
    if (beforeChair) slotWidth = Math.min(slotWidth, left / beforeChair)
    if (beforeChair < m) slotWidth = Math.min(slotWidth, right / (m - beforeChair))
  }
  const castFace = Math.max(
    Math.min(16, slotWidth * 0.55),
    Math.min(
      130,
      slotWidth * (portrait ? 0.555 : 0.52),
      (baseline - label * 1.6 - 8) / 2.695,
      H * (portrait ? 0.255 : 0.202),
    ),
  )
  const preferredFace = portrait
    ? Math.min(125, ((W - 12) * 0.81) / seatCols, (seating / seatRows) * 0.81 - label - 5)
    : Math.min(124, H * 0.18, ((W - 16) / Math.max(n, 1)) * 0.8)
  const lower = Math.max(16, preferredFace)
  const base = Math.min(
    158,
    H * 0.226,
    W * (portrait ? (n > 7 ? 0.178 : n > 5 ? 0.214 : 0.261) : n > 7 ? 0.146 : 0.185),
  )
  const make = (scale: number, castScale = 1) => {
    const actorFace = castFace * castScale
    const slots = roster.map((p) => {
      const i = (p.stage ? cast : seats).findIndex((q) => q.id === p.id)
      const middle = p.id === center && !p.stage
      const face = p.stage
        ? actorFace * (p.pairedWith ? 0.9 : 1)
        : (open && !middle ? lower : base * (middle ? 1.05 : 1)) * scale
      const bodyHeight = p.stage && p.body ? face * 1.13 * p.size : p.compact ? face * 0.65 : 0
      const text = p.stage
        ? Math.min(44, Math.max(22, label * 1.6))
        : open && !middle
          ? Math.min(label, 21)
          : label
      // Reserve equal space down to the feet, even for a smaller double.
      const h = (p.stage && p.body ? actorFace * 2.695 : face + bodyHeight) + text + 3
      const w = p.stage
        ? Math.min(slotWidth - 4, Math.max(face * (p.pairedWith ? 1.32 : 1.65), 60))
        : open && !middle
          ? Math.max(20, Math.min((W - 14) / seatCols - 5, face * 1.65))
          : Math.max(face, Math.min(face * 1.32, 164))
      const cushionWidth = open && !p.stage && !middle
        ? Math.min((W - 12) / seatCols * 0.90, face * 1.6, H * 0.28)
        : undefined
      let x = W * 0.5,
        y = H * 0.5
      if (p.stage) {
        x = chair
          ? chair.x + (i < beforeChair ? -1 : 1) * (chair.w / 2 + 1) + (i - beforeChair + 0.5) * slotWidth
          : W / 2 + (i - (m - 1) / 2) * slotWidth
        y = baseline - h / 2
      } else if (cushionWidth) {
        // Symmetric arc in the usable field. The last row is centered independently.
        const row = Math.floor(i / seatCols)
        const count = Math.min(seatCols, n - row * seatCols)
        const t = count === 1 ? 0 : 1 - 2 * (i % seatCols) / (count - 1)
        const pitch = Math.min((W - 12) / count, Math.max(w + 4, cushionWidth + 4, W * 0.344))
        x += t * pitch * (count - 1) / 2
        // The 250:140 cushion extends 73% of its height below the name tag.
        const below = Math.max(h / 2, (face - text) / 2 + cushionWidth * 0.56 * 0.73)
        const rowBottom = H - (seatRows - row - 1) * seating / seatRows
        const arc = count > 2 ? H * (portrait ? 0.01 : 0.044) * t * t : 0
        y = rowBottom - Math.max(below + 5, seatRows === 2 ? 0 : H * 0.105) - arc
      } else if (!middle) {
        const a = (i * Math.PI * 2) / Math.max(n, 1) + (n === 2 ? Math.PI / 2 : 0)
        // Start at twelve o'clock and seat the roster clockwise in screen coordinates.
        x += W * (narrow ? 0.368 : 0.31) * Math.sin(a)
        y -= H * 0.345 * Math.cos(a)
      }
      return bounded({ ...p, x, y, w, h, face, label: text, bodyHeight, cushionWidth }, W, H)
    })
    // Test the pair where it will actually stand before scaling the audience.
    const twin = slots.find(p => p.pairedWith)
    const lead = twin && slots.find(p => p.id === twin.pairedWith)
    if (twin && lead && !positions[lead.id] && !positions[twin.id]) {
      const gap = Math.min((lead.w + twin.w) / 2 + 5, slotWidth)
      if (m === 2 && !chair) lead.x = (W - gap) / 2
      if (!chair || cast[beforeChair]?.id !== twin.id) twin.x = lead.x + gap
      twin.y = twinHeight(lead, twin)
    }
    return slots
  }
  function twinHeight(actor: Slot, twin: Slot) {
    // With the body hidden, align the face with the actor's face instead.
    const rise = twin.body
      ? Math.min(theater.height * 0.012, twin.face * 0.14)
      : actor.bodyHeight + (actor.face - twin.face) / 2 - (actor.h - twin.h) / 2
    return Math.max(twin.h / 2 + 4, actor.y - rise)
  }
  let scale = 1
  let result = make(scale)
  // Fit the audience below the deck without shrinking the actors.
  for (
    let k = 1;
    k < 18 && result.some((a, i) =>
      result.slice(i + 1).some((b) => collides(a, b)) ||
      (!a.stage && chair && chair.y + chair.h / 2 <= H * 0.72 && collides(a, chair)));
    k++
  ) {
    scale = 1 - k * 0.042
    result = make(scale)
  }
  // If a chair is still hidden after moving the actors, retry with a smaller
  // cast. Keep the audience scale and the shared positions unchanged.
  for (const castScale of [1, 0.9, 0.8, 0.7, 0.6]) {
    if (castScale < 1) result = make(scale, castScale)
    place(result)
    if (!chair || !result.some(p => p.stage && collides(p, chair))) break
  }
  return result

  function place(result: Slot[]) {
    // Process drops in stage order so a swap does not change collision priority.
    // Resolve each double's position together with the target's own move.
    const byId = new Map(result.map((q) => [q.id, q]))
    for (const entry of [...cast, ...seats]) {
      const a = byId.get(entry.id)!
      if (a.pairedWith && byId.has(a.pairedWith)) continue
      const twin = a.stage && result.find((q) => q.pairedWith === a.id)
      const pos = positions[a.id]
      const obstructed = (slot: Slot) => slot.stage && !!chair && collides(slot, chair)
      if (!pos && (!twin || !positions[twin.id]) && !obstructed(a)) continue
      const gap = twin ? (a.w + twin.w) / 2 + 5 : 0
      const [x, y] = pos ? project(pos, a, W, H) : [a.x, a.y]
      // Avoid covering a peer on a drop. Try the nearest free point, leaving
      // the original seat available if no candidate fits at this resolution.
      const valid = (slot: Slot) =>
        !obstructed(slot) && !result.some((b) => a !== b && twin !== b && collides(slot, b))
      for (let r = 0; r <= Math.max(W, H); r += Math.max(6, Math.min(W, H) / 48)) {
        let found = false
        for (let j = 0; j < (r ? 24 : 1); j++) {
          const t = (Math.PI * j) / 12
          const candidate = bounded({ ...a, x: x + r * Math.cos(t), y: y + r * Math.sin(t) }, W, H)
          if (!valid(candidate)) continue
          if (twin) {
            const hint = positions[twin.id]
            const preferredX = hint ? project(hint, twin, W, H)[0] : twin.x
            const side = preferredX < candidate.x ? -1 : 1
            const adjacent = [side, -side]
              .map((s) => {
                const x = candidate.x + s * gap
                // A small step upstage keeps the double behind the actor. Fall
                // back to a level pair when the row above is already occupied.
                const y = twinHeight(candidate, twin)
                const raised = bounded({ ...twin, x, y }, W, H)
                return !twin.body || valid(raised) ? raised : bounded({ ...twin, x, y: candidate.y }, W, H)
              })
              .find((q) => !collides(q, candidate) && valid(q))
            if (!adjacent) continue
            twin.x = adjacent.x
            twin.y = adjacent.y
          }
          a.x = candidate.x
          a.y = candidate.y
          found = true
          break
        }
        if (found) break
      }
    }
  }
}

// Participants drag onto a marked spot. Facilitators can also drop a double
// anywhere on the stage while the dedicated tool is active.
export function doubleTargets(lead: Slot, cast: Slot[], width: number, audienceTop: number, chair?: Region) {
  const h = Math.min(lead.h * 0.62, audienceTop - 8)
  const w = clamp(lead.face * 0.95, 54, 114)
  const y = clamp(lead.y - lead.face * 0.12, h / 2 + 4, audienceTop - h / 2 - 4)
  const sides = [-1, 1].map(side => {
    const x = lead.x + side * (lead.face / 2 + 6 + w / 2)
    return { x, y, w, h }
  }).filter(box =>
    box.x - w / 2 >= 2 && box.x + w / 2 <= width - 2 &&
    !cast.some(actor => actor !== lead && collides(box, actor)) &&
    (!chair || !collides(box, chair))
  )
  if (sides.length) return sides
  // In portrait there may be no gap between neighbours. Mark the space
  // directly above the lead, or the lead's name if the top row is full.
  const above = { x: lead.x, y: Math.max(26, lead.y - lead.h / 2 - 28), w: Math.min(w, 80), h: 44 }
  if (cast.some(actor => actor !== lead && collides(above, actor)) || (chair && collides(above, chair)))
    above.y = lead.y - lead.h / 2 + 22
  return [above]
}

export function swapButton(cast: Slot[], W: number, audienceTop: number, chair?: Region, occupied = cast) {
  const x = (cast[0].x + cast[1].x) / 2
  const upper = Math.min(...cast.map(s => s.y - s.h / 2))
  const options = [
    { x, y: upper + Math.min(cast[0].h, cast[1].h) / 6 },
    { x, y: upper - 26 },
    { x: W / 2, y: 24 },
    { x: W - 26, y: 24 },
    { x: 26, y: 24 },
  ]
  return options.find(point => {
    const box = { ...point, w: 40, h: 40 }
    return point.y >= 22 && point.y + 22 < audienceTop &&
      !occupied.some(actor => collides(box, actor)) && (!chair || !collides(box, chair))
  })
}

// Place the passing item towards the inside of the ring. Test its label as well as
// the artwork so that the recipient's name and nearby video remain visible.
export function handoffPoint(
  W: number,
  H: number,
  slots: Slot[],
  recipient: Slot | undefined,
  caption: boolean,
  scale = 1,
) {
  const width = clamp(W * 0.071, 32, 72) * clamp(scale, 0.75, 1.25),
    label = caption ? 22 : 0
  const center = { x: W / 2, y: H * 0.5, width }
  if (!recipient) return center
  const direction = Math.atan2(H / 2 - recipient.y, W / 2 - recipient.x)
  const halfW = width * (caption ? 0.75 : 0.5) + 4,
    halfH = (width + label) / 2 + 4
  for (let r = recipient.face / 2; r < Math.max(W, H); r += 6) {
    for (const degrees of [0, -22, 22, -45, 45, -65, 65, -90, 90, -120, 120, 180]) {
      const angle = direction + (degrees * Math.PI) / 180
      const x = recipient.x + Math.cos(angle) * r
      const y = recipient.y + Math.sin(angle) * r
      if (x < halfW || x > W - halfW || y < halfH || y > H - halfH) continue
      if (
        slots.every(
          (a) => Math.abs(a.x - x) >= a.w / 2 + halfW || Math.abs(a.y - y) >= a.h / 2 + halfH,
        )
      )
        return { x, y: y - label / 2, width }
    }
  }
  return center
}
