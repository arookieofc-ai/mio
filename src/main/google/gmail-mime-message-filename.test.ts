import { expect, it } from 'vitest'
import { buildMimeMessage } from './gmail-mime-message'

it('encodes MIME-reserved punctuation in Unicode attachment filenames', () => {
  const message = buildMimeMessage({
    to: ['reader@example.com'],
    cc: [],
    bcc: [],
    subject: 'Attachments',
    body: 'Files attached.',
    attachments: [
      { name: 'résumé (1).pdf', data: Buffer.from('first') },
      { name: "été's*.txt", data: Buffer.from('second') },
      { name: 'report (1).pdf', data: Buffer.from('third') }
    ]
  })

  expect(message.match(/^Content-Disposition:.*$/gm)).toEqual([
    "Content-Disposition: attachment; filename*=UTF-8''r%C3%A9sum%C3%A9%20%281%29.pdf",
    "Content-Disposition: attachment; filename*=UTF-8''%C3%A9t%C3%A9%27s%2A.txt",
    'Content-Disposition: attachment; filename="report (1).pdf"'
  ])
})

it.each([`${'报告'.repeat(60)}.pdf`, `${'quarterly "report" '.repeat(60)}.pdf`])(
  'continues a filename past the 998-byte line limit on short folded lines',
  (name) => {
    const message = buildMimeMessage({
      to: ['reader@example.com'],
      cc: [],
      bcc: [],
      subject: 'Attachment',
      body: 'File attached.',
      attachments: [{ name, data: Buffer.from('report') }]
    })

    const header = /^Content-Disposition:.*(?:\r\n .*)*/m.exec(message)?.[0] ?? ''
    expect(message).toContain(`${header}\r\nContent-Transfer-Encoding: base64\r\n\r\ncmVwb3J0\r\n`)
    expect(header.split('\r\n').every((line) => Buffer.byteLength(line) <= 78)).toBe(true)
    const parts = [...header.matchAll(/filename\*(\d+)\*=([^;\r\n]*)/g)]
    expect(parts.map((part) => Number(part[1]))).toEqual(parts.map((_part, index) => index))
    expect(parts[0]?.[2].startsWith('UTF-8\x27\x27')).toBe(true)
    const decoded = parts
      .map((part, index) => decodeURIComponent(index === 0 ? part[2].slice(7) : part[2]))
      .join('')
    expect(decoded).toBe(name)
  }
)

it('does not split a four-byte UTF-8 character across filename continuations', () => {
  const name = `${'😀'.repeat(127)}.pdf`
  const message = buildMimeMessage({
    to: ['reader@example.com'],
    cc: [],
    bcc: [],
    subject: 'Attachment',
    body: 'File attached.',
    attachments: [{ name, data: Buffer.from('report') }]
  })

  const header = /^Content-Disposition:.*(?:\r\n .*)*/m.exec(message)?.[0] ?? ''
  const parts = [...header.matchAll(/filename\*(\d+)\*=([^;\r\n]*)/g)]
  const decoded = parts
    .map((part, index) => decodeURIComponent(index === 0 ? part[2].slice(7) : part[2]))
    .join('')
  expect(decoded).toBe(name)
})
