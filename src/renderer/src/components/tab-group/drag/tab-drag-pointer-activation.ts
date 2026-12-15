import type { DistanceMeasurement, PointerActivationConstraint } from '@dnd-kit/core'

export type PointerCoordinates = { x: number; y: number }

export const DEFAULT_POINTER_COORDINATES: PointerCoordinates = { x: 0, y: 0 }
const TAB_DRAG_EARLY_MOVE_CONFIRMATION_MS = 50
const TAB_DRAG_CONFIRMED_DISTANCE_SAMPLE_COUNT = 2

export function isDistanceConstraint(
  constraint: PointerActivationConstraint
): constraint is Extract<PointerActivationConstraint, { distance: DistanceMeasurement }> {
  return 'distance' in constraint
}

export function isDelayConstraint(
  constraint: PointerActivationConstraint
): constraint is Extract<PointerActivationConstraint, { delay: number }> {
  return 'delay' in constraint
}

export function getOwnerDocument(target: EventTarget | null): Document {
  if (target instanceof Document) {
    return target
  }
  if (target instanceof Node) {
    return target.ownerDocument ?? document
  }
  return document
}

export function getPointerCoordinates(event: Event): PointerCoordinates | null {
  if ('clientX' in event && 'clientY' in event) {
    const pointerEvent = event as PointerEvent
    return { x: pointerEvent.clientX, y: pointerEvent.clientY }
  }
  return null
}

export function subtractCoordinates(
  start: PointerCoordinates,
  current: PointerCoordinates
): PointerCoordinates {
  return {
    x: start.x - current.x,
    y: start.y - current.y
  }
}

export function hasExceededDistance(
  delta: PointerCoordinates,
  measurement: DistanceMeasurement
): boolean {
  const dx = Math.abs(delta.x)
  const dy = Math.abs(delta.y)

  if (typeof measurement === 'number') {
    return Math.hypot(dx, dy) > measurement
  }
  if ('x' in measurement && 'y' in measurement) {
    return dx > measurement.x && dy > measurement.y
  }
  if ('x' in measurement) {
    return dx > measurement.x
  }
  if ('y' in measurement) {
    return dy > measurement.y
  }
  return false
}

export function shouldActivateTabDragFromDistanceSample({
  elapsedMs,
  overThresholdSampleCount
}: {
  elapsedMs: number
  overThresholdSampleCount: number
}): boolean {
  // Require another sample or a short grace period because the first post-focus motion can be stale/coalesced.
  return (
    elapsedMs >= TAB_DRAG_EARLY_MOVE_CONFIRMATION_MS ||
    overThresholdSampleCount >= TAB_DRAG_CONFIRMED_DISTANCE_SAMPLE_COUNT
  )
}
