import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[4] + sorted[5]) / 2
}

export function measureMobileSort(arms, count) {
  assert.deepEqual(arms.after(), arms.before())
  const iterations = count < 100 ? 100 : 10
  const samples = { before: [], after: [] }
  function run(arm) {
    const start = performance.now()
    for (let i = 0; i < iterations; i++) {
      arms[arm]()
    }
    return (performance.now() - start) / iterations
  }
  run('before')
  run('after')
  for (const pair of buildCounterbalancedSchedule(10, 'before', 'after')) {
    for (const arm of pair) {
      samples[arm].push(run(arm))
    }
  }
  const dateParses = {}
  const nativeParse = Date.parse
  for (const arm of ['before', 'after']) {
    let calls = 0
    Date.parse = (value) => {
      calls++
      return nativeParse(value)
    }
    try {
      arms[arm]()
    } finally {
      Date.parse = nativeParse
    }
    dateParses[arm] = calls
  }
  return { dateParses, beforeMs: median(samples.before), afterMs: median(samples.after), samples }
}
