import { describe, expect, it } from 'vitest'
import { classifyRemoteChatImageUrl, classifyRemoteImageRefBlock } from './remote-chat-image-url'

const DATA_GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

describe('classifyRemoteChatImageUrl', () => {
  it('normalizes https, http, protocol-relative, and IDN hosts while excluding local and inline schemes', () => {
    expect(classifyRemoteChatImageUrl('https://bücher.example/p.png?token=secret')).toEqual({
      kind: 'https',
      url: 'https://xn--bcher-kva.example/p.png?token=secret',
      displayHost: 'xn--bcher-kva.example'
    })
    expect(classifyRemoteChatImageUrl('http://127.0.0.1:9999/p.png?k=1')).toEqual({
      kind: 'http',
      url: 'http://127.0.0.1:9999/p.png?k=1',
      displayHost: '127.0.0.1:9999'
    })
    expect(classifyRemoteChatImageUrl('//attacker.example/x.png?d=1')).toEqual({
      kind: 'https',
      url: 'https://attacker.example/x.png?d=1',
      displayHost: 'attacker.example'
    })
    expect(classifyRemoteChatImageUrl(DATA_GIF)).toBeNull()
    expect(classifyRemoteChatImageUrl('blob:https://example.invalid/1')).toBeNull()
    expect(classifyRemoteChatImageUrl('mio-media://local/1')).toBeNull()
    expect(
      classifyRemoteChatImageUrl('mio-jira-image://attachment/00000000-0000-0000-0000-000000000000')
    ).toBeNull()
    expect(classifyRemoteChatImageUrl('/tmp/shot.png')).toBeNull()
    expect(classifyRemoteImageRefBlock({ path: 'HTTPS://attacker.example/x.png?d=1' })).toEqual({
      kind: 'https',
      url: 'https://attacker.example/x.png?d=1',
      displayHost: 'attacker.example'
    })
    expect(classifyRemoteImageRefBlock({ path: '//server/share/local.png' })).toBeNull()
    expect(
      classifyRemoteImageRefBlock({ url: '   ', path: 'http://127.0.0.1:8080/a.png' })
    ).toEqual({
      kind: 'http',
      url: 'http://127.0.0.1:8080/a.png',
      displayHost: '127.0.0.1:8080'
    })
  })
})
