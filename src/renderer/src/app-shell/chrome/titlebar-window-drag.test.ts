// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleTitlebarDoubleClick, tauriDragRegionProps } from './titlebar-window-drag'

describe('titlebar-window-drag', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-regular-terminal-input-focused')
    document.body.innerHTML = ''
    Reflect.deleteProperty(window, 'api')
  })

  it('sets data-tauri-drag-region only when window dragging is enabled', () => {
    expect(tauriDragRegionProps(true)).toEqual({ 'data-tauri-drag-region': '' })
    expect(tauriDragRegionProps(false)).toEqual({})
  })

  it('maximizes when double-clicking empty titlebar chrome and ignores interactive targets', () => {
    const maximize = vi.fn()
    Reflect.set(window, 'api', { ui: { maximize } })

    const titlebar = document.createElement('div')
    const spacer = document.createElement('div')
    const button = document.createElement('button')
    const icon = document.createElement('span')
    button.appendChild(icon)
    titlebar.append(spacer, button)
    document.body.appendChild(titlebar)

    handleTitlebarDoubleClick({ target: spacer, defaultPrevented: false }, true)
    expect(maximize).toHaveBeenCalledTimes(1)

    handleTitlebarDoubleClick({ target: icon, defaultPrevented: false }, true)
    expect(maximize).toHaveBeenCalledTimes(1)

    handleTitlebarDoubleClick({ target: spacer, defaultPrevented: true }, true)
    expect(maximize).toHaveBeenCalledTimes(1)

    handleTitlebarDoubleClick({ target: spacer, defaultPrevented: false }, false)
    expect(maximize).toHaveBeenCalledTimes(1)

    document.documentElement.setAttribute('data-regular-terminal-input-focused', '')
    handleTitlebarDoubleClick({ target: spacer, defaultPrevented: false }, true)
    expect(maximize).toHaveBeenCalledTimes(1)
  })
})
