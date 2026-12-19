import type { ArchitectureSnapshot } from './architecture-snapshot'
import { ArchitectureMap } from './ArchitectureMap'
type Props = { snapshot: ArchitectureSnapshot }

export function ArchitectureView({ snapshot }: Props) {
  return (
    <div className="min-h-0 min-w-0 flex-1">
      <ArchitectureMap
        graph={snapshot.graph}
        selected=""
        onChoose={() => undefined}
        controls={false}
      />
    </div>
  )
}
