import { expect, it } from 'vitest'
import { isolatedCatalogConfigDigest } from './codex-project-config-isolation'

const digest = (text: string): string => isolatedCatalogConfigDigest(Buffer.from(text))

it('keeps Codex project trust edits out of the isolated catalog digest', () => {
  const base = 'model = "gpt-a"\n'
  const trusted = `${base}\n[projects."/next"]\ntrust_level = "trusted"\n`
  const untrusted = `${base}\n[projects."/next"]\ntrust_level = "untrusted"\n`
  expect(digest(trusted)).toBe(digest(base))
  expect(digest(untrusted)).toBe(digest(base))
  expect(digest(`${trusted}provider = "a"\n`)).not.toBe(digest(base))
})

it('hashes malformed Codex config bytes as-is', () => {
  expect(digest('bad = [\ntrust_level = "trusted"\n')).not.toBe(
    digest('bad = [\ntrust_level = "untrusted"\n')
  )
})
