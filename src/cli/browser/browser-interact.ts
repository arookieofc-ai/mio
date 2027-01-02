import type {
  BrowserCheckResult,
  BrowserClearResult,
  BrowserClickResult,
  BrowserDragResult,
  BrowserFillResult,
  BrowserFocusResult,
  BrowserHoverResult,
  BrowserKeypressResult,
  BrowserSelectAllResult,
  BrowserSelectResult,
  BrowserTypeResult,
  BrowserUploadResult
} from '../../shared/browser/runtime/runtime-browser-contracts'
import type { CommandHandler } from '../dispatch/dispatch'
import { getFlagOrStdinPayload } from '../arguments/flag-or-stdin-payload'
import { resolveRepoPathArgument } from '../projects/repo-path-arguments'
import {
  getOptionalMouseButtonFlag,
  getOptionalNumberFlag,
  getOptionalStringFlag,
  getRequiredFiniteNumber,
  getRequiredStringFlag,
  getRequiredStringFlagAllowingEmpty
} from '../arguments/flags'
import { pageAction, pageRequest, stringAction } from './browser-page-action'

function checkHandler(checked: boolean): CommandHandler {
  return pageRequest<BrowserCheckResult>('browser.check', ({ flags }) => {
    const element = getRequiredStringFlag(flags, 'element')
    return {
      params: { element, checked },
      format: (v) => (v.checked ? `Checked ${element}` : `Unchecked ${element}`)
    }
  })
}

function mouseButton(method: 'browser.mouseDown' | 'browser.mouseUp'): CommandHandler {
  return pageRequest(method, ({ flags }) => {
    const button = getOptionalMouseButtonFlag(flags, 'button')
    const action = method === 'browser.mouseDown' ? 'pressed' : 'released'
    return {
      params: { button },
      format: () => `Mouse button ${button ?? 'left'} ${action}`
    }
  })
}

export const BROWSER_INTERACT_HANDLERS: Record<string, CommandHandler> = {
  click: stringAction<BrowserClickResult>(
    'browser.click',
    'element',
    (v) => `Clicked ${v.clicked}`
  ),
  dblclick: stringAction(
    'browser.dblclick',
    'element',
    (_, element) => `Double-clicked ${element}`
  ),
  fill: pageRequest<BrowserFillResult>('browser.fill', async ({ flags }) => {
    const element = getRequiredStringFlag(flags, 'element')
    const value = await getFlagOrStdinPayload(flags, 'value', { trimTrailingNewline: true })
    return {
      params: { element, value },
      format: (v) => `Filled ${v.filled}`
    }
  }),
  type: stringAction<BrowserTypeResult>('browser.type', 'input', () => 'Typed input'),
  select: pageAction<BrowserSelectResult>(
    'browser.select',
    (v) => `Selected ${v.selected}`,
    (flags) => ({
      element: getRequiredStringFlag(flags, 'element'),
      value: getRequiredStringFlagAllowingEmpty(flags, 'value')
    })
  ),
  check: checkHandler(true),
  uncheck: checkHandler(false),
  focus: stringAction<BrowserFocusResult>(
    'browser.focus',
    'element',
    (v) => `Focused ${v.focused}`
  ),
  clear: stringAction<BrowserClearResult>(
    'browser.clear',
    'element',
    (v) => `Cleared ${v.cleared}`
  ),
  'select-all': stringAction<BrowserSelectAllResult>(
    'browser.selectAll',
    'element',
    (v) => `Selected all in ${v.selected}`
  ),
  keypress: stringAction<BrowserKeypressResult>(
    'browser.keypress',
    'key',
    (v) => `Pressed ${v.pressed}`
  ),
  hover: stringAction<BrowserHoverResult>(
    'browser.hover',
    'element',
    (v) => `Hovered ${v.hovered}`
  ),
  drag: pageAction<BrowserDragResult>(
    'browser.drag',
    (v) => `Dragged ${v.dragged.from} → ${v.dragged.to}`,
    (flags) => ({
      from: getRequiredStringFlag(flags, 'from'),
      to: getRequiredStringFlag(flags, 'to')
    })
  ),
  upload: pageRequest<BrowserUploadResult>('browser.upload', ({ flags, client, cwd }) => {
    const element = getRequiredStringFlag(flags, 'element')
    const filesStr = getRequiredStringFlag(flags, 'files')
    const files = filesStr
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)
      // A paired runtime's pages read workspace-relative or server paths, so those pass as typed.
      .map((f) => (client.isRemote ? f : resolveRepoPathArgument(f, cwd, false)))
    return {
      params: { element, files },
      format: (v) =>
        `Uploaded ${v.uploaded} file(s)${v.frameUrl ? ` to a file input in ${v.frameUrl}` : ''}`
    }
  }),
  scrollintoview: stringAction(
    'browser.scrollIntoView',
    'element',
    (_, element) => `Scrolled ${element} into view`
  ),
  get: pageAction(
    'browser.get',
    (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2)),
    (flags) => ({
      what: getRequiredStringFlag(flags, 'what'),
      selector: getOptionalStringFlag(flags, 'element')
    })
  ),
  is: pageAction(
    'browser.is',
    (v) => String(v),
    (flags) => ({
      what: getRequiredStringFlag(flags, 'what'),
      selector: getRequiredStringFlag(flags, 'element')
    })
  ),
  inserttext: stringAction('browser.keyboardInsertText', 'text', () => 'Text inserted'),
  'mouse move': pageRequest('browser.mouseMove', ({ flags }) => {
    const x = getRequiredFiniteNumber(flags, 'x')
    const y = getRequiredFiniteNumber(flags, 'y')
    return {
      params: { x, y },
      format: () => `Mouse moved to ${x},${y}`
    }
  }),
  'mouse down': mouseButton('browser.mouseDown'),
  'mouse up': mouseButton('browser.mouseUp'),
  'mouse wheel': pageRequest('browser.mouseWheel', ({ flags }) => {
    const dy = getRequiredFiniteNumber(flags, 'dy')
    const dx = getOptionalNumberFlag(flags, 'dx')
    return {
      params: { dy, dx },
      format: () => `Mouse wheel scrolled dy=${dy}${dx != null ? ` dx=${dx}` : ''}`
    }
  }),
  find: pageAction(
    'browser.find',
    // Effects print under the result, so the JSON body leaves them out.
    (v) => JSON.stringify(v, (key, value: unknown) => (key === 'effects' ? undefined : value), 2),
    (flags) => ({
      locator: getRequiredStringFlag(flags, 'locator'),
      value: getRequiredStringFlag(flags, 'value'),
      action: getRequiredStringFlag(flags, 'action'),
      text: getOptionalStringFlag(flags, 'text')
    })
  ),
  download: pageRequest('browser.download', ({ flags, client, cwd }) => {
    const selector = getRequiredStringFlag(flags, 'selector')
    const path = resolveRepoPathArgument(
      getRequiredStringFlag(flags, 'path'),
      cwd,
      client.isRemote,
      'Remote browser download'
    )
    return {
      params: { selector, path },
      format: () => `Downloaded to ${path}`
    }
  }),
  highlight: stringAction(
    'browser.highlight',
    'selector',
    (_, selector) => `Highlighted ${selector}`
  )
}
