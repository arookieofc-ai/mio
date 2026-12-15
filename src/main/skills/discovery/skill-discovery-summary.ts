import { access, open, stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { summarizeSkillMarkdown } from '../../../shared/skills/discovery/skill-metadata'
import {
  extractSkillRelativeLinks,
  validateSkillMarkdown,
  type SkillQualityReport
} from '../../../shared/skills/quality/skill-quality-validator'
import { bundledSkillDiscoveryName } from './bundled-skill-discovery-name'

const MAX_MARKDOWN_BYTES = 256 * 1024
const MAX_CHECKED_LINKS = 10

async function findMissingRelativeLinks(
  directoryPath: string,
  markdown: string
): Promise<string[]> {
  const relativeLinks = extractSkillRelativeLinks(markdown).slice(0, MAX_CHECKED_LINKS)
  if (relativeLinks.length === 0) {
    return []
  }
  const checks = await Promise.all(
    relativeLinks.map(async (relLink) => {
      try {
        await access(resolve(directoryPath, relLink))
        return null
      } catch {
        return relLink
      }
    })
  )
  return checks.filter((item): item is string => item !== null)
}

export async function readSkillSummary(skillFilePath: string): Promise<{
  name: string | null
  bundledName?: string
  description: string | null
  updatedAt: number | null
  quality: SkillQualityReport
} | null> {
  try {
    const fileStat = await stat(skillFilePath)
    const file = await open(skillFilePath, 'r')
    let content = ''
    try {
      const buffer = Buffer.alloc(Math.min(fileStat.size, MAX_MARKDOWN_BYTES))
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
      content = buffer.toString('utf8', 0, bytesRead)
    } finally {
      await file.close()
    }
    const summary = summarizeSkillMarkdown(content)
    const bundledName = bundledSkillDiscoveryName(summary.name, content)
    const directoryPath = dirname(skillFilePath)
    const missingRelativeLinks = await findMissingRelativeLinks(directoryPath, content)
    const quality = validateSkillMarkdown(content, {
      directoryName: basename(directoryPath),
      missingRelativeLinks
    })
    return {
      ...summary,
      ...(bundledName ? { bundledName } : {}),
      updatedAt: fileStat.mtimeMs,
      quality
    }
  } catch {
    return null
  }
}
