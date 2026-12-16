import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { BrandLogo } from './brand-pdf'

/** Dimensions d'un JPEG, lues dans son marqueur SOF (sans dépendance native). */
function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null
    const marker = bytes[offset + 1]
    const length = bytes.readUInt16BE(offset + 2)
    // SOF0..SOF15, hors DHT (C4), JPG (C8) et DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) }
    offset += 2 + length
  }
  return null
}

/** Logo LE KARA pour les PDF générés côté serveur (même logo que le site). */
export async function brandLogoFromFile(): Promise<BrandLogo | null> {
  try {
    const bytes = await readFile(resolve(process.cwd(), 'public/Logo-Kara.jpg'))
    const size = jpegSize(bytes)
    if (!size) return null
    return { dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}`, ...size }
  } catch {
    return null
  }
}
