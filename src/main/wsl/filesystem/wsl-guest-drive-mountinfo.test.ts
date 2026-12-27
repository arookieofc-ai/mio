import { describe, expect, it } from 'vitest'
import { parseWindowsDriveMountInfo } from './wsl-guest-drive-mountinfo'

function mount(id: number, parentId: number, mountPoint: string): string {
  return `${id} ${parentId} 0:${id} / ${mountPoint} rw,relatime - drvfs C:\\ rw,dirsync`
}

describe('parseWindowsDriveMountInfo', () => {
  it('keeps nonbreaking spaces inside mount names', () => {
    expect(parseWindowsDriveMountInfo(mount(100, 80, '/mnt/c/inner\u00a0folder'))).toEqual([
      { mountPoint: '/mnt/c/inner\u00a0folder', windowsRoot: 'C:\\' }
    ])
  })
})
