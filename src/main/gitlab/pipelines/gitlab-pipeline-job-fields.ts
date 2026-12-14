import { gitLabRunTimes } from './gitlab-run-times'

export type GitLabRawJob = {
  id?: number
  name?: string
  stage?: string
  status?: string
  allow_failure?: boolean
  web_url?: string
  duration?: number | null
  started_at?: string | null
  finished_at?: string | null
}

export function mapGitLabPipelineJobFields(raw: GitLabRawJob) {
  return {
    name: raw.name ?? '',
    stage: raw.stage ?? '',
    status: raw.status ?? '',
    ...(typeof raw.allow_failure === 'boolean' ? { allowFailure: raw.allow_failure } : {}),
    webUrl: raw.web_url ?? '',
    duration: typeof raw.duration === 'number' ? raw.duration : null,
    ...gitLabRunTimes(raw)
  }
}
