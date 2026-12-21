import { lazy, Suspense } from 'react'
import type { AiWorkspaceStart } from './TriplyAiWorkspace.tsx'

/** The workspace (and its map library) loads only when someone opens Triply AI. */
const TriplyAiWorkspace = lazy(() => import('./TriplyAiWorkspace.tsx'))

export function TriplyAi({ start, onClose }: { start: AiWorkspaceStart; onClose: () => void }) {
  return (
    <Suspense fallback={null}>
      <TriplyAiWorkspace start={start} onClose={onClose} />
    </Suspense>
  )
}
