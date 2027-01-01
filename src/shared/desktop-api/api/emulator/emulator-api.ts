import type { OnDesktopEvent } from '../../desktop-contracts'

export type EmulatorApi = {
  onPaneFocus: OnDesktopEvent<{ worktreeId: string }>
  onAutoAttach: OnDesktopEvent<{
    worktreeId: string
    info: { deviceUdid: string; streamUrl: string; wsUrl: string; axUrl?: string }
  }>
  startFrameStream: (args: { streamUrl: string; streamKey?: string }) => Promise<{
    streamId: string
  }>
  stopFrameStream: (args: { streamId: string }) => Promise<void>
  onFrameStreamFrame: OnDesktopEvent<{ streamId: string; bytes: ArrayBuffer }>
  onFrameStreamError: OnDesktopEvent<{ streamId: string; message: string }>
  /** `streamUrl`: the pane's iOS stream, which names a paired server's simulator through a forward. */
  startVideoStream: (args: {
    deviceId: string
    streamId: string
    streamUrl?: string
  }) => Promise<{ streamId: string }>
  stopVideoStream: (args: { streamId: string }) => Promise<void>
  onVideoStreamMeta: OnDesktopEvent<{
    streamId: string
    deviceId: string
    meta: { codecId: string; width: number; height: number }
  }>
  sendScrcpyTouch: (touch: {
    deviceId: string
    type: 'begin' | 'move' | 'end'
    x: number
    y: number
  }) => void
  /** Resolves false when the device has no live scrcpy control socket. */
  sendScrcpyKeyboard: (
    input:
      | { deviceId: string; text: string; paste?: boolean; hid?: { usage: number; shift: boolean } }
      | { deviceId: string; key: string; shift: boolean; hid?: { usage: number; shift: boolean } }
  ) => Promise<boolean>
  onVideoStreamFrame: OnDesktopEvent<{
    streamId: string
    deviceId: string
    config: boolean
    keyFrame: boolean
    bytes: ArrayBuffer
  }>
}
