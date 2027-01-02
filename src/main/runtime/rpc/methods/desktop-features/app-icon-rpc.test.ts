import { describe, expect, it } from 'vitest'
import { decodeCustomAppIconDimensions } from './app-icon-rpc'

function makePngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return buf
}

function makeJpegSof0(width: number, height: number): Buffer {
  const buf = Buffer.alloc(13)
  buf[0] = 0xff
  buf[1] = 0xd8
  buf[2] = 0xff
  buf[3] = 0xc0
  buf.writeUInt16BE(9, 4)
  buf[6] = 8
  buf.writeUInt16BE(height, 7)
  buf.writeUInt16BE(width, 9)
  buf[11] = 0xff
  buf[12] = 0xd9
  return buf
}

describe('decodeCustomAppIconDimensions', () => {
  it('decodes PNG IHDR dimensions', () => {
    expect(decodeCustomAppIconDimensions(makePngHeader(512, 512))).toEqual({
      width: 512,
      height: 512,
      mime: 'image/png'
    })
  })

  it('decodes JPEG SOF0 dimensions', () => {
    expect(decodeCustomAppIconDimensions(makeJpegSof0(256, 128))).toEqual({
      width: 256,
      height: 128,
      mime: 'image/jpeg'
    })
  })

  it('returns null for truncated or non-image payloads', () => {
    expect(decodeCustomAppIconDimensions(Buffer.from('not an image'))).toBeNull()
    expect(decodeCustomAppIconDimensions(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
  })
})
