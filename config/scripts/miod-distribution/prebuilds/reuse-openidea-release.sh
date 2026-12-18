#!/usr/bin/env bash
set -euo pipefail

repo="${GITHUB_REPOSITORY:?}"
tag="$(gh api "repos/$repo/releases/latest" --jq .tag_name)"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
git fetch --no-tags --depth=1 origin "refs/tags/$tag"
commit="$(git rev-parse 'FETCH_HEAD^{commit}')"
git diff --exit-code --stat "$commit" HEAD -- \
  src/shared/editor/openidea-distribution.ts \
  config/scripts/miod-distribution/prebuilds/{stage-openidea-server,package-openidea-release,server-build-target}.mjs \
  config/scripts/native-build/linux/verify-linux-glibc-floor.cjs \
  resources/licenses/openidea

toolchains() {
  git show "$1:.github/workflows/tauri-release.yml" | grep 'uses: dtolnay/rust-toolchain@' | sort -u
}
previous="$(toolchains "$commit")"
current="$(toolchains HEAD)"
[[ "$previous" == "$current" ]]

# Only consume artifacts from a successful desktop release of this exact stable commit.
run="$(gh api "repos/$repo/actions/workflows/tauri-release.yml/runs?head_sha=$commit&status=success" |
  jq -er --arg tag "$tag" --arg repo "$repo" 'first(.workflow_runs[] |
    select(.head_repository.full_name == $repo and
      ((.event == "push" and .head_branch == $tag) or
       (.event == "workflow_dispatch" and .head_branch == "main"))) | .id)')"
echo "Checking OpenIDEA packages from $tag (run $run)"
mkdir -p out
source_dir="$(mktemp -d out/ide-download.XXXXXXXX)"
gh run download "$run" --repo "$repo" --pattern 'ide-*' --dir "$source_dir"

mkdir -p out/openidea-release
for target in win32-x64 darwin-arm64 linux-x64-glibc; do
  name="$(node --input-type=module -e "
    import { openIdeaPrebuildName } from './src/shared/editor/openidea-distribution.ts'
    console.log(openIdeaPrebuildName(process.argv[1]))" "$target")"
  archive="$(find "$source_dir" -maxdepth 2 -type f -name "$name")"
  [[ -s "$archive" ]]
  expected="$(cat "$archive.sha256")"
  [[ "$expected" =~ ^[a-f0-9]{64}$ ]]
  printf '%s  %s\n' "$expected" "$archive" | sha256sum --check
  cp "$archive" "$archive.sha256" out/openidea-release/
done
