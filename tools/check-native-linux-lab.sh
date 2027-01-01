#!/usr/bin/env bash
# Offline acceptance only, not a production sandbox or a system repair utility.
# Run as an ordinary user on Linux with user/mount/pid namespaces, util-linux
# and Bubblewrap. All bindings are read-only except our fresh temporary root.
set -euo pipefail
if [[ $# -lt 1 ]]; then
  echo "usage: bash tools/check-native-linux-lab.sh /trusted/fixture/npm-prefix [--require-python-media|--require-no-python]" >&2
  exit 2
fi
src=$(realpath "$(dirname "$0")/..")
prefix=$(realpath "$1"); shift
[[ -f "$prefix/node_modules/@deepseek-ai/dsh-tools/package.json" ]]
previous=${DSH_LAB_PREVIOUS_PREFIX:-}
if [[ -n "$previous" ]]; then
  previous=$(realpath "$previous")
  [[ -f "$previous/node_modules/@deepseek-ai/dsh-tools/package.json" ]]
fi
extra=${DSH_LAB_RUNTIME_PREFIX:-}
if [[ -n "$extra" ]]; then
  extra=$(realpath "$extra")
  # Narrow, explicitly chosen standalone runtime prefix only, not home or /.
  [[ "$extra" == /opt/* && -d "$extra" ]]
fi
node=$(command -v node)
python=$(command -v python3 || command -v python || true)
[[ "$node" == /* ]]
if [[ -n "$python" ]]; then [[ "$python" == /* ]]; fi
lab=$(mktemp -d "${TMPDIR:-/tmp}/dsh-native-lab-XXXXXXXX")
trap 'rm -rf -- "$lab"' EXIT
mkdir "$lab/root"
unshare -Ur -m --pid --fork --kill-child /bin/bash -s -- "$lab/root" "$src" "$prefix" "$previous" "$extra" "$node" "$python" "$@" <<'INNER'
set -euo pipefail
root=$1; src=$2; prefix=$3; previous=$4; extra=$5; node=$6; python=$7; shift 7
mount --bind "$root" "$root"
mount --make-private "$root"
bind_ro(){
  mkdir -p "$root$2"
  mount --bind "$1" "$root$2"
  mount -o remount,bind,ro "$root$2"
}
bind_ro /usr /usr
for name in bin sbin lib lib64; do
  if [[ -e "/usr/$name" ]]; then ln -s "usr/$name" "$root/$name"
  elif [[ -d "/$name" ]]; then bind_ro "/$name" "/$name"
  fi
done
if [[ -d /etc/alternatives ]]; then bind_ro /etc/alternatives /etc/alternatives; fi
if [[ -n "$extra" ]]; then bind_ro "$extra" "$extra"; fi
bind_ro "$src" /lab/source
bind_ro "$prefix" /lab/prefix
if [[ -n "$previous" ]]; then
  bind_ro "$previous" /lab/previous
  set -- "$@" --upgrade-from /lab/previous
fi
mkdir -p "$root"/{dev,proc,sys,tmp,var/tmp,run,home/test,work,etc}
chmod 1777 "$root/tmp" "$root/var/tmp"
for file in null zero full random urandom tty; do
  touch "$root/dev/$file"
  mount --bind "/dev/$file" "$root/dev/$file"
done
mount -t proc proc "$root/proc"
printf 'root:x:0:0:lab:/home/test:/bin/bash\n' > "$root/etc/passwd"
printf 'root:x:0:\n' > "$root/etc/group"
# Expose only ordinary tool paths and the explicitly selected read-only runtime.
path="$(dirname "$node")"
if [[ -n "$python" ]]; then path="$path:$(dirname "$python")"; fi
path="$path:/usr/bin:/bin"
for flag in "$@"; do
  if [[ "$flag" == --require-no-python ]]; then
    mkdir "$root/work/bin"
    for name in bash sh bwrap setpriv env cat mv rm ls uname id which dirname readlink true; do
      executable=$(type -P "$name" || true)
      if [[ "$executable" == /* ]]; then ln -s "$executable" "$root/work/bin/$name"; fi
    done
    ln -s "$node" "$root/work/bin/node"
    path=/work/bin
  fi
done
# Do not carry host env, account credentials, HOME, project data or services in.
exec unshare -R "$root" -w /work -- /usr/bin/env -i PATH="$path" HOME=/home/test TMPDIR=/work LANG=C.UTF-8 \
  /bin/bash -c 'cd /lab/source; exec node tools/check-native-next.mjs /lab/prefix --require-host-shell "$@"' _ "$@"
INNER
