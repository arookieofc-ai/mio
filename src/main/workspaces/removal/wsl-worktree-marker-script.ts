import {
  MAX_GITFILE_BYTES,
  parseGitdirMarkerPayload
} from '../../../shared/git/metadata/gitdir-marker-payload'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import type { RemoveLocalWorktreeMarkerOptions } from './local-worktree-filesystem'

const WSL_MARKER_LINE_BYTES = 8192

function readMarkerLine(file: string): string {
  // Numeric bytes keep NUL visible across shells. Git strips trailing CRs before using the path.
  const bytes = `LC_ALL=C od -An -v -tu1 -N ${MAX_GITFILE_BYTES} -- ${file}`
  const firstLine = [
    '$1 == "ok" { ok=1; next }',
    '{ for (i=1; i<=NF; i++) {',
    'if ($i==10) { ok=1; exit }',
    'if ($i==0 || (++n>limit && $i!=13)) { bad=ok=1; exit }',
    'if (n<=limit) line=line sprintf("%c",$i)',
    '} }',
    'END { if (!ok) exit 4; if (!bad) printf "%s",line }'
  ].join(' ')
  return `mio_line=$({ ${bytes} && echo ok; } | LC_ALL=C awk -v limit=${WSL_MARKER_LINE_BYTES} '${firstLine}')`
}

export function wslCheckoutMetadataRead(target: string): string {
  const stat = `LC_ALL=C stat -Lc '%F#%d:%i#%z#%s' -- ${target}`
  // Only the first lookup can prove a missing backlink.
  return [
    `mio_meta=$(${stat}) || exit $?`,
    "case \"$mio_meta\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac",
    `[ "\${mio_meta##*#}" -le ${MAX_GITFILE_BYTES} ]`,
    `LC_ALL=C head -c ${MAX_GITFILE_BYTES} -- ${target}`,
    `[ "$mio_meta" = "$(${stat})" ] || exit 4`
  ].join(' && ')
}

const PARSE_MIO_GITDIR_LINE = [
  readMarkerLine('./.git'),
  // Shell patterns stall on long runs of padding.
  'case "$mio_line" in [Gg][Ii][Tt][Dd][Ii][Rr]:*) mio_gitdir=$(printf \'%s\\n\' "${mio_line#*:}" | LC_ALL=C sed \'s/^[[:space:]]*//;s/\\([^[:space:]]\\)[[:space:]]*$/\\1/\') ;; *) mio_gitdir="" ;; esac'
].join(' && ')

const CHECK_MIO_MARKER_UNCHANGED =
  '[ "$(LC_ALL=C stat -c "%F#%d:%i#%z#%s" -- ./.git)" = "$mio_seen" ] || exit 4;'

const VERIFY_MARKER_BATCH_AND_RM = quotePosixShell(
  [
    'mio_t=$1; mio_rm=$2; mio_mid=$3; mio_sgd=$4; shift 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_t" 2>/dev/null)" = "$mio_rm" ] || exit 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- . 2>/dev/null)" = "$mio_rm" ] || exit 4;',
    "if mio_m=$(LC_ALL=C stat -c '%F#%d:%i#%z#%s' -- ./.git 2>&1); then",
    "case \"$mio_m\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac;",
    `[ "\${mio_m##*#}" -le ${MAX_GITFILE_BYTES} ] || exit 4;`,
    'mio_seen=$mio_m; mio_m=${mio_m%#*#*};',
    '[ "${mio_m#*#}" = "$mio_mid" ] || exit 4;',
    `${PARSE_MIO_GITDIR_LINE} || exit 4;`,
    '[ "$mio_gitdir" = "$mio_sgd" ] || exit 4;',
    CHECK_MIO_MARKER_UNCHANGED,
    'LC_ALL=C exec rm -rf -- "$@";',
    "else case \"$mio_m\" in *': No such file or directory'|*': Not a directory') exit 0 ;; *) printf '%s\\n' \"$mio_m\" >&2; exit 1 ;; esac; fi"
  ].join(' ')
)

const VERIFY_MARKERLESS_BATCH_AND_RM = quotePosixShell(
  [
    'mio_t=$1; mio_rm=$2; shift 2;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_t" 2>/dev/null)" = "$mio_rm" ] || exit 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- . 2>/dev/null)" = "$mio_rm" ] || exit 4;',
    "if LC_ALL=C stat -c '%F' -- ./.git >/dev/null 2>&1; then exit 4; fi;",
    'LC_ALL=C exec rm -rf -- "$@"'
  ].join(' ')
)

