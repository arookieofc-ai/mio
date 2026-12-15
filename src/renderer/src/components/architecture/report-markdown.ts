import type { ImpactDocument } from './impact-document'

function inline(value: string) {
  const text = value.replace(/[\r\n\u2028\u2029]+/g, ' ')
  const fence = '`'.repeat(
    1 + Math.max(0, ...Array.from(text.matchAll(/`+/g), (match) => match[0].length))
  )
  return `${fence} ${text} ${fence}`
}

export function reportMarkdown(doc: ImpactDocument) {
  const rows = [
    `# ${doc.title}`,
    '',
    [doc.subtitle, doc.head ? inline(doc.head) : undefined].filter(Boolean).join(' · '),
    '',
    doc.description,
    '',
    doc.facts.join('  /  ') + (doc.lines ? `  /  +${doc.lines.added} −${doc.lines.removed}` : ''),
    '',
    ...doc.groups.map(
      (group) => `- ${group.title} · ${group.items.map((mod) => inline(mod.label)).join(' / ')}`
    ),
    '',
    doc.current,
    doc.previous ?? '',
    '',
    ...doc.warnings.map((warning) => `> ${warning}`),
    '',
    doc.conclusion
  ]
  for (const section of [...doc.sections, ...doc.review]) {
    rows.push('', `## ${section.title}`, '')
    if (section.hint) {
      rows.push(section.hint, '')
    }
    for (const item of section.items) {
      const note = item.note ? ` · ${inline(item.note)}` : ''
      rows.push(`- ${inline(item.label)}${note}`)
      for (const source of item.sources ?? []) {
        rows.push(`  - ${inline(`${source.path}:${source.line}`)}`)
      }
    }
  }
  return `${rows.join('\n').replace(/\n{3,}/g, '\n\n')}\n`
}
