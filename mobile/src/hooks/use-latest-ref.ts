import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from 'react'

export function useLatestRef<T>(value: T): MutableRefObject<T> {
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  }, [value])
  return latest
}

export function useLatestLayoutRef<T>(value: T): MutableRefObject<T> {
  const latest = useRef(value)
  useLayoutEffect(() => {
    latest.current = value
  }, [value])
  return latest
}

export function useLatestRefAlways<T>(value: T): MutableRefObject<T> {
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  })
  return latest
}

export function useLatestLayoutRefAlways<T>(value: T): MutableRefObject<T> {
  const latest = useRef(value)
  useLayoutEffect(() => {
    latest.current = value
  })
  return latest
}
