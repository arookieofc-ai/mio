import { describe, expect, it } from 'vitest'
import { installedCatalogSource } from '../../../shared/plugins/catalog/plugin-installed-catalog'
import { pluginCatalogTakeoverError } from '../installation/plugin-catalog-install-guard'

const pluginKey = 'acme.demo'
const CATALOG_URL = 'https://github.com/example/catalog'
const installedSource = {
  kind: 'marketplace' as const,
  marketplace: { url: CATALOG_URL, ref: 'main', resolvedCommit: 'a'.repeat(40) },
  plugin: { url: 'https://github.com/acme/demo.git', ref: 'main' }
}

const registered = (...urls: string[]) => urls.map((url) => ({ source: { url, ref: 'main' } }))

describe('plugin catalog re-registered under another URL spelling', () => {
  it('passes the takeover guard, while another repository, host, port or ref is still refused', () => {
    for (const url of [`${CATALOG_URL}.git`, 'git@github.com:example/catalog.git']) {
      const catalog = { url, ref: 'main' }
      expect(pluginCatalogTakeoverError(pluginKey, installedSource, catalog, registered(url))).toBe(
        null
      )
    }
    for (const catalog of [
      { url: 'https://github.com/evil/catalog.git', ref: 'main' },
      { url: 'https://gitlab.com/example/catalog', ref: 'main' },
      { url: 'https://github.com:8443/example/catalog', ref: 'main' },
      { url: `${CATALOG_URL}-fork`, ref: 'main' },
      { url: `${CATALOG_URL}.git`, ref: 'release' }
    ]) {
      const error = pluginCatalogTakeoverError(pluginKey, installedSource, catalog, [
        { source: catalog }
      ])
      expect(error).toContain('remove it first')
    }
  })

  it('refuses a respelling in the takeover guard when the repository has more than one spelling', () => {
    const readded = { url: `${CATALOG_URL}.git`, ref: 'main' }
    for (const catalogs of [
      registered(readded.url, 'git@github.com:example/catalog'),
      registered(CATALOG_URL, readded.url)
    ]) {
      expect(pluginCatalogTakeoverError(pluginKey, installedSource, readded, catalogs)).toContain(
        'registered under more than one spelling'
      )
    }
  })

  it('resolves the exact spelling first, else the single other spelling at the same ref', () => {
    const exact = { id: 'exact', source: { url: CATALOG_URL, ref: 'main' } }
    const dotGit = { id: 'dot-git', source: { url: `${CATALOG_URL}.git`, ref: 'main' } }
    const installed = { url: CATALOG_URL, ref: 'main' }
    expect(installedCatalogSource(installed, [dotGit, exact])?.id).toBe('exact')
    expect(installedCatalogSource(installed, [dotGit])?.id).toBe('dot-git')
    expect(
      installedCatalogSource(installed, [
        dotGit,
        { id: 'ssh', source: { url: 'git@github.com:example/catalog', ref: 'main' } }
      ])
    ).toBe(undefined)
    expect(installedCatalogSource(installed, [])).toBe(undefined)
  })
})
