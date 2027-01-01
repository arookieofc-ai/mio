// Compact 64-bit + length fingerprint for opaque in-memory cache/change keys (avoids retaining multi-KB JSON strings).

const FNV_OFFSET_A = 0x811c_9dc5
const FNV_PRIME_A = 0x0100_0193
const FNV_OFFSET_B = 0x9e37_79b1
const FNV_PRIME_B = 0x85eb_ca6b

function mixCodeUnit(h: number, unit: number, prime: number): number {
  return Math.imul(h ^ unit, prime) >>> 0
}

export function fingerprintString(value: string): string {
  let h1 = FNV_OFFSET_A
  let h2 = FNV_OFFSET_B
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i)
    h1 = mixCodeUnit(h1, unit, FNV_PRIME_A)
    h2 = mixCodeUnit(h2, unit ^ (i & 0xff), FNV_PRIME_B)
  }
  return `${value.length}:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}
