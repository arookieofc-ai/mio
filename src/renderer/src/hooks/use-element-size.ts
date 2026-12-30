import { useCallback, useState } from 'react'

type ElementSize = {
  width: number
  height: number
}

// Measures in the ref callback so the first paint already has a size, including late-mounted elements.
export function useElementSize<T extends HTMLElement>(): {
  ref: (node: T | null) => (() => void) | undefined
  size: ElementSize | null
} {
  const [size, setSize] = useState<ElementSize | null>(null)
  const ref = useCallback((node: T | null) => {
    if (!node) {
      return undefined
    }
    const updateSize = (): void => {
      const rect = node.getBoundingClientRect()
      const width = Math.floor(rect.width)
      const height = Math.floor(rect.height)
      setSize((current) =>
        current?.width === width && current.height === height ? current : { width, height }
      )
    }
    updateSize()
    const stopObserving = observeElementResize(node, updateSize)
    return () => {
      stopObserving()
      setSize(null)
    }
  }, [])

  return { ref, size }
}

export function observeElementResize(node: HTMLElement, updateSize: () => void): () => void {
  let frameId: number | null = null
  // Defer layout changes to the next frame to avoid a ResizeObserver feedback loop.
  const observer = new ResizeObserver(() => {
    if (frameId === null) {
      frameId = requestAnimationFrame(() => {
        frameId = null
        updateSize()
      })
    }
  })
  observer.observe(node)
  return () => {
    observer.disconnect()
    if (frameId !== null) {
      cancelAnimationFrame(frameId)
    }
  }
}
