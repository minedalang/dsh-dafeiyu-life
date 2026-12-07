#!/usr/bin/env bash
# Called by the maintainer workflow after obtaining the latest official file.
# No force-push, no branch creation, no publication of source or credentials.
set -euo pipefail
source_file=${1:?official emergency.json required}
mirror_dir=${2:?existing mirror checkout required}
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
node "$root/scripts/validate-announcements.mjs" "$source_file"
[[ $(git -C "$mirror_dir" symbolic-ref --short HEAD) == announcements ]]
[[ -z $(git -C "$mirror_dir" status --porcelain) ]]
# Only this file is synchronized; existing README and any other files are preserved.
cp -- "$source_file" "$mirror_dir/emergency.json"
git -C "$mirror_dir" add -- emergency.json
if git -C "$mirror_dir" diff --cached --quiet; then
  echo 'Announcement already synchronized.'
else
  git -C "$mirror_dir" -c user.name='dafeiyu-announcements-sync' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m 'docs: synchronize developer announcements'
fi
