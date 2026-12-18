import { expect, it } from 'vitest'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { ProjectHostSetup } from '../../../../shared/project/project-types'
import { projectHostSetupProjectionFromRepos } from '../../../../shared/project/host-setup/project-host-setup-projection'
import { buildSettingsNavigationMetadata } from '@/components/settings/navigation/useSettingsNavigationMetadata'
import { buildCmdJSettingsResults, rankCmdJMiddleResults } from './palette-results'
import { buildPaletteSettingsFilterPredicate, filterPaletteSettingsResults } from './palette-filter'
import { buildPaletteSettingsFilterIndex } from './palette-filter-options'

const localRepo: Repo = {
  id: 'local-repo',
  path: '/repos/local',
  displayName: 'Local App',
  badgeColor: '#000',
  addedAt: 0
}
const remoteRepo: Repo = {
  id: 'remote-repo',
  path: '/srv/remote',
  displayName: 'Remote App',
  badgeColor: '#000',
  addedAt: 0,
  executionHostId: 'ssh:box'
}

it('hides per-project Settings rows for project rows outside the active machine chip', () => {
  const repos = [localRepo, remoteRepo]
  const settingsResults = buildCmdJSettingsResults(
    buildSettingsNavigationMetadata({ isMac: true, isWindows: false, isWebClient: false, repos })
  )
  const [top] = rankCmdJMiddleResults({ query: 'Remote App', settingsResults, actionResults: [] })
  expect(top).toMatchObject({ sectionId: 'repo-remote-repo', qualityClass: 'exact-intent' })

  expect(keptProjectSettingsSectionIds(repos, { hostIds: ['local'], repoIds: [] })).toEqual([
    'repo-local-repo'
  ])
})

function keptProjectSettingsSectionIds(
  repos: Repo[],
  filter: { hostIds: string[]; repoIds: string[] },
  plannedSetups: ProjectHostSetup[] = []
): string[] {
  const projection = projectHostSetupProjectionFromRepos(repos)
  const projectHostSetups = [...projection.setups, ...plannedSetups]
  const index = buildPaletteSettingsFilterIndex({
    repos,
    projectHostSetups,
    defaultHostId: 'local'
  })
  const sections = buildSettingsNavigationMetadata({
    isMac: true,
    isWindows: false,
    isWebClient: false,
    repos,
    projectGrouping: { projects: projection.projects, projectHostSetups }
  })
  const sectionIds = filterPaletteSettingsResults(
    buildCmdJSettingsResults(sections),
    buildPaletteSettingsFilterPredicate(filter, index)
  ).map((result) => result.sectionId)
  return [...new Set(sectionIds)].filter((sectionId) => sectionId.startsWith('repo-'))
}

const upstream = { owner: 'acme', repo: 'app' }

it('keeps a project Settings row under the chip of a non-representative checkout', () => {
  const localCheckout: Repo = { ...localRepo, id: 'a-local', upstream }
  const remoteCheckout: Repo = { ...remoteRepo, id: 'c-remote', upstream }
  expect(
    keptProjectSettingsSectionIds([localCheckout, remoteCheckout], {
      hostIds: ['ssh:box'],
      repoIds: []
    })
  ).toEqual(['repo-a-local'])

  const firstClone: Repo = { ...localRepo, id: 'a-clone', upstream }
  const secondClone: Repo = { ...localRepo, id: 'b-clone', path: '/repos/b', upstream }
  expect(
    keptProjectSettingsSectionIds([firstClone, secondClone], { hostIds: [], repoIds: ['b-clone'] })
  ).toEqual(['repo-a-clone', 'repo-b-clone'])
})

it('ignores planned setups, which have no repo yet, when matching project Settings rows', () => {
  const repos = [localRepo, remoteRepo]
  const remoteSetup = projectHostSetupProjectionFromRepos(repos).setups.find(
    (setup) => setup.repoId === remoteRepo.id
  )
  if (!remoteSetup) {
    throw new Error('expected a setup for the remote repo')
  }
  const plannedSetup: ProjectHostSetup = {
    ...remoteSetup,
    id: `${remoteSetup.projectId}:ssh:other`,
    hostId: 'ssh:other',
    executionHostId: 'ssh:other',
    repoId: '',
    path: '',
    setupState: 'not-set-up',
    setupMethod: 'provisioned'
  }
  expect(
    keptProjectSettingsSectionIds(repos, { hostIds: ['local'], repoIds: [] }, [plannedSetup])
  ).toEqual(['repo-local-repo'])
})
