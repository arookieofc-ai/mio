import { FileCode2 } from 'lucide-react'
import type { ArchitectureSource } from '../../../../shared/architecture/project-graph'
export type OpenSource = (source: ArchitectureSource) => void

export function SourceEvidence({
  source,
  onOpen
}: {
  source: ArchitectureSource
  onOpen?: OpenSource
}) {
  const label = (
    <>
      <FileCode2 className="mt-0.5 size-3 shrink-0" />
      <span dir="ltr">
        {source.path}:{source.line}
      </span>
    </>
  )
  return onOpen ? (
    <button
      type="button"
      className="flex min-w-0 items-start gap-1.5 text-left font-mono text-2xs break-all text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onOpen(source)}
    >
      {label}
    </button>
  ) : (
    <span className="flex min-w-0 items-start gap-1.5 font-mono text-2xs break-all text-muted-foreground">
      {label}
    </span>
  )
}
