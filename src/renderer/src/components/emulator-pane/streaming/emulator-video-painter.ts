export function createEmulatorVideoPainter(
  canvas: HTMLCanvasElement | null,
  reportSize: (width: number, height: number) => void
) {
  const context = canvas?.getContext('2d')
  if (!canvas || !context) {
    return null
  }
  context.clearRect(0, 0, canvas.width, canvas.height)
  let pendingFrame: VideoFrame | null = null
  let paintId: number | null = null

  const paint = (): void => {
    paintId = null
    const frame = pendingFrame
    pendingFrame = null
    if (!frame) {
      return
    }
    try {
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth
        canvas.height = frame.displayHeight
      }
      reportSize(frame.displayWidth, frame.displayHeight)
      context.drawImage(frame, 0, 0)
    } finally {
      frame.close()
    }
  }

  return {
    present(frame: VideoFrame) {
      pendingFrame?.close()
      pendingFrame = frame
      paintId ??= requestAnimationFrame(paint)
    },
    discard() {
      if (paintId !== null) {
        cancelAnimationFrame(paintId)
        paintId = null
      }
      pendingFrame?.close()
      pendingFrame = null
    }
  }
}
