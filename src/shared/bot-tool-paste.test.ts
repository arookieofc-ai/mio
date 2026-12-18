import { describe, expect, it } from 'vitest'
import { parseBotToolPaste, parseMcpServersPaste } from './bot-tool-paste'
import { botToolNameFrom } from './bot-tools'

const paste = (text: string) => parseMcpServersPaste(text, 'darwin')

describe('parseMcpServersPaste', () => {
  it('reads an mcpServers block with comments and trailing commas, skipping SSE', () => {
    expect(
      paste(`{
        // from the docs
        "mcpServers": {
          "github": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"], "env": { "GITHUB_TOKEN": "t" } },
          "linear": { "type": "http", "url": "https://mcp.linear.app/mcp", "headers": { "X-Team": "a" } },
          "old": { "type": "sse", "url": "https://example.com/sse" },
        },
      }`)
    ).toEqual([
      {
        name: 'github',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_TOKEN: 't' }
      },
      { name: 'linear', url: 'https://mcp.linear.app/mcp', headers: { 'X-Team': 'a' } }
    ])
  })

  it('reads a copied entry fragment and a bare entry', () => {
    expect(paste('"my.server": { "httpUrl": "https://mcp.example.com/mcp" }')).toEqual([
      { name: 'my-server', url: 'https://mcp.example.com/mcp' }
    ])
    expect(paste('{ "command": "uvx", "args": ["mcp-server-fetch"] }')).toEqual([
      { name: 'fetch', command: 'uvx', args: ['mcp-server-fetch'] }
    ])
  })

  it('reads claude mcp add lines as Claude saves them', () => {
    expect(
      paste(
        [
          '$ claude mcp add --transport http sentry https://mcp.sentry.dev/mcp -H "Authorization: Bearer abc"',
          'claude mcp add -s user -e API_KEY=1 B=2 airtable -- npx -y airtable-mcp-server',
          'claude mcp add-json weather \'{"type":"stdio","command":"/bin/weather","args":["--x"]}\'',
          'claude mcp add fs \\',
          '  npx @modelcontextprotocol/server-filesystem /tmp'
        ].join('\n')
      )
    ).toEqual([
      {
        name: 'sentry',
        url: 'https://mcp.sentry.dev/mcp',
        headers: { Authorization: 'Bearer abc' }
      },
      {
        name: 'airtable',
        command: 'npx',
        args: ['-y', 'airtable-mcp-server'],
        env: { API_KEY: '1', B: '2' }
      },
      { name: 'weather', command: '/bin/weather', args: ['--x'] },
      { name: 'fs', command: 'npx', args: ['@modelcontextprotocol/server-filesystem', '/tmp'] }
    ])
  })

  it('joins a trailing backslash only where a POSIX shell would continue the line', () => {
    const next = 'claude mcp add b node'
    expect(paste(`claude mcp add a node x\\\\\n${next}`)).toEqual([
      { name: 'a', command: 'node', args: ['x\\'] },
      { name: 'b', command: 'node', args: [] }
    ])
    expect(paste(`# note \\\n${next}`)).toEqual([{ name: 'b', command: 'node', args: [] }])
    expect(paste(`claude mcp add a node "x \\\ny"\n${next}`)).toEqual([
      { name: 'a', command: 'node', args: ['x y'] },
      { name: 'b', command: 'node', args: [] }
    ])
    expect(() => paste(`claude mcp add a node 'x\\\ny'\n${next}`)).toThrow('balanced quotes')
  })

  it('on Windows joins docs-style continuations, keeping a trailing path separator', () => {
    expect(parseMcpServersPaste(`claude mcp add fs \\\r\n  node C:\\srv`, 'win32')).toEqual([
      { name: 'fs', command: 'node', args: ['C:\\srv'] }
    ])
    expect(parseMcpServersPaste(`claude mcp add fs node pkg\\\r\n  --root C:\\x`, 'win32')).toEqual(
      [{ name: 'fs', command: 'node', args: ['pkg', '--root', 'C:\\x'] }]
    )
    expect(
      parseMcpServersPaste(`claude mcp add fs node C:\\srv\\\r\nclaude mcp add b node`, 'win32')
    ).toEqual([
      { name: 'fs', command: 'node', args: ['C:\\srv\\'] },
      { name: 'b', command: 'node', args: [] }
    ])
  })

  it('reads codex mcp add lines', () => {
    expect(
      paste(
        'codex mcp add docs --env TOKEN=x -- uvx docs-mcp --port 1\ncodex mcp add ctx --url https://mcp.context7.com/mcp'
      )
    ).toEqual([
      { name: 'docs', command: 'uvx', args: ['docs-mcp', '--port', '1'], env: { TOKEN: 'x' } },
      { name: 'ctx', url: 'https://mcp.context7.com/mcp' }
    ])
  })

  it('keeps the plain URL and command forms', () => {
    expect(paste('https://mcp.linear.app/mcp\nFOO=1 npx -y @scope/server-postgres')).toEqual([
      { name: 'linear', url: 'https://mcp.linear.app/mcp' },
      {
        name: 'postgres',
        command: 'npx',
        args: ['-y', '@scope/server-postgres'],
        env: { FOO: '1' }
      }
    ])
  })

  it('keeps two pasted servers whose made-up names match, and one copy of a repeated line', () => {
    expect(
      paste(
        [
          'npx -y mcp-remote https://mcp.linear.app/sse',
          'npx -y mcp-remote https://mcp.notion.com/sse',
          'npx -y mcp-remote https://mcp.notion.com/sse'
        ].join('\n')
      ).map((server) => [server.name, 'args' in server ? server.args.at(-1) : server.url])
    ).toEqual([
      ['remote', 'https://mcp.linear.app/sse'],
      ['remote-2', 'https://mcp.notion.com/sse']
    ])
  })

  it('keeps servers whose made-up names a later mcp add line chooses', () => {
    expect(
      paste(
        [
          'npx -y mcp-remote https://mcp.linear.app/sse',
          'npx -y mcp-remote https://mcp.notion.com/sse',
          'claude mcp add --transport http remote https://x.dev/mcp'
        ].join('\n')
      ).map((server) => [server.name, 'args' in server ? server.args.at(-1) : server.url])
    ).toEqual([
      ['remote-2', 'https://mcp.linear.app/sse'],
      ['remote-3', 'https://mcp.notion.com/sse'],
      ['remote', 'https://x.dev/mcp']
    ])
  })

  it('reserves chosen names for earlier mcp add lines and keeps the last of repeated names', () => {
    expect(
      paste(
        [
          'claude mcp add --transport http remote https://x.dev/mcp',
          'npx -y mcp-remote https://mcp.linear.app/sse'
        ].join('\n')
      ).map((server) => [server.name, 'args' in server ? server.args.at(-1) : server.url])
    ).toEqual([
      ['remote', 'https://x.dev/mcp'],
      ['remote-2', 'https://mcp.linear.app/sse']
    ])
    expect(
      paste(
        [
          'claude mcp add --transport http dup https://old.dev/mcp',
          'claude mcp add --transport http dup https://new.dev/mcp'
        ].join('\n')
      )
    ).toEqual([{ name: 'dup', url: 'https://new.dev/mcp' }])
  })

  it('reads a quoted Windows executable as a command, not JSON', () => {
    expect(parseMcpServersPaste('"C:\\Program Files\\mcp\\server.exe" --stdio', 'win32')).toEqual([
      { name: 'tool', command: 'C:\\Program Files\\mcp\\server.exe', args: ['--stdio'] }
    ])
  })

  it('handles escaped dollar signs in headers but refuses variables in either quote', () => {
    expect(
      paste('claude mcp add --transport http gh https://x.dev/mcp -H "X-Key: \\$LITERAL"')
    ).toEqual([{ name: 'gh', url: 'https://x.dev/mcp', headers: { 'X-Key': '$LITERAL' } }])
    expect(() =>
      paste('claude mcp add --transport http gh https://x.dev/mcp -H "X-Note: it\'s $TOKEN"')
    ).toThrow(/\$VARIABLES/)
  })

  it('refuses what Mio cannot carry instead of guessing', () => {
    expect(() => paste('claude mcp add --transport sse linear https://mcp.linear.app/sse')).toThrow(
      /SSE/
    )
    expect(() =>
      paste('codex mcp add gh --url https://x.dev/mcp --bearer-token-env-var T')
    ).toThrow(/SSE/)
    expect(() => paste('{"mcpServers": {"a": {"type": "sse", "url": "https://x.dev"}}}')).toThrow(
      /no server/
    )
    expect(() =>
      paste('{"mcpServers": {"gh": {"url": "https://x.dev/mcp", "headers": {"A": "Bearer ${T}"}}}}')
    ).toThrow(/no server/)
    expect(() =>
      paste('claude mcp add --client-id abc --transport http x https://x.dev/mcp')
    ).toThrow(/OAuth/)
    expect(() =>
      paste(
        'claude mcp add --transport http gh https://x.dev/mcp -H "Authorization: Bearer $GITHUB_PAT"'
      )
    ).toThrow(/\$VARIABLES/)
    expect(() => paste('{"mcpServers": ')).toThrow(/doesn’t parse/)
    expect(() => paste('claude mcp add onlyname')).toThrow(/mcp add command/)
  })
})

