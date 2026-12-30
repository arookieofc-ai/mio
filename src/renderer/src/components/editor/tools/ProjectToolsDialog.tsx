import { ProjectServiceInstall } from './ProjectServiceInstall'
import { ProjectToolInstallProgress } from './ProjectToolInstallProgress'
import { refreshOpenIdeaRoutes } from '../codemirror/openidea-editor-route'
import { ProjectToolList } from './ProjectToolList'
import { ProjectLanguageSettings } from './ProjectLanguageSettings'
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { editorWorkspaceClient } from '@/lib/editor/file-operations/editor-workspace-client'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  ProjectToolCatalog,
  ProjectTool,
  ToolInstall,
  ServiceInstallMethod
} from '../../../../../shared/rpc-contract/editor/openidea-tools'

type Client = NonNullable<ReturnType<typeof editorWorkspaceClient>>
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export default function ProjectToolsDialog() {
  const t = useTranslate()
  const close = useAppStore((s) => s.closeModal)
  const data = useAppStore((s) => s.modalData)
  const host = typeof data.hostId === 'string' ? parseExecutionHostId(data.hostId) : null
  const label = useAppStore((s) => (host ? selectExecutionHostDisplayLabel(s, host.id, { t }) : ''))
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent size="list" showCloseButton phoneSheet scrollable>
        <DialogHeader>
          <DialogTitle>{t('ideTools.title', 'Workspace IDE tools')}</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        {host && typeof data.worktreeId === 'string' && (
          <WorkspaceTools
            key={JSON.stringify([host.id, data.worktreeId])}
            toolName={typeof data.toolName === 'string' ? data.toolName : ''}
            host={host.id}
            worktreeId={data.worktreeId}
            kind={data.toolKind === 'debugger' ? 'debugger' : 'languageServer'}
            language={typeof data.language === 'string' ? data.language : ''}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function WorkspaceTools({
  toolName,
  host,
  worktreeId,
  kind,
  language
}: {
  toolName: string
  host: ExecutionHostId
  worktreeId: string
  kind: ProjectTool['kind']
  language: string
}) {
  const t = useTranslate()
  const [client] = useState(() => editorWorkspaceClient(worktreeId, host, 'project-tools'))
  if (!client) {
    return (
      <p role="alert">
        {t('ideTools.changed', 'The workspace connection changed. Reopen the tools dialog.')}
      </p>
    )
  }
  return <ToolCatalog client={client} initialKind={kind} language={language} toolName={toolName} />
}

function ToolCatalog({
  toolName,
  client,
  initialKind,
  language
}: {
  toolName: string
  client: Client
  initialKind: ProjectTool['kind']
  language: string
}) {
  const t = useTranslate()
  const [catalog, setCatalog] = useState<ProjectToolCatalog>()
  const [handle, setHandle] = useState('')
  const [job, setJob] = useState<ToolInstall>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    void client
      .request<ProjectToolCatalog>('editor.projectTools', {})
      .then((result) => {
        if (!current) {
          return
        }
        if (result.kind !== 'service') {
          refreshOpenIdeaRoutes()
        }
        setCatalog(result)
        if (result.kind !== 'restricted' && result.latest) {
          const latest = result.latest
          setHandle((previous) => previous || latest.handle)
        }
      })
      .catch((reason) => {
        if (current) {
          setError(
            reason instanceof RuntimeRpcCallError && reason.code === 'method_not_found'
              ? t('ideTools.upgradeHost', 'Update the workspace host to manage IDE tools.')
              : message(reason)
          )
        }
      })
    return () => {
      current = false
    }
  }, [client, revision, t])
  useEffect(() => {
    if (!handle) {
      return
    }
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const next = await client.request<ToolInstall>('editor.projectTools', { handle })
        if (!current) {
          return
        }
        if (
          next.state === 'installing' ||
          next.state === 'cancelling' ||
          next.state === 'activating'
        ) {
          setJob(next)
          timer = setTimeout(() => void read(), 600)
        } else {
          if (next.state === 'installed') {
            refreshOpenIdeaRoutes()
          }
          const updated = await client.request<ProjectToolCatalog>('editor.projectTools', {})
          if (current) {
            setCatalog(updated)
            setJob(next)
          }
        }
      } catch (reason) {
        if (current) {
          setError(message(reason))
        }
      }
    }
    void read()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [client, handle, attempt])
  async function install(tool?: ProjectTool, method?: ServiceInstallMethod) {
    if (!catalog || catalog.kind === 'restricted' || busy) {
      return
    }
    setBusy(true)
    setError('')
    const id = createNonSecureContextUuid()
    try {
      const next = await client.request<ToolInstall>('editor.installProjectTool', {
        operation: tool
          ? { kind: 'install', handle: id, name: tool.name, expectedRoot: catalog.root }
          : { kind: 'installService', handle: id, expectedRoot: catalog.root, method }
      })
      setJob(next)
      setHandle(next.handle)
    } catch (reason) {
      const accepted = await client
        .request<ToolInstall>('editor.projectTools', { handle: id })
        .catch(() => null)
      if (accepted) {
        setJob(accepted)
        setHandle(id)
      } else {
        setError(message(reason))
      }
    }
    setBusy(false)
  }
  async function cancel() {
    setBusy(true)
    setError('')
    try {
      await client.request('editor.installProjectTool', { operation: { kind: 'cancel', handle } })
      retry((v) => v + 1)
    } catch (reason) {
      setError(message(reason))
    }
    setBusy(false)
  }
  async function trust() {
    if (catalog?.kind !== 'restricted') {
      return
    }
    setBusy(true)
    setError('')
    try {
      await client.trust(catalog.root)
      refresh((v) => v + 1)
    } catch (reason) {
      setError(message(reason))
    }
    setBusy(false)
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all text-xs text-muted-foreground">
          {catalog?.root ?? client.workspace.root}
        </code>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('ideTools.refresh', 'Refresh tools')}
          onClick={() => {
            setError('')
            refresh((v) => v + 1)
            retry((v) => v + 1)
          }}
        >
          <RefreshCw />
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!catalog && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('ideTools.loading', 'Finding tools on the workspace host…')}
        </p>
      )}
      {job && <ProjectToolInstallProgress job={job} busy={busy} cancel={cancel} />}
      {catalog?.kind === 'service' && (
        <ProjectServiceInstall
          catalog={catalog}
          disabled={busy || job?.state === 'installing' || job?.state === 'cancelling'}
          install={(method) => void install(undefined, method)}
        />
      )}
      {catalog?.kind === 'restricted' && (
        <>
          <p className="text-sm">
            {t('ideTools.trust', 'Trust this project to use its language and debugger settings.')}
          </p>
          <Button size="sm" disabled={busy} onClick={() => void trust()}>
            {t('projectRun.trust', 'Trust this project')}
          </Button>
        </>
      )}
      {initialKind === 'languageServer' && catalog?.kind === 'catalog' && (
        <ProjectLanguageSettings
          client={client}
          root={catalog.root}
          options={catalog.options ?? {}}
          languageServers={catalog.languageServers}
          disabled={busy}
          reload={() => refresh((v) => v + 1)}
          setError={setError}
        />
      )}
      {catalog?.kind === 'catalog' && (
        <ProjectToolList
          tools={catalog.tools}
          initialKind={initialKind}
          language={language}
          toolName={toolName}
          job={job}
          busy={busy}
          install={install}
        />
      )}
    </div>
  )
}
