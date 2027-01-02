// @vitest-environment happy-dom
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { quietRichMarkdownEditorHost } from '../document/rich-markdown-editor-host.test-support'
import { createRichMarkdownEditorScope } from '../document/document-scope'
import { listMarkdown } from './html-list-markdown'
import { markdownToHtml } from './markdown-to-html'
import { RICH_MARKDOWN_EDITOR_MARKUP } from '../document/document-markup'
import { currentMarkdown } from '../editing/editor-content'
import { startEditorSurface } from '../editing/editor-surface'

// Render then serialize real DOM and compare original source: two implementations can agree while both lose numbering.
// Real closest/children/cloneNode/checked semantics prevent fixtures inventing structures renderer never produces.
function surface(markdown: string, options: { editable?: boolean } = {}) {
  document.body.innerHTML = RICH_MARKDOWN_EDITOR_MARKUP
  const scope = createRichMarkdownEditorScope(quietRichMarkdownEditorHost())
  scope.editable = options.editable ?? true
  startEditorSurface(scope)
  const editor = document.getElementById('editor')!
  editor.innerHTML = markdownToHtml(scope, markdown)
  return { scope, editor, html: editor.innerHTML }
}

// Plant nested list through paragraph.innerHTML, not editor HTML: normal parser closes p before ul and would silently flatten fixture. Assert actual nesting.
function nestedListSurface(paragraphMarkup: string) {
  document.body.innerHTML = RICH_MARKDOWN_EDITOR_MARKUP
  const scope = createRichMarkdownEditorScope(quietRichMarkdownEditorHost())
  scope.editable = true
  startEditorSurface(scope)
  const editor = document.getElementById('editor')!
  const paragraph = document.createElement('p')
  paragraph.innerHTML = paragraphMarkup
  editor.append(paragraph)
  return { scope, editor }
}

/** The item markup WebKit wraps the paragraph's text in: a styled span and a trailing break. */
const webkitItem = (text: string) =>
  `<li><span style="font-family: var(--font-sans);">${text}</span><br></li>`

