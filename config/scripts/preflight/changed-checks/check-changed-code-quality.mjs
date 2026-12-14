import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@mio/process-host'
import { scanAstGrep } from '../../static-analysis/structural-scan/ast-grep-scan.mjs'
import { resolveOxlintInvocation } from '../../tool-invocation/oxlint-cli-invocation.mjs'
import { createExistingTypeAssertionMatcher } from '../../static-analysis/type-assertion-budget/existing-type-assertions.mjs'
import { chunkForCommandLine } from './changed-check-path-arguments.mjs'
import {
  collectAddedLineRanges,
  runGit,
  SOURCE_FILE_PATTERN,
  splitNullDelimited
} from './changed-source-line-ranges.mjs'
export {
  collectAddedLineRanges,
  isRootCodeQualityPath,
  parseAddedLineRanges
} from './changed-source-line-ranges.mjs'
import {
  JS_PLUGINS_CONFIG,
  JS_PLUGIN_DISABLE_PATTERN,
  SECONDARY_SCAN_DISABLE_PATTERN
} from './secondary-scan-directive-pattern.mjs'
import {
  findBackgroundLaunchViolations,
  findTestFocusStealViolations,
  findVagueModuleNames,
  overlapsAddedLines
} from './changed-code-policy-checks.mjs'
export {
  findBackgroundLaunchViolations,
  findTestFocusStealViolations,
  findVagueModuleNames,
  overlapsAddedLines
} from './changed-code-policy-checks.mjs'

