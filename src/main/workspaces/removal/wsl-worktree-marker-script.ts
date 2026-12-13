import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import type { RemoveLocalWorktreeMarkerOptions } from './local-worktree-filesystem'

const PARSE_MIO_GITDIR_LINE = [
  'mio_line=$(LC_ALL=C head -n 1 ./.git)',
  'mio_line="${mio_line%"${mio_line##*[![:space:]]}"}"',
  'case "$mio_line" in [Gg][Ii][Tt][Dd][Ii][Rr]:*) mio_gitdir=${mio_line#*:}; mio_gitdir="${mio_gitdir#"${mio_gitdir%%[![:space:]]*}"}" ;; *) mio_gitdir="" ;; esac'
].join(' && ')

const VERIFY_MARKER_BATCH_AND_RM = quotePosixShell(
  [
    'mio_t=$1; mio_rm=$2; mio_mid=$3; mio_sgd=$4; shift 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_t" 2>/dev/null)" = "$mio_rm" ] || exit 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- . 2>/dev/null)" = "$mio_rm" ] || exit 4;',
    "if mio_m=$(LC_ALL=C stat -c '%F#%d:%i' -- ./.git 2>&1); then",
    "case \"$mio_m\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac;",
    '[ "${mio_m#*#}" = "$mio_mid" ] || exit 4;',
    'mio_line=$(LC_ALL=C head -n 1 ./.git) || exit 4;',
    'mio_line="${mio_line%"${mio_line##*[![:space:]]}"}";',
    'case "$mio_line" in [Gg][Ii][Tt][Dd][Ii][Rr]:*) mio_gd=${mio_line#*:}; mio_gd="${mio_gd#"${mio_gd%%[![:space:]]*}"}" ;; *) mio_gd="" ;; esac;',
    '[ "$mio_gd" = "$mio_sgd" ] || exit 4;',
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
    "if mio_meta=$(LC_ALL=C stat -c '%F#%d:%i#%i' -- ./.git 2>&1); then mio_has_git=1;",
    "else case \"$mio_meta\" in *': No such file or directory'|*': Not a directory') mio_has_git=0 ;; *) printf '%s\\n' \"$mio_meta\" >&2; exit 1 ;; esac; fi;",
    'if [ "$mio_has_git" = 1 ]; then',
    "case \"$mio_meta\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac &&",
    'mio_rest=${mio_meta#*#} && mio_marker_id=${mio_rest%#*} && mio_marker_ino=${mio_rest#*#} &&',
    `${PARSE_MIO_GITDIR_LINE} &&`,
    `if [ -z "$mio_gitdir" ]${expectedClause}; then exit 4; fi &&`,
    'mio_saved_gitdir=$mio_gitdir &&',
    `mio_find_status=0; if [ -n "$(LC_ALL=C find -P . -mindepth 1 -maxdepth 1 -name .git -print)" ]; then LC_ALL=C find -P . -mindepth 1 -maxdepth 1 ! -name .git -exec sh -c ${VERIFY_MARKER_BATCH_AND_RM} sh "$mio_target" "$mio_root_meta" "$mio_marker_id" "$mio_saved_gitdir" {} + || mio_find_status=$?; else LC_ALL=C find -P . -mindepth 1 -maxdepth 1 \\( ! -iname .git -o ! -samefile ./.git \\) -exec sh -c ${VERIFY_MARKER_BATCH_AND_RM} sh "$mio_target" "$mio_root_meta" "$mio_marker_id" "$mio_saved_gitdir" {} + || mio_find_status=$?; fi;`,
    'mio_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$mio_target") || exit $? &&',
    'case "$mio_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac &&',
    'if [ "$mio_cur_root" != "$mio_root_meta" ]; then exit 4; fi &&',
    "if mio_after=$(LC_ALL=C stat -c '%F#%d:%i' -- ./.git 2>&1); then",
    "case \"$mio_after\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac &&",
    'if [ "${mio_after#*#}" != "$mio_marker_id" ]; then exit 4; fi &&',
    `${PARSE_MIO_GITDIR_LINE} &&`,
    'if [ "$mio_gitdir" != "$mio_saved_gitdir" ]; then exit 4; fi &&',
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
