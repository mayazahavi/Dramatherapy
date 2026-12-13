import type { DrawStroke } from './director-types.js'

type Stroke = Pick<DrawStroke, 'group' | 'author' | 'points' | 'scale' | 'rotation' | 'pivot'>

// Keep the remaining lines of a transformed drawing anchored around its original centre.
export function removeLine<T extends Stroke>(lines: T[], removed: T): T[] {
  const rest = lines.filter(line => line !== removed)
  if (removed.pivot || ((removed.scale ?? 1) === 1 && !removed.rotation)) return rest
  const same = (line: T) => line.author === removed.author && line.group === removed.group
  if (!rest.some(same)) return rest
  const points = lines.filter(same).flatMap(line => line.points)
  const centre = (axis: number) => {
    const values = points.map(point => point[axis])
    return (Math.min(...values) + Math.max(...values)) / 2
  }
  const pivot: [number, number] = [centre(0), centre(1)]
  return rest.map(line => same(line) ? { ...line, pivot } : line)
}
