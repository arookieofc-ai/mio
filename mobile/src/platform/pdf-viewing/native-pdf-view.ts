import { presentPdf } from '../../../modules/mio-mobile-web-shell/src/index'
import { pdfViewParamsSchema } from '../../mobile-web-shell/bridge/native-capabilities/bridge-native-verbs'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  createNativeHostFileHandoff,
  useNativeHostFileHandoff
} from '../host-file-handoff/native-host-file-handoff'

export function createNativePdfViewer(
  readClient: () => RpcClient | null,
  isFocused: () => boolean
) {
  return createNativeHostFileHandoff({
    folder: 'mio-pdf',
    noun: 'PDF',
    outdatedHostCode: 'native_pdf_host_outdated',
    allowEmpty: false,
    readClient,
    isFocused,
    parseRequest: (params) => pdfViewParamsSchema.parse(params),
    present: (uri) => presentPdf(uri)
  })
}

export function useNativePdfViewer(
  hostId: string,
  sessionId: string | null
): (params: unknown) => Promise<unknown> {
  return useNativeHostFileHandoff(hostId, sessionId, createNativePdfViewer).serve
}