describe('the editor document, from markdown and back', () => {
  it('renders and serializes nested bullet, ordered and task lists with indentation intact', () => {
    const markdown = [
      '- Parent',
      '  1. Ordered child',
      '    - [x] Done task',
      '    - [ ] Open task',
      '- Sibling'
    ].join('\n')

    const { scope, html } = surface(markdown)

    expect(html).toContain(
      '<ul><li><p>Parent</p><ol start="1"><li value="1" data-list-number="1"><p>Ordered child</p>'
    )
    expect(html).toContain('<ul data-type="taskList">')
    expect(html).toContain('<li><p>Sibling</p></li></ul>')
    expect(currentMarkdown(scope)).toBe(markdown)
  })

  it('serializes a numbered list the engine nested inside a paragraph', () => {
    // The same capture with the Numbered list command: `<p><ol><li>...</li></ol></p>` on both.
    const { scope, editor } = nestedListSurface(
      `<ol>${webkitItem('first')}${webkitItem('second')}</ol>`
    )

    expect(editor.querySelector('ol')?.parentElement?.tagName).toBe('P')
    expect(currentMarkdown(scope)).toBe(['1. first', '2. second'].join('\n'))
  })

  it('reads a paragraph that holds a list and text around it as separate blocks', () => {
    // Captured two-return list exit leaves trailing div beside ul inside p; serialize surrounding inline text as paragraphs wherever it sits.
    const { scope, editor } = nestedListSurface(
      'before the list<ul><li>solo</li></ul><div>after the list</div>'
    )

    expect(editor.querySelector('ul')?.parentElement?.tagName).toBe('P')
    expect(currentMarkdown(scope)).toBe(
      ['before the list', '', '- solo', '', 'after the list'].join('\n')
    )
  })

  it.each([
    ['a bullet', '- Use the wrapper, never\n  raw tsc here.\n- Next', 2],
    ['a nested item', '- Parent\n  - Child that\n    wraps\n  - Child two\n- Last', 4],
    ['a task aligned to its text', '- [ ] Ship **the\n      release** now\n- [ ] Tag', 2],
    ['a numbered item', '9. Nine\n10. Ten that\n    wraps', 2],
    ['an unindented line', '- first  \nlazy\n  <img>', 1],
    ['text around a fence', '- Run\n  this:\n  ```sh\n  x\n  ```\n  then\n  that\n- Next', 2]
  ])('keeps %s wrapped where the source wrapped it', (_, markdown, items) => {
    const { scope, editor } = surface(markdown)

    expect(editor.children).toHaveLength(1)
    expect(editor.querySelectorAll('li')).toHaveLength(items)
    expect(currentMarkdown(scope)).toBe(markdown)
    // The control: a break typed into the same item still saves as one.
    editor.querySelector('li p')!.prepend('typed', document.createElement('br'))
    expect(currentMarkdown(scope)).toContain(' typed<br />')
  })

  it('keeps an item whole when a wrapped line is emptied or split by Enter', () => {
    const { scope, editor } = surface('- one\n  two\n  three')
    const paragraph = editor.querySelector('li p')!

    paragraph.childNodes[2]!.remove()
    expect(currentMarkdown(scope)).toBe('- one\n  three')
    paragraph.lastChild!.remove()
    paragraph.insertAdjacentHTML('afterend', '<p>three</p>')
    expect(currentMarkdown(scope)).toBe('- one<br />three')
  })

  it.each([
    ['- one\n  <br>\n- two', '- one\n  <br />\n- two'],
    ['1. one\n   <br/>\n2. two', '1. one\n   <br />\n2. two'],
    ['- one\n  two<br>\n- three', '- one\n  two<br />\n- three']
  ])('keeps the source <br> that ends a wrapped item in %j', (markdown, saved) => {
    const { scope, editor } = surface(markdown)

    expect(editor.querySelectorAll('li')).toHaveLength(2)
    expect(currentMarkdown(scope)).toBe(saved)
  })

  it('marks a source <br> inside a list item mark so it survives the save', () => {
    const listBreak = surface('- _first<br />second_')
    expect(listBreak.editor.querySelector('em')?.innerHTML).toBe(
      'first<br data-source-break="">second'
    )
    expect(currentMarkdown(listBreak.scope)).toBe('- *first<br />second*')

    expect(surface('- *a<br />`b`*').editor.querySelector('em')?.innerHTML).toBe(
      'a<br data-source-break=""><code>b</code>'
    )
  })

  it.each(['</details>', '<div class="note">', '<!-- end -->', '<?php', '<![CDATA[x]]>', '<pre>'])(
    'ends a wrapped item at the HTML block %s, so a new item lands before it',
    (html) => {
      const { scope, editor } = surface(`- a\n- b\n${html}`)
      const list = editor.querySelector('ul')!

      expect(list.children).toHaveLength(2)
      list.insertAdjacentHTML('beforeend', '<li><p>c</p></li>')
      expect(currentMarkdown(scope)).toBe(`- a\n- b\n- c\n\n${html}`)
    }
  )

  it('ends a wrapped item at a table, and keeps a wrapped list item in a quote', () => {
    const table = surface('- one\n  two\n| a |\n| --- |\n| 1 |')
    expect(table.editor.querySelector('td')?.textContent).toBe('1')
    expect(currentMarkdown(table.scope)).toBe('- one\n  two\n\n| a |\n| --- |\n| 1 |')

    const quoted = surface('> - one\n>   two')
    expect(quoted.html).toBe(
      '<blockquote><ul><li><p>one<br data-wrap-indent="0">two</p></li></ul></blockquote>'
    )
    expect(currentMarkdown(quoted.scope)).toBe('> - one\n>   two')
  })

  it('renders markdown entities as characters without double-escaping them', () => {
    const { html } = surface('R&D &amp; Sales and &lt;tag&gt;')

    expect(html).toContain('R&amp;D &amp; Sales and &lt;tag&gt;')
    expect(html).not.toContain('&amp;amp;')
  })

  it('leaves underscores inside a word alone instead of reading them as emphasis', () => {
    const markdown =
      'Set MAX_RETRY_COUNT in my_env_file.txt (파일_이름_규칙, नमस्ते_दुनिया_, x__y__z, __a__b, _foo_bar_)'
    const { scope, html } = surface(markdown)

    expect(currentMarkdown(scope)).toBe(markdown)
    expect(html).toBe(`<p>${markdown}</p>`)
    // A rejected underscore run stays text as a whole; its inner `_` must not open emphasis (`word_*(x)*_` on save).
    for (const [source, rendered] of [
      ['word__(x)__', 'word__(x)__'],
      ['__(x)__word', '__(x)__word'],
      ['word_(x)_', 'word_(x)_'],
      ['word__*x*__', 'word__<em>x</em>__']
    ]) {
      const edge = surface(source)
      expect(edge.html, source).toBe(`<p>${rendered}</p>`)
      expect(currentMarkdown(edge.scope), source).toBe(source)
    }
    // The control: underscores around a word still mark it.
    expect(surface('_one_ and __two__ and __init__.py').html).toBe(
      '<p><em>one</em> and <strong>two</strong> and <strong>init</strong>.py</p>'
    )
    // An underscore beside another one, not a word character, still marks (as CommonMark reads `__x_`).
    expect(surface('__x_ and _y__').html).toBe('<p>_<em>x</em> and <em>y</em>_</p>')
  })

  it('reads a fence whose info string has spaces as one code block and saves it unchanged', () => {
    const markdown = [
      'Before',
      '',
      '```js title="app.js"',
      'const __name__ = 1',
      '```',
      '',
      'After'
    ]
    const { scope, html } = surface(markdown.join('\n'))

    expect(html).toBe(
      '<p>Before</p>\n<pre data-language="js title=&quot;app.js&quot;"><code>const __name__ = 1</code></pre>\n<p>After</p>'
    )
    expect(currentMarkdown(scope)).toBe(markdown.join('\n'))
  })

  it('reads a rule with spaces between its marks as a rule, ending a list above it', () => {
    const { scope, html } = surface(['- one', '* * *', '_ _ _', '- - item'].join('\n'))

    expect(html).toBe('<ul><li><p>one</p></li></ul>\n<hr>\n<hr>\n<ul><li><p>- item</p></li></ul>')
    expect(currentMarkdown(scope)).toBe(['- one', '---', '---', '- - item'].join('\n\n'))
  })

  // Nested `- - -` stays the item it was before, so a desktop note holding one saves unchanged.
  it('keeps a bullet typed as dashes a bullet rather than saving it as a rule', () => {
    const typed = surface('')
    typed.editor.innerHTML =
      '<ul><li><p>Plan</p><ul><li><p>- -</p></li><li><p>b</p></li></ul></li>' +
      '<li><p>--</p></li><li><p>- -</p></li><li><p>\\--</p></li></ul>'
    const saved = currentMarkdown(typed.scope)

    expect(saved).toBe(['- Plan', '  - - -', '  - b', '- \\--', '- \\- -', '- \\\\--'].join('\n'))
    const reopened = surface(saved)
    expect(reopened.html).toBe(typed.editor.innerHTML)
    expect(currentMarkdown(reopened.scope)).toBe(saved)
  })

  it('reads a heading or quote indented by up to three spaces as that block', () => {
    const { scope, html } = surface(['  ## Title', '', '   > Quoted'].join('\n'))

    expect(html).toBe('<h2>Title</h2>\n<blockquote><p>Quoted</p></blockquote>')
    expect(currentMarkdown(scope)).toBe(['## Title', '', '> Quoted'].join('\n'))
  })

  it('keeps an indented fence a code block, so its lines never read as a heading', () => {
    const { scope, html } = surface(
      [' ```sh', ' # install', ' npm i', ' ```', '', 'After text', '', '## Next'].join('\n')
    )

    expect(html).toBe(
      '<pre data-language="sh"><code># install\nnpm i</code></pre>\n<p>After text</p>\n<h2>Next</h2>'
    )
    const saved = currentMarkdown(scope)
    expect(saved).toBe(['```sh\n# install\nnpm i\n```', 'After text', '## Next'].join('\n\n'))
    expect(currentMarkdown(surface(saved).scope)).toBe(saved)
  })

  it('reads a ~~~ fence as code, so its lines save unchanged rather than as headings and lists', () => {
    const code = ['# not a heading', 'steps:', '  - run: make', '', '  - run: *x*', '```']
    const { scope, editor } = surface(['Notes', '~~~~yaml', ...code, '~~~~'].join('\n'))

    expect(editor.querySelector('pre')?.textContent).toBe(code.join('\n'))
    // Saved as a backtick fence, as every fence is, longer than the ``` line inside.
    expect(currentMarkdown(scope)).toBe(['Notes', '', '````yaml', ...code, '````'].join('\n'))
  })

  it.each([
    '<p>~~~ a</p>\n<p>after</p>',
    '<p><s>~x</s> y</p>\n<p>after</p>',
    '<ul><li><p>~~~ a</p></li></ul>\n<p>after</p>'
  ])('saves %s so its leading tildes read back as text, not a fence', (html) => {
    const typed = surface('')
    typed.editor.innerHTML = html

    expect(surface(currentMarkdown(typed.scope)).html).toBe(html)
  })

  it('joins a task line starting with ~~~ to its wrapped line, as no fence opens after a checkbox', () => {
    const { scope, editor } = surface('- [ ] ~~~ hi\n  more')

    expect(editor.querySelector('pre')).toBeNull()
    expect(editor.querySelector('li')?.textContent).toContain('more')
    expect(currentMarkdown(scope)).toBe('- [ ] ~~&#126; hi\n  more')
  })

  it('preserves explicit ordered-list numbering through the round trip', () => {
    const markdown = ['3. Third step', '4. Fourth step'].join('\n')
    const { scope, html } = surface(markdown)

    expect(html).toContain('<ol start="3">')
    expect(html).toContain('data-list-number="3"')
    expect(currentMarkdown(scope)).toBe(markdown)
  })

  it('serializes ordered lists from the parent start when item metadata is missing', () => {
    // Pasted list may set ol start only; without item attribute, position determines number.
    document.body.innerHTML = RICH_MARKDOWN_EDITOR_MARKUP
    const editor = document.getElementById('editor')!
    editor.innerHTML = '<ol start="8"><li><p>Pasted step</p></li><li><p>Inserted step</p></li></ol>'

    expect(listMarkdown(editor.firstElementChild!, 0)).toBe(
      ['8. Pasted step', '9. Inserted step'].join('\n')
    )
  })

  it('makes progress on a marker with nothing after it, rather than reading it forever', () => {
    // Bare block markers pass isBlockStart but item/heading readers require text; ensure index advances as plain text instead of looping forever.
    const render = (markdown: string) =>
      runInNewContext(
        'markdownToHtml(scope, markdown)',
        {
          markdownToHtml,
          scope: createRichMarkdownEditorScope(quietRichMarkdownEditorHost()),
          markdown
        },
        { timeout: 250 }
      )
    expect(render('# ')).toBe('<p># </p>')
    expect(render('- ')).toBe('<p>- </p>')
    expect(render('1. ')).toBe('<p>1. </p>')
    // The control, so the guard is not swallowing the readers it falls back from.
    expect(render('# ok')).toBe('<h1>ok</h1>')
    expect(render('- ok')).toBe('<ul><li><p>ok</p></li></ul>')
  })

  it('round-trips a table cell that holds a pipe, and the backslash that hid it', () => {
    // Escape cell backslashes before pipes so literal pipe remains distinct from row separator.
    const markdown = ['| a \\| b | c\\\\d |', '| --- | --- |', '| 1 \\| 2 | 3 |'].join('\n')
    const { scope, html } = surface(markdown)

    expect(html).toContain('<th>a | b</th><th>c\\\\d</th>')
    expect(html).toContain('<td>1 | 2</td><td>3</td>')
    expect(currentMarkdown(scope)).toBe(markdown)
  })

  it('saves the backslashes of a table cell as they were written', () => {
    const markdown = [
      '| Option | Default |',
      '| --- | --- |',
      '| `--exe-path` | `%LOCALAPPDATA%\\Programs\\Mio` |',
      '| digits | `\\d+` or \\d |',
      '| escaped | snake\\_case and C:\\\\dir |'
    ].join('\n')
    const { scope, editor } = surface(markdown)

    expect(Array.from(editor.querySelectorAll('td code'), (code) => code.textContent)).toEqual([
      '--exe-path',
      '%LOCALAPPDATA%\\Programs\\Mio',
      '\\d+'
    ])
    expect(currentMarkdown(scope)).toBe(markdown)
  })

  it('still tells a typed backslash before a pipe from the pipe it would hide', () => {
    const { scope, editor } = surface(['| a |', '| --- |', '| b |'].join('\n'))
    editor.querySelector('td')!.textContent = 'x\\|y and z\\'
    const saved = currentMarkdown(scope)

    expect(saved).toBe(['| a |', '| --- |', '| x\\\\\\|y and z\\ |'].join('\n'))
    expect(surface(saved).editor.querySelector('td')?.textContent).toBe('x\\|y and z\\')
  })

  it('keeps the column alignment of a table when a cell is edited', () => {
    const table = (price: string) =>
      `| Item | Size | Price | Note |\n| :--- | :---: | ---: | --- |\n| Tea | L | ${price} | hot |`
    const { scope, editor } = surface(table('4'))
    editor.querySelectorAll('td')[2]!.textContent = '5'
    expect(currentMarkdown(scope)).toBe(table('5'))
  })

  it('writes a bare URL back as it was read, not as a link to itself', () => {
    const markdown = [
      'See https://example.com/docs for more.',
      '[docs]: https://example.com/docs',
      '[setup](https://example.com/setup) and [https://example.com](https://example.com)'
    ].join('\n\n')
    const { scope, editor, html } = surface(markdown)

    expect(html).toContain('>https://example.com/docs</a> for more.')
    expect(currentMarkdown(scope)).toBe(markdown)

    // Fixing a typo inside the URL edits the link's text, not its href; the typed text is what saves.
    editor.querySelector('a')!.textContent = 'https://example.com/guide'
    expect(currentMarkdown(scope).split('\n\n')[0]).toBe('See https://example.com/guide for more.')

    // Relabeling it keeps the URL as a link.
    editor.querySelector('a')!.textContent = 'the docs'
    expect(currentMarkdown(scope).split('\n\n')[0]).toBe(
      'See [the docs](https://example.com/docs) for more.'
    )

    // Marking part of the URL keeps the link, so the marks never become part of its address.
    editor.querySelector('a')!.innerHTML = 'https://example.com/<b>docs</b>'
    expect(currentMarkdown(scope).split('\n\n')[0]).toBe(
      'See [https://example.com/**docs**](https://example.com/docs) for more.'
    )
  })

  it('keeps a javascript: link or image as the text it was written as', () => {
    const markdown =
      'Drag [Reader mode](javascript:void(0)) or ![pixel](javascript:alert(1)) beside [docs](https://example.com)'
    const { scope, html } = surface(markdown)

    expect(html).toBe(
      '<p>Drag [Reader mode](javascript:void(0)) or ![pixel](javascript:alert(1)) beside <a href="https://example.com">docs</a></p>'
    )
    expect(currentMarkdown(scope)).toBe(markdown)
  })

  it("writes a quote's blank lines as a bare marker and reads them back nested", () => {
    const quote = ['> First paragraph', '>', '> Second paragraph'].join('\n')
    const quoted = surface(quote)
    expect(quoted.html).toBe(
      '<blockquote><p>First paragraph</p>\n<p>Second paragraph</p></blockquote>'
    )
    expect(currentMarkdown(quoted.scope)).toBe(quote)

    const quotedCode = ['> ```js', '> const a = 1', '>', '> const b = 2', '> ```'].join('\n')
    expect(currentMarkdown(surface(quotedCode).scope)).toBe(quotedCode)

    const nested = ['> > First paragraph', '> >', '> > Second paragraph'].join('\n')
    const nestedHtml =
      '<blockquote><blockquote><p>First paragraph</p>\n<p>Second paragraph</p></blockquote></blockquote>'
    const read = surface(nested)
    expect(read.html).toBe(nestedHtml)
    expect(currentMarkdown(read.scope)).toBe(nested)

    // Notes saved before carry a trailing space on the blank line; they still read nested and save clean.
    const saved = surface(['> > First paragraph', '> > ', '> > Second paragraph'].join('\n'))
    expect(saved.html).toBe(nestedHtml)
    expect(currentMarkdown(saved.scope)).toBe(nested)
  })
})
