import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { forceLayoutReflow } from '@/lib/overlay-interaction/force-layout-reflow'

// Matches --worker-dock-morph-ms: rows stay drawn while the shape folds around them.
const FOLD_MS = 280
// The last row's rise ends here: 20% of the morph, ten 22ms steps, then the 280ms rise.
const ENTER_MS = FOLD_MS * 0.2 + 10 * 22 + FOLD_MS

/** One chip-and-list shape: rows stay mounted until the fold finishes so they fade out as it
 *  shrinks, and the width runs between measured pixel ends: it grows from the chip's last drawn
 *  width (`fit-content` would resolve against the rows that mount with the open list) and folds
 *  to the folded chip's measured width. */
export function useWorkerDockMorph({
  card,
  shown,
  expanded,
  counts
}: {
  card: RefObject<HTMLElement | null>
  /** Whether the chip is drawn at all: the card mounts only once it is. */
  shown: boolean
  expanded: boolean
  /** Everything the folded chip's text is made from; when any of it changes, a running fold
   *  re-aims at the new width. */
  counts: readonly (string | number)[]
}): { mounted: boolean; entering: boolean } {
  const labelKey = counts.join('|')
  const [phase, setPhase] = useState<'idle' | 'entering' | 'folding'>('idle')
  const [previous, setPrevious] = useState(expanded)
  const [reversed, setReversed] = useState(false)
  // The new phase counts in this render too: one pass with the rows unmounted would reset the
  // list's virtual window to its top before the fold draws.
  let current = phase
  if (previous !== expanded) {
    current = expanded ? 'entering' : 'folding'
    setPrevious(expanded)
    setPhase(current)
    // Reopened while it still folds: the running width transition turns back from where it is.
    setReversed(expanded && phase === 'folding')
  }
  const reduced = usePrefersReducedMotion()
  useEffect(() => {
    if (phase === 'idle') {
      return
    }
    const element = card.current
    const settle = () => setPhase('idle')
    // A fold ends at FOLD_MS unless its width is still moving: that transition starts a frame or
    // more after the commit (later when a label change re-aims it), and releasing the width short of
    // its end eased through the rest again. Then its end settles it, within a fixed cap, so a count
    // that keeps changing cannot hold the fold open (the cap also covers a window hidden mid-fold).
    const landed = (event: TransitionEvent) =>
      phase === 'folding' && event.target === element && event.propertyName === 'width' && settle()
    // A width transition lasts FOLD_MS from a later start, so it never lands before the check.
    element?.addEventListener('transitionend', landed)
    // Reduced motion folds and opens at once, so nothing waits on a motion that does not run.
    let timer = setTimeout(
      () => {
        if (phase !== 'folding' || !element || !widthMoving(element)) {
          settle()
          return
        }
        timer = setTimeout(settle, FOLD_MS * 2)
      },
      reduced ? 0 : phase === 'entering' ? ENTER_MS : FOLD_MS
    )
    return () => {
      clearTimeout(timer)
      element?.removeEventListener('transitionend', landed)
    }
  }, [card, phase, reduced])
  const mounted = expanded || current === 'folding'
  const width = useRef(0)
  useEffect(() => {
    const element = card.current
    // Only the settled folded width is a start point, so the shape's growth and fold are not observed.
    if (!shown || mounted || !element || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      width.current = entry.borderBoxSize[0]?.inlineSize ?? element.getBoundingClientRect().width
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [card, shown, mounted])
  const folding = !expanded && mounted
  useLayoutEffect(() => {
    const element = card.current
    if (!folding || !element) {
      return
    }
    // Fold toward the folded chip's measured width, not `fit-content`: a label that changes as it
    // folds or reopens would move a keyword end point mid-flight. A new label re-aims it from
    // wherever it is.
    const from = element.getBoundingClientRect().width
    holdWidth(element)
    element.style.setProperty('width', 'fit-content')
    // Unrounded: offsetWidth can round below the text's width, which truncates it until the width
    // is released back to `fit-content` after the fold.
    const to = element.getBoundingClientRect().width
    jump(element, from)
    element.style.setProperty('width', `${to}px`)
  }, [card, folding, labelKey])
  useLayoutEffect(() => {
    const element = card.current
    if (folding || !element) {
      return
    }
    // Open, or folded at rest: the stylesheet's width again (a running fold retargets to 100%).
    if (expanded && !reversed && width.current) {
      jump(element, width.current)
    }
    // A fold that landed hands its measured width back to `fit-content` at once: transitioned, the
    // same width interpolates through a frame a fraction of a pixel short, enough to truncate the
    // chip's text. One still moving (cut off by the fold's cap) eases on.
    if (!expanded && !widthMoving(element)) {
      holdWidth(element)
      element.style.removeProperty('width')
      forceLayoutReflow(element)
      element.style.removeProperty('transition-property')
      return
    }
    element.style.removeProperty('width')
  }, [card, expanded, folding, reversed])
  return { mounted, entering: expanded && current === 'entering' }
}

/** Stops the width transitioning while it is set by hand. Only width: a dropped card's translate
 *  (the card budget) and the shadow, changed in the same commit, still ease. */
function holdWidth(element: HTMLElement): void {
  element.style.setProperty('transition-property', 'translate, box-shadow')
}

function widthMoving(element: HTMLElement): boolean {
  // A CSS transition's property, read without its constructor (absent from test DOMs).
  return (
    typeof element.getAnimations === 'function' &&
    element
      .getAnimations()
      .some(
        (animation) => 'transitionProperty' in animation && animation.transitionProperty === 'width'
      )
  )
}

/** Sets the card's width at once, as the start of the transition that follows. */
function jump(element: HTMLElement, width: number): void {
  holdWidth(element)
  element.style.setProperty('width', `${width}px`)
  forceLayoutReflow(element)
  element.style.removeProperty('transition-property')
}
