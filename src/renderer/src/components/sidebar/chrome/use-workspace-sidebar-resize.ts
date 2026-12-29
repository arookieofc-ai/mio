import { useLayoutEffect } from 'react'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { useAppStore } from '@/store/index'
import { observeSidebarLiveWidth } from './sidebar-live-width'

const MIN_WIDTH = 220
const MAX_WIDTH = 500

export function useWorkspaceSidebarResize(
  isOpen: boolean
): ReturnType<typeof useSidebarResize<HTMLDivElement>> {
  const sidebarWidth = useAppStore((s) => s.sidebarWidth)
  const setSidebarWidth = useAppStore((s) => s.setSidebarWidth)
  const resize = useSidebarResize<HTMLDivElement>({
    isOpen,
    width: sidebarWidth,
    minWidth: MIN_WIDTH,
    maxWidth: MAX_WIDTH,
    deltaSign: 1,
    setWidth: setSidebarWidth,
    measureStartSize: (shell) => Math.round(shell.getBoundingClientRect().width),
    resolveFinalWidth: (draft, start) => (draft < start ? Math.min(draft, sidebarWidth) : draft)
  })
  const { containerRef } = resize
  useLayoutEffect(
    () => (containerRef.current ? observeSidebarLiveWidth(containerRef.current) : undefined),
    [containerRef]
  )
  return resize
}
