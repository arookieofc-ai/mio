import {
  arrow,
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  type Boundary,
  type Placement
} from '@floating-ui/dom'
import type { CSSProperties } from 'react'

export type FloatingCalloutPlacement = 'top' | 'right' | 'bottom' | 'left'

export type FloatingCalloutPosition = {
  arrowPosition: CSSProperties
  panelPlacement: FloatingCalloutPlacement
  panelPosition: CSSProperties
}

const PANEL_GAP = 12
const COLLISION_PADDING = 12
const ARROW_PADDING = 16
const ARROW_WIDTH = 18
const ARROW_HEIGHT = 8
const MOTION_SETTLE_FRAMES = 12
const PARKED_PROBE_MS = 250

const FALLBACK_PLACEMENTS = {
  top: ['bottom', 'right', 'left'],
  right: ['left', 'bottom', 'top'],
  bottom: ['top', 'right', 'left'],
  left: ['right', 'bottom', 'top']
} satisfies Record<FloatingCalloutPlacement, FloatingCalloutPlacement[]>

export const FLOATING_CALLOUT_ARROW_SIZE = {
  width: ARROW_WIDTH,
  height: ARROW_HEIGHT
} as const

export const FLOATING_CALLOUT_PANEL_BORDER_WIDTH = 1

async function getFloatingCalloutPosition(args: {
  arrowElement: Element
  floatingElement: HTMLElement
  panelHost: HTMLElement | null
  preferredPlacement?: FloatingCalloutPlacement
  alignStart?: boolean
  targetElement: Element
}): Promise<FloatingCalloutPosition> {
  const initialPlacement = args.preferredPlacement ?? 'right'
  const aligned = (side: FloatingCalloutPlacement): Placement =>
    args.alignStart ? `${side}-start` : side
  const boundary: Boundary = args.panelHost ?? 'clippingAncestors'
  const result = await computePosition(args.targetElement, args.floatingElement, {
    strategy: args.panelHost ? 'absolute' : 'fixed',
    placement: aligned(initialPlacement),
    middleware: [
      offset(PANEL_GAP),
      flip({
        boundary,
        padding: COLLISION_PADDING,
        fallbackPlacements: FALLBACK_PLACEMENTS[initialPlacement].map(aligned)
      }),
      shift({ boundary, padding: COLLISION_PADDING, crossAxis: true }),
      arrow({ element: args.arrowElement, padding: ARROW_PADDING })
    ]
  })

  const side = result.placement.split('-')[0]
  const panelPlacement: FloatingCalloutPlacement =
    side === 'top' || side === 'right' || side === 'bottom' || side === 'left' ? side : 'right'
  const staticSide = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }[panelPlacement]
  return {
    arrowPosition: {
      left: result.middlewareData.arrow?.x,
      top: result.middlewareData.arrow?.y,
      [staticSide]: -ARROW_HEIGHT
    },
    panelPlacement,
    panelPosition: { left: result.x, top: result.y }
  }
}

export function watchFloatingCalloutPosition(
  args: Parameters<typeof getFloatingCalloutPosition>[0] & {
    onPosition: (position: FloatingCalloutPosition) => void
  }
): () => void {
  let disposed = false
  let updateSequence = 0
  let lastDelivered: FloatingCalloutPosition | null = null
  const update = (): void => {
    const sequence = ++updateSequence
    void getFloatingCalloutPosition(args)
      .then((position) => {
        if (disposed || sequence !== updateSequence) {
          return
        }
        if (
          lastDelivered !== null &&
          lastDelivered.panelPlacement === position.panelPlacement &&
          lastDelivered.panelPosition.left === position.panelPosition.left &&
          lastDelivered.panelPosition.top === position.panelPosition.top &&
          lastDelivered.arrowPosition.left === position.arrowPosition.left &&
          lastDelivered.arrowPosition.top === position.arrowPosition.top
        ) {
          return
        }
        lastDelivered = position
        args.onPosition(position)
      })
      .catch(() => undefined)
  }

  let frameId: number | null = null
  let probeTimer: number | null = null
  let stopped = false
  let settledFrames = 0
  let lastRect = args.targetElement.getBoundingClientRect()

  const readMovement = (): boolean => {
    const rect = args.targetElement.getBoundingClientRect()
    const moved =
      lastRect.left !== rect.left ||
      lastRect.top !== rect.top ||
      lastRect.width !== rect.width ||
      lastRect.height !== rect.height
    lastRect = rect
    return moved
  }

  const park = (): void => {
    if (stopped || probeTimer !== null) {
      return
    }
    probeTimer = window.setTimeout(() => {
      probeTimer = null
      if (readMovement()) {
        update()
        startTracking()
        return
      }
      park()
    }, PARKED_PROBE_MS)
  }

  const trackFrame = (): void => {
    frameId = null
    if (stopped) {
      return
    }
    if (readMovement()) {
      settledFrames = 0
      update()
    } else {
      settledFrames += 1
    }
    if (settledFrames >= MOTION_SETTLE_FRAMES) {
      park()
      return
    }
    frameId = requestAnimationFrame(trackFrame)
  }

  const startTracking = (): void => {
    settledFrames = 0
    if (stopped || frameId !== null) {
      return
    }
    if (probeTimer !== null) {
      window.clearTimeout(probeTimer)
      probeTimer = null
    }
    frameId = requestAnimationFrame(trackFrame)
  }

  startTracking()
  const stopAutoUpdate = autoUpdate(args.targetElement, args.floatingElement, () => {
    update()
    startTracking()
  })
  return () => {
    disposed = true
    stopped = true
    if (frameId !== null) {
      cancelAnimationFrame(frameId)
      frameId = null
    }
    if (probeTimer !== null) {
      window.clearTimeout(probeTimer)
      probeTimer = null
    }
    stopAutoUpdate()
  }
}
