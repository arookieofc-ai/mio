import { access, constants, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runProcess } from '@mio/process-host'
import { hostAdminMethod } from '../method-by-permission'
import {
  PDF_EXPORT_FAILURE_COPY,
  type PdfExportResult
} from '../../../../../shared/document-preview/pdf-export-failure-copy'
import { ExportHtmlToPdfParams } from '../../../../../shared/rpc-contract/desktop-features/desktop-feature-params'

const PDF_EXPORT_TIMEOUT_MS = 30_000

async function findHeadlessPdfBrowser(): Promise<string | null> {
  const candidates: string[] = []
  if (process.platform === 'win32') {
    const roots = [
      process.env.ProgramW6432,
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA
    ].filter((root): root is string => Boolean(root))
    for (const root of roots) {
      candidates.push(
        join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        join(root, 'Chromium', 'Application', 'chrome.exe')
      )
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    )
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge'
    )
  }
  const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK
  for (const candidate of candidates) {
    try {
      await access(candidate, mode)
      return candidate
    } catch {
      // Keep scanning
    }
  }
  return null
}

export const EXPORT_RPC_METHODS = [
  hostAdminMethod(
    'export.htmlToPdf',
    ExportHtmlToPdfParams,
    async (params): Promise<PdfExportResult> => {
      if (!params.html.trim()) {
        return {
          success: false,
          errorCode: 'noContent',
          error: PDF_EXPORT_FAILURE_COPY.noContent
        }
      }
      const browser = await findHeadlessPdfBrowser()
      if (!browser) {
        return {
          success: false,
          errorCode: 'failed',
          error:
            'No Chromium, Chrome, or Edge browser was found to render the PDF on this computer.'
        }
      }
      const workDir = await mkdtemp(join(tmpdir(), 'mio-pdf-export-'))
      const htmlPath = join(workDir, 'document.html')
      try {
        await writeFile(htmlPath, params.html, 'utf8')
        const htmlUrl = pathToFileURL(htmlPath).toString()
        const run = await runProcess({
          program: browser,
          args: [
            '--headless=new',
            '--disable-gpu',
            '--no-first-run',
            '--no-default-browser-check',
            '--no-pdf-header-footer',
            `--print-to-pdf=${params.destinationPath}`,
            htmlUrl
          ],
          timeoutMs: PDF_EXPORT_TIMEOUT_MS
        })
        if (run.timedOut) {
          return {
            success: false,
            errorCode: 'timedOut',
            error: PDF_EXPORT_FAILURE_COPY.timedOut
          }
        }
        const pdfStat = await stat(params.destinationPath).catch(() => null)
        if (!pdfStat?.isFile() || pdfStat.size === 0) {
          return {
            success: false,
            errorCode: 'failed',
            error: run.stderr.trim() || PDF_EXPORT_FAILURE_COPY.failed
          }
        }
        return { success: true, filePath: params.destinationPath }
      } catch (error) {
        return {
          success: false,
          errorCode: 'failed',
          error: error instanceof Error ? error.message : PDF_EXPORT_FAILURE_COPY.failed
        }
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  )
]
