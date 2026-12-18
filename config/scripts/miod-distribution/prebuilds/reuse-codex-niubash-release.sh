#!/usr/bin/env bash
set -euo pipefail

repo="${GITHUB_REPOSITORY:?}"
archive_name="codex-niubash-win32-x64.tar.gz"
expected_fingerprint="$(node --input-type=module -e "
  import { createHash } from 'node:crypto'
  import { readFileSync } from 'node:fs'
  const hash = createHash('sha256')
  hash.update(readFileSync('config/scripts/miod-distribution/prebuilds/codex-niubash/package.mjs'))
  hash.update(readFileSync('config/scripts/miod-distribution/prebuilds/codex-niubash/shell.patch'))
  console.log(hash.digest('hex'))")"
[[ "$expected_fingerprint" =~ ^[a-f0-9]{64}$ ]]

# Only reuse artifacts from successful desktop releases on stable tags or main in this repository.
mapfile -t candidates < <(
  gh api "repos/$repo/actions/workflows/tauri-release.yml/runs?status=success&per_page=15" |
    jq -r --arg repo "$repo" '.workflow_runs[] |
      select(.head_repository.full_name == $repo and
        ((.event == "push" and (.head_branch | test("^v[0-9]+\\.[0-9]+\\.[0-9]+$"))) or
         (.event == "workflow_dispatch" and .head_branch == "main"))) |
      "\(.id) \(.head_sha) \(.head_branch)"'
)

mkdir -p out
for entry in "${candidates[@]}"; do
  [[ -n "$entry" ]] || continue
  read -r run head_sha branch <<< "$entry"

  artifact_name="$(
    gh api "repos/$repo/actions/runs/$run/artifacts" |
      jq -r 'first(.artifacts[] |
        select(.expired == false and (.name == "codex-niubash-verified" or .name == "codex-niubash-windows-x86_64")) |
        .name) // empty'
  )"
  [[ -n "$artifact_name" ]] || continue

  git fetch --no-tags --depth=1 origin "$head_sha" >/dev/null 2>&1 || continue
  if ! git diff --exit-code --quiet "$head_sha" HEAD -- config/scripts/miod-distribution/prebuilds/codex-niubash; then
    continue
  fi

  source_dir="$(mktemp -d out/codex-niubash-download.XXXXXXXX)"
  if ! gh run download "$run" --repo "$repo" --name "$artifact_name" --dir "$source_dir"; then
    rm -rf "$source_dir"
    continue
  fi

  archive="$(find "$source_dir" -maxdepth 2 -type f -name "$archive_name" | head -n 1)"
  if [[ ! -s "$archive" || ! -s "$archive.sha256" ]]; then
    rm -rf "$source_dir"
    continue
  fi

  expected_sha="$(tr -d '\r\n' < "$archive.sha256")"
  if [[ ! "$expected_sha" =~ ^[a-f0-9]{64}$ ]]; then
    rm -rf "$source_dir"
    continue
  fi
  if ! printf '%s  %s\n' "$expected_sha" "$archive" | sha256sum --check; then
    rm -rf "$source_dir"
    continue
  fi

  actual_fingerprint="$(
    tar -xOzf "$archive" mio-build.json 2>/dev/null |
      node --input-type=module -e "
        import { readFileSync } from 'node:fs'
        const manifest = JSON.parse(readFileSync(0, 'utf8'))
        console.log(typeof manifest.fingerprint === 'string' ? manifest.fingerprint : '')" || true
  )"
  if [[ "$actual_fingerprint" != "$expected_fingerprint" ]]; then
    rm -rf "$source_dir"
    continue
  fi

  echo "Reusing verified Codex Niubash runtime from $branch (run $run, artifact $artifact_name)"
  mkdir -p out/codex-niubash-release
  cp "$archive" "$archive.sha256" out/codex-niubash-release/
  rm -rf "$source_dir"
  exit 0
done

echo "No matching cached Codex Niubash release artifact found for fingerprint $expected_fingerprint" >&2
exit 1
