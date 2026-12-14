const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value >>> 0
})

function pngCrc(bytes: Uint8Array, start: number, end: number) {
  let crc = 0xffffffff
  for (let index = start; index < end; index += 1) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[index]) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}

const text = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))

export function imageFormat(bytes: Uint8Array) {
  if (bytes.length < 30) return
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const validSize = (width: number, height: number) => width > 0 && height > 0 && width <= 2048 && height <= 2048
  if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 && text(bytes, 12, 16) === 'IHDR') {
    if (!validSize(data.getUint32(16), data.getUint32(20))) return
    let imageData = false
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const size = data.getUint32(offset)
      const type = text(bytes, offset + 4, offset + 8)
      const end = offset + 12 + size
      if (end > bytes.length || pngCrc(bytes, offset + 4, end - 4) !== data.getUint32(end - 4)) return
      offset = end
      if (type === 'IDAT' && size) imageData = true
      if (type === 'IEND' && size === 0 && offset === bytes.length && imageData) return 'png'
    }
    return
  }
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP' && data.getUint32(4, true) + 8 === bytes.length) {
    let imageData = false
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const type = text(bytes, offset, offset + 4)
      const size = data.getUint32(offset + 4, true)
      const body = offset + 8
      offset = body + size + (size & 1)
      if (offset > bytes.length || type === 'ANIM' || type === 'ANMF') return
      if (type === 'VP8 ' && size >= 10 && text(bytes, body + 3, body + 6) === '\x9d\x01\x2a') {
        imageData = validSize(data.getUint16(body + 6, true) & 0x3fff, data.getUint16(body + 8, true) & 0x3fff)
      }
      if (type === 'VP8L' && size >= 5 && bytes[body] === 0x2f) {
        const dimensions = data.getUint32(body + 1, true)
        imageData = validSize((dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1)
      }
      if (offset === bytes.length && imageData) return 'webp'
    }
    return
  }
  if (data.getUint16(0) === 0xffd8 && data.getUint16(bytes.length - 2) === 0xffd9) {
    let dimensions = false
    for (let offset = 2; offset + 4 < bytes.length;) {
      if (bytes[offset++] !== 0xff) return
      while (bytes[offset] === 0xff) offset += 1
      const type = bytes[offset++]
      if (offset + 2 >= bytes.length) return
      const size = data.getUint16(offset)
      if (size < 2 || offset + size >= bytes.length) return
      if ((type === 0xc0 || type === 0xc1 || type === 0xc2) && size >= 8) {
        dimensions = validSize(data.getUint16(offset + 5), data.getUint16(offset + 3))
      }
      if (type === 0xda) return dimensions && offset + size < bytes.length - 2 ? 'jpeg' : undefined
      offset += size
    }
  }
}
