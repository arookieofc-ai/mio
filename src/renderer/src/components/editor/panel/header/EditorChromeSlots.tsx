import { createContext, useContext, useState, type ReactNode } from 'react'
import { EditorCommandOwnerContext } from '../../commands/editor-command-owner-context'

export const EditorTabActionsTarget = createContext<HTMLDivElement | null>(null)
const EditorStatusTarget = createContext<HTMLDivElement | null>(null)
const SetEditorStatusTarget = createContext<((node: HTMLDivElement | null) => void) | null>(null)

export function EditorStatusProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  return (
    <SetEditorStatusTarget value={setTarget}>
      <EditorStatusTarget value={target}>{children}</EditorStatusTarget>
    </SetEditorStatusTarget>
  )
}

export function EditorStatusSlot() {
  const setTarget = useContext(SetEditorStatusTarget)
  return (
    <div
      ref={setTarget}
      data-editor-breadcrumbs=""
      className="flex min-w-0 max-w-[65%] items-center empty:hidden"
    />
  )
}

export function useEditorChromeSlots() {
  const actions = useContext(EditorTabActionsTarget)
  const status = useContext(EditorStatusTarget)
  const focused = useContext(EditorCommandOwnerContext)
  return { actions, status: actions && focused ? status : null }
}
