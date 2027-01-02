import { useEffect, type ReactNode } from 'react'

/** Run an async refresh on mount and whenever the window regains focus (e.g. from System Settings). */
export function useWindowFocusRefresh(refresh: () => Promise<void> | void): void {
  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])
}

export function MacOsPermissionRowInfo({
  icon,
  label,
  statusClassName,
  statusContent,
  description,
  children
}: {
  icon: ReactNode
  label: ReactNode
  statusClassName: string
  statusContent: ReactNode
  description: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <div className="mt-0.5 text-muted-foreground">{icon}</div>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{label}</span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${statusClassName}`}
          >
            {statusContent}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{description}</p>
        {children}
      </div>
    </div>
  )
}
