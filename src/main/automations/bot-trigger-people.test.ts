import { describe, expect, it } from 'vitest'
import type { AutomationEventTrigger } from '../../shared/automation-event-triggers'
import {
  assertCloudTakesTriggers,
  CI_FINISHED_TRIGGERS_UNSUPPORTED,
  type TriggerPeopleSearch,
  withTriggerPeople
} from './bot-trigger-people'

const ALL = { own: true, github2: true, workflows: true, ciFinished: true }

describe('assertCloudTakesTriggers: github.ci_finished', () => {
  const subject = 'stablyai/orca#482'
  const ciFinished: AutomationEventTrigger = {
    id: 'r1',
    source: 'github',
    event: 'ci_finished',
    subject
  }
  const ciPassed: AutomationEventTrigger = {
    id: 'r2',
    source: 'github',
    event: 'ci_passed',
    subject
  }

  it('takes a new rule only from an Mio Cloud that sends it, and keeps one already saved', () => {
    expect(() => assertCloudTakesTriggers(ALL, [ciFinished])).not.toThrow()
    expect(() => assertCloudTakesTriggers({ ...ALL, ciFinished: false }, [ciFinished])).toThrow(
      CI_FINISHED_TRIGGERS_UNSUPPORTED
    )
    expect(() =>
      assertCloudTakesTriggers({ ...ALL, ciFinished: false }, [ciFinished], [ciFinished])
    ).not.toThrow()
    expect(() => assertCloudTakesTriggers({ ...ALL, ciFinished: false }, [ciPassed])).not.toThrow()
  })
})

describe('a person every linked Slack workspace lists', () => {
  const fromSam: AutomationEventTrigger = {
    id: 'r1',
    source: 'slack',
    event: 'mentioned',
    from: ['@Sam']
  }
  // Mio Cloud's merged lists, workspace by workspace: an Enterprise Grid user keeps one id in each.
  const listing =
    (...people: { id: string; name: string }[]): TriggerPeopleSearch =>
    async () =>
      people

  it.each([
    [
      'the same name',
      [
        { id: 'W0123SAM', name: 'Sam' },
        { id: 'W0123SAM', name: 'Sam' }
      ]
    ],
    [
      'a guest label first',
      [
        { id: 'W0123SAM', name: 'Sam (guest)' },
        { id: 'W0123SAM', name: 'Sam' }
      ]
    ],
    [
      'differently cased names',
      [
        { id: 'W0123SAM', name: 'Sam' },
        { id: 'W0123SAM', name: 'sam' }
      ]
    ]
  ])('resolves one id listed under %s', async (_, people) => {
    const [rule] = (await withTriggerPeople(listing(...people), [fromSam])) ?? []
    expect(rule).toMatchObject({ from: ['W0123SAM'], names: { W0123SAM: 'Sam' } })
  })

  it('keeps two people who share a name ambiguous, naming each id once', async () => {
    const search = listing(
      { id: 'W0123SAM', name: 'Sam' },
      { id: 'U0456SAM', name: 'Sam' },
      { id: 'W0123SAM', name: 'Sam' }
    )
    await expect(withTriggerPeople(search, [fromSam])).rejects.toThrow(
      /pass one of these ids: W0123SAM \(Sam\), U0456SAM \(Sam\)$/
    )
  })
})
