import { StringDecoder } from 'node:string_decoder'
import { MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES } from './source-control-generation-limits'

export function createBoundedAgentOutput(onLimit: () => void) {
  const decoder = new StringDecoder('utf8')
  let bytes = 0
  const chunks: string[] = []
  return {
    write(chunk: Buffer) {
      if (bytes > MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES) {
        return
      }
      bytes += chunk.byteLength
      if (bytes > MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES) {
        onLimit()
        return
      }
      chunks.push(decoder.write(chunk))
    },
    end: () => chunks.join('') + decoder.end()
  }
}
