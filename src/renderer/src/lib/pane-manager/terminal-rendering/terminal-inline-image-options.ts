import type { IImageAddonOptions } from '@xterm/addon-image'
import { INLINE_IMAGE_STORAGE_LIMIT_MB } from '../../../../../shared/terminal/images/terminal-inline-images-settings'

// Cap each encoded sequence at 8MB to bound decoder memory/parser work while allowing normal images.
const IMAGE_SEQUENCE_SIZE_LIMIT = 8 * 1024 * 1024

export function buildInlineImageAddonOptions(): IImageAddonOptions {
  return {
    // Mio already answers CSI 14t/16t via its pixel-size responder.
    enableSizeReports: false,
    // xterm otherwise paints a checkerboard in untouched cells after a Kitty image moves or is deleted.
    showPlaceholder: false,
    storageLimit: INLINE_IMAGE_STORAGE_LIMIT_MB,
    pixelLimit: (INLINE_IMAGE_STORAGE_LIMIT_MB * 1000000) / 4,
    sixelSizeLimit: IMAGE_SEQUENCE_SIZE_LIMIT,
    iipSizeLimit: IMAGE_SEQUENCE_SIZE_LIMIT,
    kittySizeLimit: IMAGE_SEQUENCE_SIZE_LIMIT
  }
}
