import type { CSSProperties, JSX, RefObject } from 'react'
import { cn } from '@/lib/class-names'
import {
  FLOATING_CALLOUT_ARROW_SIZE,
  FLOATING_CALLOUT_PANEL_BORDER_WIDTH,
  type FloatingCalloutPlacement
} from './floating-callout-position'

const ARROW_WIDTH = FLOATING_CALLOUT_ARROW_SIZE.width
const ARROW_HEIGHT = FLOATING_CALLOUT_ARROW_SIZE.height

const PLACEMENT_TRANSFORM = {
  top: 'rotate(0deg)',
  bottom: 'rotate(180deg)',
  left: `translateX(${(ARROW_WIDTH - ARROW_HEIGHT) / 2}px) rotate(-90deg)`,
  right: `translateX(${(ARROW_HEIGHT - ARROW_WIDTH) / 2}px) rotate(90deg)`
} satisfies Record<FloatingCalloutPlacement, string>

export function FloatingCalloutArrow({
  arrowRef,
  placement,
  style,
  className
}: {
  arrowRef: RefObject<SVGSVGElement | null>
  placement: FloatingCalloutPlacement
  style: CSSProperties
  className?: string
}): JSX.Element {
  return (
    <svg
      ref={arrowRef}
      aria-hidden="true"
      width={ARROW_WIDTH}
      height={ARROW_HEIGHT}
      viewBox={`0 0 ${ARROW_WIDTH} ${ARROW_HEIGHT}`}
      className={cn('absolute block overflow-visible', className)}
      style={{ ...style, transform: PLACEMENT_TRANSFORM[placement] }}
    >
      <path
        d={`M0,0 L${ARROW_WIDTH / 2},${ARROW_HEIGHT} L${ARROW_WIDTH},0`}
        strokeWidth={FLOATING_CALLOUT_PANEL_BORDER_WIDTH}
      />
    </svg>
  )
}
