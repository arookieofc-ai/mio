import { createContext, useLayoutEffect, useState, type ReactNode } from 'react'

const DetailCardHostContext = createContext<HTMLElement | null>(null)

export function DetailCardHostProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const node = document.createElement('div')
    Object.assign(node.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '1000'
    })
    document.body.append(node)
    setHost(node)
    return () => node.remove()
  }, [])
  return <DetailCardHostContext.Provider value={host}>{children}</DetailCardHostContext.Provider>
}
