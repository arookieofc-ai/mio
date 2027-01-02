import nacl from 'tweetnacl'
import type WebSocket from 'ws'

export type RpcResponse = {
  id: string
  ok: boolean
  streaming?: true
  result?: Record<string, unknown>
  error?: { code: string; message: string }
  _meta?: { runtimeId: string }
}

export type PendingRequest = {
  method: string
  resolve: (response: RpcResponse) => void
  reject: (error: Error) => void
}

export function createMobileReproE2ee(serverPublicKeyB64: string) {
  const clientKeys = nacl.box.keyPair()
  const serverPublicKey = Buffer.from(serverPublicKeyB64, 'base64')
  const sharedKey = nacl.box.before(new Uint8Array(serverPublicKey), clientKeys.secretKey)

  const encrypt = (plaintext: string): string => {
    const nonce = nacl.randomBytes(nacl.box.nonceLength)
    const message = new TextEncoder().encode(plaintext)
    const ciphertext = nacl.box.after(message, nonce, sharedKey)
    const bundle = new Uint8Array(nonce.length + ciphertext.length)
    bundle.set(nonce)
    bundle.set(ciphertext, nonce.length)
    return Buffer.from(bundle).toString('base64')
  }

  return {
    publicKeyB64: Buffer.from(clientKeys.publicKey).toString('base64'),
    decrypt(payload: string): string | null {
      const bundle = new Uint8Array(Buffer.from(payload, 'base64'))
      if (bundle.length < nacl.box.nonceLength + nacl.box.overheadLength) {
        return null
      }
      const nonce = bundle.subarray(0, nacl.box.nonceLength)
      const ciphertext = bundle.subarray(nacl.box.nonceLength)
      const plaintext = nacl.box.open.after(ciphertext, nonce, sharedKey)
      return plaintext ? new TextDecoder().decode(plaintext) : null
    },
    sendRaw(ws: WebSocket, payload: unknown): void {
      ws.send(encrypt(JSON.stringify(payload)))
    }
  }
}

export async function authenticateMobileRepro(
  ws: WebSocket,
  token: string,
  session: ReturnType<typeof createMobileReproE2ee>
): Promise<void> {
  ws.send(JSON.stringify({ type: 'e2ee_hello', publicKeyB64: session.publicKeyB64 }))
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for e2ee_ready')), 5000)
    ws.once('message', (data) => {
      clearTimeout(timeout)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: handshake response is JSON object with optional type field
      const msg = JSON.parse(data.toString()) as { type?: string }
      if (msg.type !== 'e2ee_ready') {
        reject(new Error(`Unexpected handshake response: ${data.toString()}`))
        return
      }
      resolve()
    })
  })

  session.sendRaw(ws, { type: 'e2ee_auth', deviceToken: token })
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Timed out waiting for e2ee_authenticated')),
      5000
    )
    ws.once('message', (data) => {
      clearTimeout(timeout)
      const plaintext = session.decrypt(data.toString())
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: decrypted auth response is JSON object with optional type field
      const msg = plaintext ? (JSON.parse(plaintext) as { type?: string }) : null
      if (msg?.type !== 'e2ee_authenticated') {
        reject(new Error(`Unexpected auth response: ${data.toString()}`))
        return
      }
      resolve()
    })
  })
}

export function rejectPendingRequests(pending: Map<string, PendingRequest>): void {
  for (const request of pending.values()) {
    request.reject(new Error('WebSocket closed'))
  }
  pending.clear()
}

export function runMobileRepro(
  ws: WebSocket,
  run: () => Promise<void>,
  onError?: () => void
): void {
  ws.on('open', () => {
    run()
      .then(() => {
        ws.close()
        process.exit(0)
      })
      .catch((error) => {
        console.error(error.message)
        ws.close()
        process.exit(1)
      })
  })
  ws.on('error', (error) => {
    console.error(`WebSocket error: ${error.message}`)
    onError?.()
    process.exit(1)
  })
}
