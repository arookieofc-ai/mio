import { describe, expect, it } from 'vitest'
import {
  findMatchingTabCreateMenuOptions,
  type TabCreateMenuOption
} from './tab-create-menu-options'

function matchingIds(query: string, options: readonly TabCreateMenuOption[]): string[] {
  return findMatchingTabCreateMenuOptions(query, options).map((option) => option.id)
}

describe('findMatchingTabCreateMenuOptions', () => {
  it('matches a translated label or keyword typed in its own script', () => {
    const options: TabCreateMenuOption[] = [
      {
        id: 'new-terminal',
        kind: 'new-terminal',
        label: '새로운 터미널',
        keywords: ['터미널', 'shell']
      },
      {
        id: 'new-browser',
        kind: 'new-browser',
        label: '새 브라우저 탭',
        keywords: ['브라우저', '웹']
      }
    ]
    expect(matchingIds('터미널', options)).toEqual(['new-terminal'])
    expect(matchingIds('브라우', options)).toEqual(['new-browser'])
  })

  it('matches a Turkish query typed with an uppercase dotted I', () => {
    const options: TabCreateMenuOption[] = [
      {
        id: 'new-browser',
        kind: 'new-browser',
        label: 'Yeni İnternet Sekmesi',
        keywords: ['internet', 'web']
      }
    ]
    expect(matchingIds('İNTERNET', options)).toEqual(['new-browser'])
    expect(matchingIds('SEKME', options)).toEqual(['new-browser'])
  })

  it('matches an accented query pasted in decomposed form', () => {
    const options: TabCreateMenuOption[] = [
      {
        id: 'new-terminal',
        kind: 'new-terminal',
        label: 'Nouvel éditeur',
        keywords: ['éditeur']
      }
    ]
    expect(matchingIds('e\u0301diteur', options)).toEqual(['new-terminal'])
  })
})