describe('parseBotToolPaste', () => {
  it('refuses a start command that reads a shell variable instead of saving its name as the value', () => {
    for (const line of [
      'npx -y acme-mcp --api-key $ACME_API_KEY',
      'npx -y acme-mcp --root "$HOME/notes"',
      'ACME_API_KEY=$ACME_API_KEY npx -y acme-mcp',
      'npx -y acme-mcp --note "it\'s $TOKEN"'
    ]) {
      expect(() => parseBotToolPaste(line, 'darwin'), line).toThrow(/Shell expressions/)
    }
    // Why: Windows spawns shell-less too, so neither cmd nor PowerShell fills in `$KEY`.
    expect(() => parseBotToolPaste('npx -y acme-mcp --api-key $ACME_API_KEY', 'win32')).toThrow(
      /Shell expressions/
    )
    // A dollar sign the shell keeps as it is still reads.
    expect(parseBotToolPaste("npx -y acme-mcp --match 'v$TAG'", 'darwin')).toMatchObject({
      command: 'npx',
      args: ['-y', 'acme-mcp', '--match', 'v$TAG']
    })
    expect(parseBotToolPaste('npx -y acme-mcp --match \\$TAG', 'darwin')).toMatchObject({
      command: 'npx',
      args: ['-y', 'acme-mcp', '--match', '$TAG']
    })
    expect(parseBotToolPaste('npx -y acme-mcp --price 5$', 'darwin')).toMatchObject({
      command: 'npx',
      args: ['-y', 'acme-mcp', '--price', '5$']
    })
  })

  it('joins a backslash-continued start command but still refuses several commands', () => {
    expect(parseBotToolPaste('FOO=1 npx -y \\\n  @scope/server-postgres', 'darwin')).toEqual({
      name: 'postgres',
      command: 'npx',
      args: ['-y', '@scope/server-postgres'],
      env: { FOO: '1' }
    })
    expect(parseBotToolPaste('npx -y \\\r\n  @scope/server-postgres', 'win32')).toEqual({
      name: 'postgres',
      command: 'npx',
      args: ['-y', '@scope/server-postgres']
    })
    expect(() =>
      parseBotToolPaste('npx -y @scope/server-postgres\nnpx -y @scope/server-github', 'darwin')
    ).toThrow('balanced quotes')
    expect(() =>
      parseBotToolPaste('npx -y @scope/server-postgres\rnpx -y @scope/server-github', 'darwin')
    ).toThrow('balanced quotes')
    expect(() =>
      parseBotToolPaste('claude mcp add a node x\rclaude mcp add b node y', 'darwin')
    ).toThrow('balanced quotes')
  })
})

describe('botToolNameFrom', () => {
  it("names a local script by its last meaningful path segment, never the user's folder", () => {
    expect(botToolNameFrom('node /Users/kit/tools/weather/dist/index.js')).toBe('weather')
    expect(botToolNameFrom('python3 /home/kit/notes-mcp/server.py')).toBe('notes')
    expect(botToolNameFrom('node C:\\Users\\kit\\jira-tool.js')).toBe('jira-tool')
    expect(botToolNameFrom('node /Users/kit/index.js')).toBe('tool')
  })
})
