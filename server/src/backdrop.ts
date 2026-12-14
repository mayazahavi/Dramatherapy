// Only the bounded, baseline JPEG produced by the browser canvas is accepted.
// This is a structural check, not an image decoder. Reject metadata, extra
// frames and trailing bytes instead of retaining arbitrary client payloads.
export function validBackdrop(image: unknown): image is string {
  if (
    typeof image !== 'string' ||
    image.length > 360_000 ||
    !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image)
  )
    return false
  const encoded = image.slice(23)
  const data = Buffer.from(encoded, 'base64')
  if (data.toString('base64') !== encoded) return false
  let frame = false,
    quantization = false,
    huffman = false
  for (let i = 2; i + 4 < data.length;) {
    if (data[i] !== 255) return false
    const tag = data[i + 1]
    const length = data.readUInt16BE(i + 2)
    const next = i + 2 + length
    if (length < 2 || next >= data.length) return false
    if (tag === 0xe0) {
      if (i !== 2 || length !== 16 || data.toString('latin1', i + 4, i + 9) !== 'JFIF\0') return false
    } else if (tag === 0xc0) {
      if (frame || length < 11 || data[i + 4] !== 8 || length !== 8 + 3 * data[i + 9]) return false
      const h = data.readUInt16BE(i + 5),
        w = data.readUInt16BE(i + 7)
      if (!w || !h || w > 1280 || h > 900) return false
      frame = true
    } else if (tag === 0xdb && length >= 67) quantization = true
    else if (tag === 0xc4 && length >= 20) huffman = true
    else if (tag === 0xda) {
      if (!frame || !quantization || !huffman || length < 8 || length !== 6 + 2 * data[i + 4])
        return false
      for (let j = next; j < data.length; j++) {
        if (data[j] !== 255) continue
        if (data[j + 1] === 0) {
          j++
          continue
        }
        return j > next && j === data.length - 2 && data[j + 1] === 0xd9
      }
      return false
    } else return false
    i = next
  }
  return false
}
