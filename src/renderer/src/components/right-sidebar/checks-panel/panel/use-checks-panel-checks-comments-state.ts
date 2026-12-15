import { useCallback, useLayoutEffect, useRef, useState, type SetStateAction } from 'react'
import type { PRCheckDetail } from '../../../../../../shared/github/checks/check-types'
import type { PRComment } from '../../../../../../shared/github/comments/comment-types'
import type { PRCommentsListSelectionClearRequest } from '../comments/pr-comments-list-selection'

const EMPTY_CHECKS: PRCheckDetail[] = []
const EMPTY_COMMENTS: PRComment[] = []

export function useChecksPanelChecksCommentsState() {
  const [checksState, setChecksState] = useState<PRCheckDetail[] | null>(null)
  const checks = checksState ?? EMPTY_CHECKS
  // The GitLab parent pipeline from the same reply as its jobs; every other checks write clears it.
  const [gitLabPipelineCheck, setGitLabPipelineCheck] = useState<PRCheckDetail | null>(null)
  // Distinguish failed reads from No checks configured.
  const [checksError, setChecksError] = useState<string | null>(null)
  const setChecks = useCallback(
    (next: PRCheckDetail[] | null, pipelineCheck: PRCheckDetail | null = null) => {
      setChecksError(null)
      setChecksState(next)
      setGitLabPipelineCheck(pipelineCheck)
    },
    []
  )
  const [checksLoading, setChecksLoading] = useState(false)
  const [{ data: commentsState, error: commentsError }, setCommentsRead] = useState<{
    data: PRComment[] | null | undefined
    error: string | null
  }>({ data: undefined, error: null })
  const comments = commentsState ?? EMPTY_COMMENTS
  const setCommentsError = useCallback((error: string | null) => {
    setCommentsRead((current) => (current.error === error ? current : { ...current, error }))
  }, [])
  const setComments = useCallback((next: SetStateAction<PRComment[]> | null | undefined) => {
    setCommentsRead((current) => {
      if (typeof next !== 'function') {
        return { data: next, error: null }
      }
      const data = next(current.data ?? EMPTY_COMMENTS)
      return current.data == null && data.length === 0 ? current : { data, error: null }
    })
  }, [])
  const [commentsLoading, setCommentsLoading] = useState(false)
  const commentsRef = useRef(comments)
  const [commentsSelectionClearRequest, setCommentsSelectionClearRequest] =
    useState<PRCommentsListSelectionClearRequest | null>(null)
  const commentsSelectionClearTokenRef = useRef(0)
  useLayoutEffect(() => {
    commentsRef.current = comments
  }, [comments])
  return {
    checks,
    checksLoaded: checksState !== null,
    gitLabPipelineCheck,
    setChecks,
    checksLoading,
    setChecksLoading,
    checksError,
    setChecksError,
    comments,
    commentsLoaded: commentsState != null,
    commentsUnavailable: commentsState === null,
    setComments,
    commentsError,
    setCommentsError,
    commentsLoading,
    setCommentsLoading,
    commentsRef,
    commentsSelectionClearRequest,
    setCommentsSelectionClearRequest,
    commentsSelectionClearTokenRef
  }
}