// Pin the sweep to a subshell cwd verified against mio_root_meta, re-verify before each rm batch, and exit the subshell before rmdir (#16463).
export function buildWslMarkerLastScript(
  target: string,
  {
    expectedMarker,
    forbidAnyMarker = false,
    expectedRoot,
    requireMarker = false
  }: RemoveLocalWorktreeMarkerOptions
): string {
  const expectedClause = forbidAnyMarker
    ? ' || true'
    : expectedMarker !== undefined
      ? ` || [ "$mio_gitdir#$mio_marker_ino" != ${quotePosixShell(expectedMarker)} ]`
      : ''
  const expectedRootClause =
    expectedRoot !== undefined
      ? `if [ "\${mio_root_meta#*#}" != ${quotePosixShell(expectedRoot)} ]; then exit 4; fi;`
      : ''
  const markerlessBranch = requireMarker
    ? "if LC_ALL=C stat -c '%F' -- ./.git >/dev/null 2>&1; then exit 4; fi;"
    : [
        "if LC_ALL=C stat -c '%F' -- ./.git >/dev/null 2>&1; then exit 4; fi &&",
        `mio_find_status=0; LC_ALL=C find -P . -mindepth 1 -maxdepth 1 ! -name .git -exec sh -c ${VERIFY_MARKERLESS_BATCH_AND_RM} sh "$mio_target" "$mio_root_meta" {} + || mio_find_status=$?;`,
        'mio_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_target") || exit $? &&',
        'case "$mio_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac &&',
        'if [ "$mio_cur_root" != "$mio_root_meta" ]; then exit 4; fi &&',
        "if mio_after=$(LC_ALL=C stat -c '%F' -- ./.git 2>&1); then exit 4;",
        'else case "$mio_after" in *\': No such file or directory\'|*\': Not a directory\') if [ "$mio_find_status" -ne 0 ]; then exit "$mio_find_status"; fi ;; *) printf \'%s\\n\' "$mio_after" >&2; exit 1 ;; esac; fi;'
      ].join(' ')
  return [
    `mio_target=${target};`,
    'mio_root_meta=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_target") || exit $?;',
    'case "$mio_root_meta" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac;',
    expectedRootClause,
    '( cd -P -- "$mio_target" || exit $?;',
    "mio_pwd_meta=$(LC_ALL=C stat -c '%F#%d:%i' -- .) || exit $?;",
    'if [ "$mio_pwd_meta" != "$mio_root_meta" ]; then exit 4; fi;',
    "if mio_meta=$(LC_ALL=C stat -c '%F#%d:%i#%i#%z#%s' -- ./.git 2>&1); then mio_has_git=1;",
    "else case \"$mio_meta\" in *': No such file or directory'|*': Not a directory') mio_has_git=0 ;; *) printf '%s\\n' \"$mio_meta\" >&2; exit 1 ;; esac; fi;",
    'if [ "$mio_has_git" = 1 ]; then',
    "case \"$mio_meta\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac &&",
    `[ "\${mio_meta##*#}" -le ${MAX_GITFILE_BYTES} ] || exit 4;`,
    'mio_meta=${mio_meta%#*#*};',
    'mio_rest=${mio_meta#*#} && mio_marker_id=${mio_rest%#*} && mio_marker_ino=${mio_rest#*#} &&',
    `${PARSE_MIO_GITDIR_LINE} || exit 4;`,
    `if [ -z "$mio_gitdir" ]${expectedClause}; then exit 4; fi &&`,
    'mio_saved_gitdir=$mio_gitdir &&',
    `mio_find_status=0; if [ -n "$(LC_ALL=C find -P . -mindepth 1 -maxdepth 1 -name .git -print)" ]; then LC_ALL=C find -P . -mindepth 1 -maxdepth 1 ! -name .git -exec sh -c ${VERIFY_MARKER_BATCH_AND_RM} sh "$mio_target" "$mio_root_meta" "$mio_marker_id" "$mio_saved_gitdir" {} + || mio_find_status=$?; else LC_ALL=C find -P . -mindepth 1 -maxdepth 1 \\( ! -iname .git -o ! -samefile ./.git \\) -exec sh -c ${VERIFY_MARKER_BATCH_AND_RM} sh "$mio_target" "$mio_root_meta" "$mio_marker_id" "$mio_saved_gitdir" {} + || mio_find_status=$?; fi;`,
    'mio_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_target") || exit $? &&',
    'case "$mio_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac &&',
    'if [ "$mio_cur_root" != "$mio_root_meta" ]; then exit 4; fi &&',
    "if mio_after=$(LC_ALL=C stat -c '%F#%d:%i#%z#%s' -- ./.git 2>&1); then",
    "case \"$mio_after\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac &&",
    `[ "\${mio_after##*#}" -le ${MAX_GITFILE_BYTES} ] || exit 4;`,
    'mio_seen=$mio_after; mio_after=${mio_after%#*#*};',
    'if [ "${mio_after#*#}" != "$mio_marker_id" ]; then exit 4; fi &&',
    `${PARSE_MIO_GITDIR_LINE} || exit 4;`,
    'if [ "$mio_gitdir" != "$mio_saved_gitdir" ]; then exit 4; fi &&',
    CHECK_MIO_MARKER_UNCHANGED,
    'if [ "$mio_find_status" -ne 0 ]; then exit "$mio_find_status"; fi &&',
    'LC_ALL=C rm -f -- ./.git;',
    'else case "$mio_after" in *\': No such file or directory\'|*\': Not a directory\') if [ "$mio_find_status" -ne 0 ]; then exit "$mio_find_status"; fi ;; *) printf \'%s\\n\' "$mio_after" >&2; exit 1 ;; esac; fi;',
    'else',
    markerlessBranch,
    'fi ) || exit $?;',
    'mio_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_target") || exit $?;',
    'case "$mio_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac;',
    'if [ "$mio_cur_root" != "$mio_root_meta" ]; then exit 4; fi;',
    'if ! LC_ALL=C rmdir -- "$mio_target"; then',
    'if LC_ALL=C stat -c \'%F\' -- "$mio_target/.git" >/dev/null 2>&1; then exit 4; fi;',
    'mio_after_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_target" 2>/dev/null || true);',
    'if [ -n "$mio_after_root" ] && [ "$mio_after_root" != "$mio_root_meta" ]; then exit 4; fi;',
    'if [ -n "$(LC_ALL=C ls -A -- "$mio_target" 2>/dev/null)" ]; then exit 5; fi;',
    'exit 1;',
    'fi'
  ]
    .filter(Boolean)
    .join(' ')
}