const CASTING_RULE = 'typescript/consistent-type-assertions'
const CASTING_DISABLE_PATTERN =
  /\/[/*]\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?\s[^\n]*typescript\/consistent-type-assertions/
// Interpolated so this line is not itself a casting directive the gate would scan.
const CASTING_SUPPRESSION_FORM = `// oxlint-disable-next-line ${CASTING_RULE} -- SAFETY: <why this cast is sound>`
const CASTING_HINT = `Use a type annotation, \`satisfies\`, or a type guard instead (\`as const\` is allowed). If a cast is unavoidable, put \`${CASTING_SUPPRESSION_FORM}\` on the line above it.`
const ANTI_SLOP_DISABLE_PATTERN =
  /\/[/*]\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?\s[^\n]*\banti-slop\//
const REACT_DOCTOR_DISABLE_PATTERN =
  /^\s*\/[/*]\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?\s+react-doctor\/[\w-]+(?:\s*,\s*react-doctor\/[\w-]+)*\s*(?:--(?:(?!\*\/).)*)?(?:\*\/)?\s*$/
const EXPLICIT_DISABLE_RULE_PATTERN = /(?:-disable(?:-next-line|-line)?\s+|^)[\w-]+(?:\/[\w-]+)?/
export const OXLINT_SCANS = [
  {
    // Leave config discovery enabled so mobile’s nested config can disable root rules.
    label: 'code quality',
    args: ['--report-unused-disable-directives-severity', 'warn']
  },
  {
    // Keep JS plugins in gates: transferring every AST to Node slows the default native scan.
    label: 'JS plugins',
    args: ['--config', JS_PLUGINS_CONFIG]
  },
  {
    label: 'casting code quality',
    args: ['--config', 'config/oxlint-code-quality-casting.json']
  },
  {
    // CI native audit runs before mobile install and cannot see its cycles; keep local changed gate aligned.
    label: 'focused plugins',
    args: [
      '--config',
      'config/oxlint-code-quality-native-plugins.json',
      '--allow',
      'import/no-cycle'
    ]
  },
  {
    label: 'type-aware code quality',
    args: ['--type-aware', '--config', 'config/oxlint-code-quality-type-aware.json']
  },
  {
    // Gate added lines against unhandled/misused promises without blocking on legacy debt.
    label: 'async promise safety',
    args: ['--type-aware', '--config', 'config/oxlint-code-quality-async-safety.json']
  },
  {
    label: 'React Doctor',
    args: [
      '--config',
      'config/oxlint-react-doctor.json',
      '--report-unused-disable-directives-severity',
      'warn'
    ]
  },
  {
    // Gate added lines against existing renderer design debt (~4.7k findings).
    label: 'design system',
    args: ['--config', 'config/oxlint-design-system.json']
  }
]

const SUPPRESSED_REACT_DOCTOR_DIAGNOSTICS = new Map([
  [
    'react-doctor(no-adjust-state-on-prop-change)',
    new Set([
      'src/renderer/src/components/task-page/github/issue-creation/use-task-page-github-issue-draft.ts',
      'src/renderer/src/components/task-page/jira/creation/use-task-page-jira-creation-state.ts'
    ])
  ],
  [
    'react-doctor(no-derived-state-effect)',
    new Set([
      // The open-cycle reset effect predates this entry; it surfaced when its body changed.
      'src/renderer/src/components/right-sidebar/source-control/ai/useSourceControlAgentActionDialog.ts'
    ])
  ],
  [
    // Existing timer effects clean variable handle sets through addTimer; rule expects one named handle and falsely reports both.
    // Exemption is per-file, covering those two effects; this file has no other timer effects.
    'react-doctor(effect-needs-cleanup)',
    new Set(['mobile/src/session/use-mobile-session-startup.ts'])
  ]
])

function parseOxlintOutput(stdout, label) {
  const start = stdout.indexOf('{')
  const end = stdout.lastIndexOf('}')
  if (start === -1 || end === -1) {
    throw new Error(`${label} did not return Oxlint JSON output.`)
  }
  return JSON.parse(stdout.slice(start, end + 1))
}

function normalizedDiagnosticPath(root, filename) {
  const absolutePath = path.isAbsolute(filename) ? filename : path.join(root, filename)
  return path.relative(root, absolutePath).split(path.sep).join('/')
}

export function createDiagnosticSourceReader(root) {
  let current
  return (filename) => {
    const absolutePath = path.isAbsolute(filename) ? filename : path.join(root, filename)
    if (current?.absolutePath !== absolutePath) {
      const bytes = readFileSync(absolutePath)
      let lines
      current = {
        absolutePath,
        bytes,
        highlightedLines(range) {
          lines ??= bytes.toString('utf8').split(/\r?\n/)
          return lines.slice(range.start - 1, range.end)
        }
      }
    }
    return current
  }
}

function diagnosticLineRange(readSource, filename, span) {
  const startLine = span.line
  if (!Number.isInteger(startLine)) {
    return null
  }
  if (!Number.isInteger(span.offset) || !Number.isInteger(span.length) || span.length === 0) {
    return { start: startLine, end: startLine }
  }
  const highlighted = readSource(filename)
    .bytes.subarray(span.offset, span.offset + span.length)
    .toString('utf8')
  return { start: startLine, end: startLine + (highlighted.match(/\n/g)?.length ?? 0) }
}

// Split files mark moved code added; exempt diagnostic blocks already verbatim/contiguous in touched base files to avoid demanding unrelated edits.
function normalizeSourceLine(line) {
  return line.replace(/\s+/g, ' ').trim()
}

function readBaseSourceBatch(root, comparisonBase, files) {
  // Git 2.25 supports --batch; its newline protocol cannot represent newline paths.
  if (files.some((file) => /[\r\n]/.test(`${comparisonBase}:${file}`))) {
    return null
  }
  try {
    const result = runProcessSync({
      program: 'git',
      args: ['cat-file', '--batch'],
      cwd: root,
      input: files.map((file) => `${comparisonBase}:${file}\n`).join(''),
      captureStdoutAsBytes: true,
      maxOutputBytes: 64 * 1024 * 1024,
      timeoutMs: null
    })
    if (result.code !== 0 || !result.stdoutBytes) {
      return null
    }
    const output = result.stdoutBytes
    const sources = []
    let offset = 0
    for (const file of files) {
      const end = output.indexOf(10, offset)
      if (end === -1) {
        return null
      }
      const header = output.subarray(offset, end).toString('utf8')
      offset = end + 1
      if (header === `${comparisonBase}:${file} missing`) {
        continue
      }
      const match = /^[0-9a-f]{40}(?:[0-9a-f]{24})? blob (\d+)$/.exec(header)
      if (!match) {
        return null
      }
      const size = Number(match[1])
      if (!Number.isSafeInteger(size) || output[offset + size] !== 10) {
        return null
      }
      sources.push({ file, source: output.subarray(offset, offset + size).toString('utf8') })
      offset += size + 1
    }
    return offset === output.length ? sources : null
  } catch {
    // Preserve per-file reads when a batch exceeds the output limit or cannot run.
    return null
  }
}

function collectBaseSources(root, comparisonBase, files = null) {
  // Read all touched base paths including deletions/rename sources; split code may no longer exist under current paths.
  const paths =
    files ??
    splitNullDelimited(
      runGit(root, ['diff', '--name-only', '--no-renames', '-z', comparisonBase, '--'])
    ).filter((file) => SOURCE_FILE_PATTERN.test(file))
  const records = []
  for (let start = 0; start < paths.length; start += 32) {
    const batch = paths.slice(start, start + 32)
    let sources = readBaseSourceBatch(root, comparisonBase, batch)
    if (sources === null) {
      sources = []
      for (const file of batch) {
        try {
          const result = runProcessSync({
            program: 'git',
            args: ['show', `${comparisonBase}:${file}`],
            cwd: root,
            maxOutputBytes: 64 * 1024 * 1024,
            timeoutMs: null
          })
          if (result.code === 0) {
            sources.push({ file, source: result.stdout })
          }
        } catch {
          // Failed source reads were already skipped by the per-file implementation.
          continue
        }
      }
    }
    records.push(...sources)
  }
  return records
}

export function collectBaseLineBlocks(root, comparisonBase, files = null) {
  return collectBaseSources(root, comparisonBase, files).map(({ source }) =>
    source.split(/\r?\n/).map(normalizeSourceLine).filter(Boolean)
  )
}

function assertionBaselineSources(root, comparisonBase, sources) {
  const { name } = JSON.parse(runGit(root, ['show', `${comparisonBase}:package.json`]))
  if (name !== 'orca') {
    return sources
  }
  // Keep the assertion baseline valid across the source identity rename.
  return sources.flatMap((entry) => {
    const source = entry.source.replace(/ORCA(?:-IDE)?|Orca(?:-ide)?|orca(?:-ide)?/g, (name) => {
      if (name.startsWith('ORCA')) {
        return 'MIO'
      }
      return name.startsWith('Orca') ? 'Mio' : 'mio'
    })
    return source === entry.source ? [entry] : [entry, { ...entry, source }]
  })
}

export function isMovedCode(highlightedLines, baseBlocks) {
  return createMovedCodeMatcher(baseBlocks)(highlightedLines)
}

export function createMovedCodeMatcher(baseBlocks) {
  const indexedBlocks = new Map()
  return (highlightedLines) => matchMovedCode(highlightedLines, baseBlocks, indexedBlocks)
}

function matchMovedCode(highlightedLines, baseBlocks, indexedBlocks) {
  const needle = highlightedLines.map(normalizeSourceLine).filter((line) => line !== '')
  if (needle.length === 0) {
    return false
  }
  // Moved diagnostics can extend into changed dependency arrays; require same base anchor, preserved order and near-complete span rather than exact whole-block equality.
  const MIN_COVERAGE = 0.9
  return baseBlocks.some((block) => {
    let indexed = indexedBlocks.get(block)
    if (!indexed) {
      const lines = block.map(normalizeSourceLine).filter(Boolean)
      const firstIndex = new Map()
      for (let index = 0; index < lines.length; index += 1) {
        if (!firstIndex.has(lines[index])) {
          firstIndex.set(lines[index], index)
        }
      }
      indexed = { lines, firstIndex }
      indexedBlocks.set(block, indexed)
    }
    let cursor = indexed.firstIndex.get(needle[0])
    if (cursor === undefined) {
      return false
    }
    let matched = 1
    while (matched < needle.length) {
      cursor = indexed.lines.indexOf(needle[matched], cursor + 1)
      if (cursor === -1) {
        break
      }
      matched += 1
    }
    return matched / needle.length >= MIN_COVERAGE
  })
}

function diagnosticHighlightedLines(readSource, filename, span) {
  const range = diagnosticLineRange(readSource, filename, span)
  return range ? readSource(filename).highlightedLines(range) : []
}

export function diagnosticTouchesAddedLines(
  diagnostic,
  rangesByFile,
  root = process.cwd(),
  baseBlocks = [],
  movedCodeMatcher = isMovedCode,
  existingAssertionMatcher = () => false,
  readSource = createDiagnosticSourceReader(root)
) {
  const file = normalizedDiagnosticPath(root, diagnostic.filename)
  const ranges = rangesByFile.get(file)
  if (!ranges) {
    return false
  }
  return (diagnostic.labels ?? []).some((label) => {
    const lineRange = diagnosticLineRange(readSource, diagnostic.filename, label.span)
    if (lineRange === null || !overlapsAddedLines(lineRange.start, lineRange.end, ranges)) {
      return false
    }
    if (diagnostic.code === 'typescript(consistent-type-assertions)') {
      const { offset, length } = label.span
      if (Number.isInteger(offset) && offset >= 0 && Number.isInteger(length) && length > 0) {
        const source = readSource(diagnostic.filename).bytes
        if (offset + length <= source.length) {
          const fragment = source.subarray(offset, offset + length).toString('utf8')
          if (existingAssertionMatcher(fragment)) {
            return false
          }
        }
      }
    }
    return !movedCodeMatcher(
      readSource(diagnostic.filename).highlightedLines(lineRange),
      baseBlocks
    )
  })
}

function annotationValue(value) {
  return String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
}

function printDiagnostic(diagnostic, root) {
  const file = normalizedDiagnosticPath(root, diagnostic.filename)
  const line = diagnostic.labels?.[0]?.span?.line ?? 1
  const code = diagnostic.code ?? 'oxlint'
  const message =
    code === 'typescript(consistent-type-assertions)'
      ? `${diagnostic.message} ${CASTING_HINT}`
      : diagnostic.message
  console.error(
    `::error file=${annotationValue(file)},line=${line},title=${annotationValue(code)}::${annotationValue(message)}`
  )
  console.error(`${file}:${line} ${code}: ${message}`)
}

// Why: only the casting scan enforces `assertionStyle: never`, so under the root config an
// `as` cast is legal and the required SAFETY: directive reads as unused. The untyped
// scan reports that as a warning, which the gate counts, so exempt exactly those directives.
export function isCastingDirectiveUnusedWarning(
  diagnostic,
  root,
  readSource = createDiagnosticSourceReader(root)
) {
  if (!/^Unused (?:oxlint|eslint)-disable/.test(diagnostic.message ?? '')) {
    return false
  }
  return (diagnostic.labels ?? []).some((label) =>
    diagnosticHighlightedLines(readSource, diagnostic.filename, label.span).some((line) =>
      CASTING_DISABLE_PATTERN.test(line)
    )
  )
}

// Unloaded plugin directives are checked by their owning scan.
export function isUnloadedPluginDirectiveUnusedWarning(
  diagnostic,
  root,
  scanLabel,
  readSource = createDiagnosticSourceReader(root)
) {
  if (!/^Unused (?:oxlint|eslint)-disable/.test(diagnostic.message ?? '')) {
    return false
  }
  if (scanLabel === 'React Doctor') {
    const labels = diagnostic.labels ?? []
    return (
      labels.length > 0 &&
      labels.every(({ span }) => {
        if (span.offset === undefined || span.length === undefined) {
          return false
        }
        // Oxlint spans use UTF-8 byte offsets, including before non-ASCII comments.
        const directive = readSource(diagnostic.filename)
          .bytes.subarray(span.offset, span.offset + span.length)
          .toString('utf8')
        const rules = directive.split('--')[0]
        return EXPLICIT_DISABLE_RULE_PATTERN.test(rules) && !/\breact-doctor\//.test(rules)
      })
    )
  }
  return (diagnostic.labels ?? []).some((label) =>
    diagnosticHighlightedLines(readSource, diagnostic.filename, label.span).some(
      (line) =>
        ANTI_SLOP_DISABLE_PATTERN.test(line) ||
        REACT_DOCTOR_DISABLE_PATTERN.test(line) ||
        JS_PLUGIN_DISABLE_PATTERN.test(line) ||
        (scanLabel === 'code quality' && SECONDARY_SCAN_DISABLE_PATTERN.test(line))
    )
  )
}

// Why: oxlint cannot require that every casting suppression carry a
// line-specific SAFETY: rationale, so the directive text itself is checked over added lines.
export function findCastingDirectivesMissingSafety(root, rangesByFile) {
  const findings = []
  for (const [file, ranges] of rangesByFile) {
    const absolutePath = path.join(root, file)
    if (!existsSync(absolutePath)) {
      continue
    }
    readFileSync(absolutePath, 'utf8')
      .split(/\r?\n/)
      .forEach((text, index) => {
        const line = index + 1
        if (
          CASTING_DISABLE_PATTERN.test(text) &&
          !text.includes('SAFETY:') &&
          overlapsAddedLines(line, line, ranges)
        ) {
          findings.push({
            filename: file,
            code: `${CASTING_RULE} (missing SAFETY:)`,
            message: `Suppressing ${CASTING_RULE} requires a line-specific "SAFETY:" explanation, e.g. \`${CASTING_SUPPRESSION_FORM}\`.`,
            labels: [{ span: { line } }]
          })
        }
      })
  }
  return findings
}

function isSuppressedDiagnostic(diagnostic, root) {
  const files = SUPPRESSED_REACT_DOCTOR_DIAGNOSTICS.get(diagnostic.code)
  return files?.has(normalizedDiagnosticPath(root, diagnostic.filename)) ?? false
}

function runOxlintScan(root, scan, files) {
  const { command, prefixArgs } = resolveOxlintInvocation(root)
  const result = spawnSync(command, [...prefixArgs, ...scan.args, '--format', 'json', ...files], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true
  })
  if (result.error) {
    throw result.error
  }
  if (!result.stdout.trim()) {
    process.stderr.write(result.stderr)
    throw new Error(`${scan.label} failed before producing diagnostics.`)
  }
  return parseOxlintOutput(result.stdout, scan.label).diagnostics ?? []
}

/** ast-grep matches as Oxlint-shaped diagnostics; `info` flaky-test rules are owned by their ratchet. */
export function runAstGrepScan(root, files) {
  return scanAstGrep(root, { minSeverity: 'warning', paths: files }).map((match) => ({
    filename: match.file,
    code: `ast-grep(${match.ruleId})`,
    message: match.message,
    labels: [
      {
        span: {
          line: match.range.start.line + 1,
          offset: match.range.byteOffset.start,
          length: match.range.byteOffset.end - match.range.byteOffset.start
        }
      }
    ]
  }))
}

export function main(
  root = process.cwd(),
  requestedBase = process.argv.slice(2).find((argument) => argument !== '--')
) {
  const { comparisonBase, rangesByFile, introducedFiles } = collectAddedLineRanges(
    root,
    requestedBase
  )
  const files = [...rangesByFile.keys()]
  const moduleNameFindings = findVagueModuleNames(introducedFiles)
  if (files.length === 0) {
    for (const diagnostic of moduleNameFindings) {
      printDiagnostic(diagnostic, root)
    }
    if (moduleNameFindings.length > 0) {
      return 1
    }
    console.log(
      `Changed-code quality gate: no changed JavaScript or TypeScript since ${comparisonBase.slice(0, 12)}.`
    )
    return 0
  }

  const baseSources = collectBaseSources(root, comparisonBase)
  const baseBlocks = baseSources.map(({ source }) => source.split(/\r?\n/))
  const movedCodeMatcher = createMovedCodeMatcher(baseBlocks)
  const existingAssertionMatcher = createExistingTypeAssertionMatcher(
    assertionBaselineSources(root, comparisonBase, baseSources)
  )

  const batches = process.platform === 'win32' ? chunkForCommandLine(files) : [files]
  let failures = 0
  for (const scan of OXLINT_SCANS) {
    const readSource = createDiagnosticSourceReader(root)
    const diagnostics = batches
      .flatMap((batch) => runOxlintScan(root, scan, batch))
      .filter(
        (diagnostic) =>
          !isSuppressedDiagnostic(diagnostic, root) &&
          !isCastingDirectiveUnusedWarning(diagnostic, root, readSource) &&
          !isUnloadedPluginDirectiveUnusedWarning(diagnostic, root, scan.label, readSource) &&
          diagnosticTouchesAddedLines(
            diagnostic,
            rangesByFile,
            root,
            baseBlocks,
            movedCodeMatcher,
            existingAssertionMatcher,
            readSource
          )
      )
    for (const diagnostic of diagnostics) {
      printDiagnostic(diagnostic, root)
    }
    failures += diagnostics.length
    console.log(
      `${scan.label}: ${diagnostics.length} new finding(s) across ${files.length} changed file(s).`
    )
  }

  const readAstSource = createDiagnosticSourceReader(root)
  const astGrepFindings = batches
    .flatMap((batch) => runAstGrepScan(root, batch))
    .filter((diagnostic) =>
      diagnosticTouchesAddedLines(
        diagnostic,
        rangesByFile,
        root,
        baseBlocks,
        movedCodeMatcher,
        undefined,
        readAstSource
      )
    )
  for (const diagnostic of astGrepFindings) {
    printDiagnostic(diagnostic, root)
  }
  failures += astGrepFindings.length
  console.log(
    `ast-grep: ${astGrepFindings.length} new finding(s) across ${files.length} changed file(s).`
  )

  const missingSafety = findCastingDirectivesMissingSafety(root, rangesByFile)
  for (const diagnostic of missingSafety) {
    printDiagnostic(diagnostic, root)
  }
  failures += missingSafety.length
  console.log(
    `casting SAFETY: rationale: ${missingSafety.length} new finding(s) across ${files.length} changed file(s).`
  )

  for (const diagnostic of [
    ...moduleNameFindings,
    ...findBackgroundLaunchViolations(root, rangesByFile),
    ...findTestFocusStealViolations(root, rangesByFile)
  ]) {
    printDiagnostic(diagnostic, root)
    failures += 1
  }

  if (failures > 0) {
    console.error(
      `Changed-code quality gate failed with ${failures} finding(s) since ${comparisonBase.slice(0, 12)}.`
    )
    return 1
  }
  console.log(`Changed-code quality gate passed since ${comparisonBase.slice(0, 12)}.`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
