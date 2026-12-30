function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Mio Relay</title>
<style>
:root{color-scheme:light dark;--background:#fff;--foreground:#0a0a0a;--muted-foreground:#696969;--border:#e5e5e5;--primary:#171717;--radius:.625rem}
@media(prefers-color-scheme:dark){:root{--background:#0a0a0a;--foreground:#f0f0f0;--muted-foreground:#acacac;--border:rgb(255 255 255/.07);--primary:#e5e5e5}}
body{display:grid;place-items:center;min-height:100svh;margin:0;background:var(--background);color:var(--foreground);font:14px/1.6 Geist,system-ui,sans-serif}
main{width:min(340px,86vw)}h1{font-size:24px;margin:0}p{color:var(--muted-foreground);margin:8px 0 24px}
input,button{box-sizing:border-box;border:1px solid var(--border);border-radius:calc(var(--radius) - 2px);width:100%;padding:10px 12px;margin:6px 0 16px;font:inherit}
button{background:var(--primary);color:var(--background);cursor:pointer;font-weight:600}
a{color:var(--foreground);text-underline-offset:3px}small{display:block;color:var(--muted-foreground)}
code{overflow-wrap:anywhere}ol{padding-left:20px}li{margin:10px 0}
summary{cursor:pointer}details{border-top:1px solid var(--border);padding-top:16px;margin-top:20px}
main{padding:24px 0}input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
label{display:block}p[role=alert]{color:var(--foreground);font-weight:600;margin:0 0 16px}
</style>
<main><h1>${title}</h1>${body}</main></html>`
}

export function loginPage(signup: string | null, failed = false, registered = false): string {
  return page(
    '登录 Mio Relay',
    `
${registered ? '<p role="status">账号已创建，请使用新账号登录。</p>' : ''}
<p>登录后，这台电脑可以通过中转服务器接受已配对手机的连接。仅在你刚刚从这台电脑发起登录时继续。</p>
<form method="post">
<label>用户名或管理员邮箱<input name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
<label>密码<input type="password" name="password" autocomplete="current-password" required></label>
${failed ? '<p role="alert">账号或密码错误，请重试。</p>' : ''}
<button>登录并连接这台电脑</button>
</form>${signup ? `还没有账号？ <a href="${signup}">创建账号</a>` : ''}`
  )
}

const messages = {
  username: '请使用可用的用户名，以字母开头，长度为 4 至 32 位。',
  password: '请设置 12 至 128 位密码，不能只包含空格。',
  confirmation: '两次输入的密码不一致。',
  unavailable: '这个用户名已被使用，请换一个。',
  busy: '当前注册人数较多，请稍后重试。'
}

export function registerPage(login: string | null, error?: keyof typeof messages): string {
  return page(
    '创建 Mio Relay 账号',
    `
<p>用手机远程连接自己的电脑。注册后在电脑上登录，再用手机扫码配对。</p>
<form method="post">
<label>用户名<small>4 至 32 位，字母开头，可用数字、下划线和短横线。忽略大小写。</small>
<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" pattern="[A-Za-z][A-Za-z0-9_\\-]{3,31}" maxlength="32" required></label>
<label>密码<small>12 至 128 位。暂不支持找回，请妥善保存。</small>
<input type="password" name="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
<label>确认密码<input type="password" name="confirmation" minlength="12" maxlength="128" autocomplete="new-password" required></label>
${error ? `<p role="alert">${messages[error]}</p>` : ''}
<button>创建账号</button></form>
${login ? `已有账号？ <a href="${login}">返回登录</a>` : '<a href="/setup">已有账号？查看连接步骤</a>'}`
  )
}

export function setupPage(created: boolean): string {
  return page(
    created ? '账号已创建' : '连接 Mio Relay',
    `
<p>请在支持自托管中转的 Mio 桌面版中完成登录。</p>
<ol><li><a href="/mobile-relay-origin" download="mobile-relay-origin">下载服务器配置文件</a>，将它放进电脑的 Mio 数据目录，保留文件名 <code>mobile-relay-origin</code>，然后重启 Mio。
<details><summary>Mio 数据目录在哪里？</summary>
<p>Windows<br><code>%APPDATA%\\mio</code><br>
macOS<br><code>~/Library/Application Support/mio</code><br>
Linux<br><code>~/.config/mio</code></p></details></li>
<li>打开手机配对，选择 <strong>Mio Relay</strong>，在浏览器里用用户名和密码登录。</li>
<li>用 Mio 手机端扫描电脑上的二维码。保持电脑在线，即可通过移动网络连接。</li></ol>
<small>每个账号最多绑定 5 台电脑。只在自己的电脑上登录，请勿分享配对二维码。</small>`
  )
}