export function parseWslCheckoutMarkerOutput(
  stdout: string
): { kind: 'absent' } | { kind: 'file'; identity: string } | { kind: 'other' } {
  const newline = stdout.indexOf('\n')
  const header = (newline === -1 ? stdout : stdout.slice(0, newline)).replace(/\r$/, '')
  if (header === 'absent') {
    return { kind: 'absent' }
  }
  if (!header.startsWith('file:')) {
    return { kind: 'other' }
  }
  const ino = header.slice('file:'.length).trim()
  const rest = newline === -1 ? '' : stdout.slice(newline + 1)
  const gitdir = parseGitdirMarkerPayload(rest)
  return ino && gitdir ? { kind: 'file', identity: `${gitdir}#${ino}` } : { kind: 'other' }
}

export function wslCheckoutMarkerReadBody(): string {
  return [
    'mio_meta=$(LC_ALL=C stat -c \'%F#%d:%i#%i#%z#%s\' -- "$mio_git") &&',
    'case "$mio_meta" in',
    "'regular file#'*|'regular empty file#'*)",
    `if [ "\${mio_meta##*#}" -gt ${MAX_GITFILE_BYTES} ]; then printf 'other\\n'; else`,
    'mio_rest=${mio_meta#*#};',
    'mio_rest=${mio_rest%#*#*};',
    'mio_ino=${mio_rest#*#};',
    `${readMarkerLine('"$mio_git"')} &&`,
    'mio_after=$(LC_ALL=C stat -c \'%F#%d:%i#%i#%z#%s\' -- "$mio_git" || exit 4) &&',
    'if [ "$mio_after" = "$mio_meta" ]; then printf \'file:%s\\n%s\\n\' "$mio_ino" "$mio_line"; else printf \'other\\n\'; fi; fi ;;',
    "*) printf 'other\\n' ;;",
    'esac'
  ].join(' ')
}
