import type { AppIconApi } from '../../../../../shared/desktop-api/api/window-ui/app-icon-api'
import type { ExportApi } from '../../../../../shared/desktop-api/api/filesystem/filesystem-api'
import type { CustomAppIconImportResult } from '../../../../../shared/app-lifecycle/identity/app-icon'
import {
  PDF_EXPORT_FAILURE_COPY,
  type PdfExportResult
} from '../../../../../shared/document-preview/pdf-export-failure-copy'
import { translate } from '@/i18n/i18n'
import { invokePlugin, isTauriNativeHost } from '../../tauri-native-host'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'

function sanitizePdfFilename(title: string): string {
  const withoutControlChars = [...title]
    .map((char) => (char.charCodeAt(0) < 32 ? ' ' : char))
    .join('')
  const cleaned = withoutControlChars
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return `${cleaned || 'document'}.pdf`
}

export function createWebExportApi(): ExportApi {
  return {
    htmlToPdf: async ({ html, title }): Promise<PdfExportResult> => {
      if (!html.trim()) {
        return {
          success: false,
          errorCode: 'noContent',
          error: PDF_EXPORT_FAILURE_COPY.noContent
        }
      }
      if (!isTauriNativeHost() || !requireActiveEnvironmentOrNull()) {
        return {
          success: false,
          errorCode: 'failed',
          error: translate(
            'auto.web.desktopBridges.pdfExportUnavailable',
            'PDF export is unavailable in this browser session.'
          )
        }
      }
      const picked = await invokePlugin<string | null>('dialog', 'save', {
        options: {
          title: translate('auto.web.desktopBridges.exportPdfTitle', 'Export PDF'),
          defaultPath: sanitizePdfFilename(title),
          filters: [{ name: 'PDF', extensions: ['pdf'] }]
        }
      })
      if (!picked) {
        return { success: false, cancelled: true }
      }
      return callRuntimeResult<PdfExportResult>(
        'export.htmlToPdf',
        { html, title, destinationPath: picked },
        45_000
      )
    }
  }
}

export function createWebAppIconApi(): AppIconApi {
  return {
    readCustomPreview: () =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<string | null>('appIcon.readCustomPreview').catch(() => null)
        : Promise.resolve(null),
    importCustom: async () => {
      if (!isTauriNativeHost() || !requireActiveEnvironmentOrNull()) {
        return null
      }
      const picked = await invokePlugin<string | string[] | null>('dialog', 'open', {
        options: {
          title: translate(
            'auto.web.desktopBridges.selectCustomAppIconTitle',
            'Select custom app icon'
          ),
          multiple: false,
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }]
        }
      })
      const filePath = Array.isArray(picked) ? picked[0] : picked
      if (!filePath) {
        return null
      }
      return callRuntimeResult<CustomAppIconImportResult>('appIcon.importCustom', { filePath })
    },
    removeCustom: async () => {
      if (!requireActiveEnvironmentOrNull()) {
        return
      }
      await callRuntimeResult('appIcon.removeCustom').catch(() => {})
    }
  }
}
