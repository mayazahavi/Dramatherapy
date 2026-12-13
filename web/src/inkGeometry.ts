export type Mark = {
  group?: string
  author?: string
  pivot?: [number, number]
  scale?: number
  rotation?: number
  points: [number, number][]
  tool?: string
}
export type Adjustment = { scale: number; rotation: number }
type Matrix = [number, number, number, number, number, number]
export const drawingKey = (line: Mark) => (line.author ?? '') + ':' + (line.group ?? 'legacy')

// Work from the original points every time. A word may span several pen strokes.
// Normalized coordinates alone would turn a quarter turn into a stretch.
export function inkMatrices(lines: Mark[], width: number, height: number, svg = false) {
  const results = new Map<string, Matrix>()
  const groups = new Map<string, Mark[]>()
  for (const line of lines) {
    const key = drawingKey(line)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(line)
  }
  for (const [key, marks] of groups) {
    const { scale = 1, rotation = 0 } = marks[0]
    if (scale === 1 && rotation === 0) continue
    const points = marks.flatMap(({ points, tool }) => {
      if (tool !== 'rect' && tool !== 'oval') return points
      const [x, y] = points[0], [u, v] = points[points.length - 1]
      return [...points, [x, v], [u, y]]
    })
    const xs = points.map(p => p[0] * width / 100)
    const ys = points.map(p => p[1] * height / 100)
    const pivot = marks[0].pivot
    const cx = pivot ? pivot[0] * width / 100 : (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = pivot ? pivot[1] * height / 100 : (Math.min(...ys) + Math.max(...ys)) / 2
    const angle = rotation * Math.PI / 180
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const rx = xs.map((x, i) => (x - cx) * cos - (ys[i] - cy) * sin)
    const ry = ys.map((y, i) => (xs[i] - cx) * sin + (y - cy) * cos)
    const fit = (values: number[], limit: number) =>
      (limit - 12) / (Math.max(...values) - Math.min(...values) || 1)
    const k = Math.min(scale, fit(rx, width), fit(ry, height))
    const place = (v: number[], center: number, limit: number) =>
      Math.max(6 - k * Math.min(...v), Math.min(center, limit - 6 - k * Math.max(...v)))
    const a = cos * k, b = sin * k
    const tx = place(rx, cx, width) - a * cx + b * cy
    const ty = place(ry, cy, height) - b * cx - a * cy
    results.set(key, svg
      ? [a, b * width / height, -b * height / width, a, tx * 100 / width, ty * 100 / height]
      : [a, b, -b, a, tx, ty])
  }
  return results
}
