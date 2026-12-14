import { useEffect } from 'react'
import type { RefObject } from 'react'
import { translate } from '@/i18n/i18n'
import { createReviewStoryboardMotion } from './review-storyboard-motion'

function getReviewPrAnimatedStatusCopy() {
  return {
    pendingLabel: translate(
      'auto.components.feature.wall.ReviewPRViewAnimatedVisual.9a097cae12',
      '1 pending'
    ),
    verifyLabel: translate(
      'auto.components.feature.wall.ReviewPRViewAnimatedVisual.d340c052fb',
      'verify'
    ),
    runningLabel: translate(
      'auto.components.feature.wall.ReviewPRViewAnimatedVisual.8ed213397c',
      'Running'
    ),
    checksPassedLabel: translate(
      'auto.components.feature.wall.ReviewPRViewAnimatedVisual.a6c8b9e32f',
      'Checks passed'
    ),
    checksCountLabel: translate(
      'auto.components.feature.wall.ReviewPRViewAnimatedVisual.f4d5e1a7b2',
      '3 checks'
    ),
    passedLabel: translate(
      'auto.components.feature.wall.ReviewPRViewAnimatedVisual.ca36f7b27c',
      'Passed'
    )
  }
}

export function useReviewPrViewAnimation(
  rootRef: RefObject<HTMLDivElement | null>,
  reducedMotion: boolean
): void {
  useEffect(() => {
    const root = rootRef.current
    if (!root) {
      return
    }

    const sidebarPeek = root.querySelector<HTMLDivElement>('[data-checks-sidebar-peek]')
    const prCard = root.querySelector<HTMLDivElement>('[data-pr-view-card]')
    const cursor = root.querySelector<HTMLDivElement>('[data-cursor]')
    const explorerTab = root.querySelector<HTMLSpanElement>('[data-explorer-tab]')
    const checksTab = root.querySelector<HTMLSpanElement>('[data-checks-tab]')
    const checksTooltip = root.querySelector<HTMLSpanElement>('[data-checks-tooltip]')
    const checksBlock = root.querySelector<HTMLDivElement>('[data-checks-block]')
    const commentsBlock = root.querySelector<HTMLDivElement>('[data-comments-block]')
    const comments = Array.from(root.querySelectorAll<HTMLDivElement>('[data-comment-card]'))
    const commentsCount = root.querySelector<HTMLSpanElement>('[data-comments-count]')
    const checkSummary = root.querySelector<HTMLDivElement>('[data-check-summary]')
    const checkSummaryLabel = root.querySelector<HTMLSpanElement>('[data-check-summary-label]')
    const checkSummaryMeta = root.querySelector<HTMLSpanElement>('[data-check-summary-meta]')
    const verifyRow = root.querySelector<HTMLDivElement>('[data-check-row="verify"]')
    const verifyState = root.querySelector<HTMLSpanElement>('[data-check-verify-state]')
    const mergeBtn = root.querySelector<HTMLButtonElement>('[data-merge-btn]')
    if (
      !sidebarPeek ||
      !prCard ||
      !cursor ||
      !explorerTab ||
      !checksTab ||
      !checksTooltip ||
      !checksBlock ||
      !commentsBlock ||
      !commentsCount ||
      !checkSummary ||
      !checkSummaryLabel ||
      !checkSummaryMeta ||
      !verifyRow ||
      !verifyState ||
      !mergeBtn
    ) {
      return
    }

    const { wait, isCancelled, moveCursor, resetCursor, cancel } = createReviewStoryboardMotion(
      root,
      cursor
    )

    const resetState = (): void => {
      sidebarPeek.classList.add('is-visible')
      sidebarPeek.classList.remove('is-hiding')
      prCard.classList.remove('is-visible')
      explorerTab.classList.add('is-active')
      checksTab.classList.remove('is-active', 'is-hovered')
      checksTooltip.classList.remove('is-visible')
      resetCursor()
      checksBlock.classList.remove('is-visible')
      commentsBlock.classList.remove('is-visible')
      comments.forEach((el) => el.classList.remove('is-visible'))
      commentsCount.textContent = '0'
      checkSummary.classList.remove('is-done')
      const copy = getReviewPrAnimatedStatusCopy()
      checkSummaryLabel.textContent = copy.pendingLabel
      checkSummaryMeta.textContent = copy.verifyLabel
      verifyRow.classList.remove('is-done')
      verifyState.textContent = copy.runningLabel
      mergeBtn.classList.remove('is-ready')
    }

    const showFinalState = (): void => {
      resetState()
      sidebarPeek.classList.add('is-hiding')
      prCard.classList.add('is-visible')
      checksBlock.classList.add('is-visible')
      commentsBlock.classList.add('is-visible')
      comments.forEach((el) => el.classList.add('is-visible'))
      commentsCount.textContent = String(comments.length)
      checkSummary.classList.add('is-done')
      const copy = getReviewPrAnimatedStatusCopy()
      checkSummaryLabel.textContent = copy.checksPassedLabel
      checkSummaryMeta.textContent = copy.checksCountLabel
      verifyRow.classList.add('is-done')
      verifyState.textContent = copy.passedLabel
      mergeBtn.classList.add('is-ready')
      cursor.classList.remove('is-visible')
    }

    if (reducedMotion) {
      showFinalState()
      return
    }

    const loop = async (): Promise<void> => {
      while (!isCancelled()) {
        resetState()
        await wait(420)
        if (isCancelled()) {
          return
        }

        cursor.classList.add('is-visible')
        moveCursor(checksTab, 5, 6)
        checksTab.classList.add('is-hovered')
        await wait(260)
        if (isCancelled()) {
          return
        }
        checksTooltip.classList.add('is-visible')
        await wait(1300)
        if (isCancelled()) {
          return
        }

        cursor.classList.add('is-clicking')
        await wait(220)
        if (isCancelled()) {
          return
        }
        cursor.classList.remove('is-clicking')
        checksTooltip.classList.remove('is-visible')
        checksTab.classList.remove('is-hovered')
        explorerTab.classList.remove('is-active')
        checksTab.classList.add('is-active')
        await wait(420)
        if (isCancelled()) {
          return
        }

        sidebarPeek.classList.add('is-hiding')
        prCard.classList.add('is-visible')
        cursor.classList.remove('is-visible')
        await wait(560)
        if (isCancelled()) {
          return
        }

        checksBlock.classList.add('is-visible')
        await wait(1050)
        if (isCancelled()) {
          return
        }

        verifyRow.classList.add('is-done')
        const copy = getReviewPrAnimatedStatusCopy()
        verifyState.textContent = copy.passedLabel
        checkSummary.classList.add('is-done')
        checkSummaryLabel.textContent = copy.checksPassedLabel
        checkSummaryMeta.textContent = copy.checksCountLabel
        mergeBtn.classList.add('is-ready')

        await wait(560)
        if (isCancelled()) {
          return
        }
        commentsBlock.classList.add('is-visible')
        await wait(260)
        if (isCancelled()) {
          return
        }

        for (let i = 0; i < comments.length; i++) {
          comments[i]?.classList.add('is-visible')
          commentsCount.textContent = String(i + 1)
          await wait(520)
          if (isCancelled()) {
            return
          }
        }

        await wait(2900)
      }
    }

    void loop()
    return cancel
  }, [reducedMotion, rootRef])
}
