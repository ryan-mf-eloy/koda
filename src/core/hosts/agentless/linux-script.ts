import { STARTED } from '../install/shell';
import { NAP } from '../posix/job-scripts';
import { GIT_SCRIPT } from './git-script';
import { NOTES } from './note-script';

/**
 * Runs one command of an agent on a Linux host in bubblewrap (L24b §5.7, L09 §5.10). The sandbox
 * begins empty, and only what the command may use is put into it. What is on the host decides the
 * details, so this is a script of the host and not of this computer.
 */

/** Where the folder with the way out is inside the sandbox. No host has a folder of this name. */
const DOOR = '/.koda-net';
export const DOOR_PORT = 3128;
/** The name of its socket. The command sees no other place on the host with it. */
export const DOOR_NAME = 's';

const FENCE = `
hold() { printf '%s\\0' "$@"; }
sorted() { LC_ALL=C sort -u "$k_box/$1"; }
real() (
  if [ -d "$1" ]; then cd -P -- "$1" && pwd -P; else readlink -f -- "$1"; fi
) 2> /dev/null
# Every folder from a writable one down to this path. One that could be renamed would take what is
# protected in it along, and leave its name free.
pins() {
  while IFS= read -r k_p; do
    while below "$k_p"; do
      printf '%s\\n' "$k_p"
      k_p=\${k_p%/*}
    done
  done | LC_ALL=C sort -u
}
fence() {
  : > "$k_box/absent" && : > "$k_box/closed"
  listed > "$k_box/found"
  ! grep -qx odd "$k_box/found" || return 1
  sed -n 's/^D //p' "$k_box/found" | LC_ALL=C sort -u > "$k_box/gits"
  # Something must be there to be held. Git makes both folders itself.
  while IFS= read -r k_p; do
    [ -f "$k_p/HEAD" ] && [ ! -e "$k_p/commondir" ] || continue
    for k_n in hooks info; do
      [ -e "$k_p/$k_n" ] || [ -h "$k_p/$k_n" ] || mkdir "$k_p/$k_n" 2> /dev/null || continue
      printf 'P %s\\n' "$k_p/$k_n"
    done
  done < "$k_box/gits" >> "$k_box/found"
  sed -n 's/^P //p' "$k_box/found" | LC_ALL=C sort -u > "$k_box/before"
  sed -n '/^[LT] /p' "$k_box/found" > "$k_box/links"
  while IFS= read -r k_p; do
    for k_n in config config.worktree hooks info commondir gitdir; do
      [ -e "$k_p/$k_n" ] || [ -h "$k_p/$k_n" ] || printf '%s\\n' "$k_p/$k_n"
    done
  done < "$k_box/gits" >> "$k_box/absent"
  # Another name of a protected file is a way around it.
  while IFS= read -r k_p; do
    find "$k_p" -type f -links +1 -exec ls -di {} \\; 2> /dev/null
  done < "$k_box/before" | awk '{ print $1 }' | sort -u > "$k_box/inodes"
  while read -r k_n; do
    while IFS= read -r k_at; do
      LC_ALL=C find "$k_at" -type f -inum "$k_n" -print 2> /dev/null
    done < "$k_box/w"
  done < "$k_box/inodes" > "$k_box/aliases"
  {
    hold --unshare-all --die-with-parent --proc /proc --dev /dev
    [ -n "$k_pty" ] || hold --new-session
    sorted r | while IFS= read -r k_p; do [ ! -e "$k_p" ] || hold --ro-bind "$k_p" "$k_p"; done
    sorted w | while IFS= read -r k_p; do [ ! -e "$k_p" ] || hold --bind "$k_p" "$k_p"; done
    { cat "$k_box/gits"; sed 's,/[^/]*$,,' "$k_box/before"; } | pins | while IFS= read -r k_p; do
      hold --bind "$k_p" "$k_p"
    done
    {
      cat "$k_box/before" "$k_box/aliases"
      sed -n 's/^L //p' "$k_box/links" | while IFS= read -r k_p; do
        k_t=$(real "$k_p")
        [ -z "$k_t" ] || ! below "$k_t" || printf '%s\\n' "$k_t"
      done
    } | LC_ALL=C sort -u | while IFS= read -r k_p; do hold --ro-bind "$k_p" "$k_p"; done
    # A denied path goes last, so nothing opens it again. The list holds where a link leads, too.
    sorted d | while IFS= read -r k_p; do
      if [ -h "$k_p" ]; then :
      elif [ -d "$k_p" ]; then
        hold --tmpfs "$k_p"
        printf '%s\n' "$k_p" >> "$k_box/closed"
      elif [ -e "$k_p" ]; then hold --ro-bind /dev/null "$k_p"
      elif below "$k_p"; then printf '%s\\n' "$k_p" >> "$k_box/absent"
      fi
    done
    sorted k | while IFS= read -r k_p; do [ ! -d "$k_p" ] || hold --ro-bind "$k_p" "$k_p"; done
    while IFS= read -r k_p; do hold --remount-ro "$k_p"; done < "$k_box/closed"
    case $k_way in
      door) hold --ro-bind "$k_door" ${DOOR} ;;
      host)
        # The names of the network are often kept in a place outside the folders of the system.
        hold --share-net
        k_p=$(real /etc/resolv.conf)
        [ -z "$k_p" ] || hold --ro-bind "$k_p" "$k_p"
        ;;
    esac
    hold --remount-ro / --chdir "$k_cwd"
  } > "$k_box/args"
}
`;

/**
 * Runs the command where there is no network at all, and keeps what the system counted: a message
 * without a way out is the only sign that the command wanted one.
 */
const COUNTED =
  '"$@" 8>&-; k_code=$?; cat /proc/net/snmp /proc/net/snmp6 >&8 2> /dev/null; exit "$k_code"';

/**
 * Its arguments are its folder, the folder of the command, the way to the network, the program and
 * the folder of the door or nothing, a word when the command has a terminal, the paths each after
 * the name of its list, and after `--` the command. 125 with a file `refused` says that no sandbox
 * could be made, and one called `failed` that this host makes none at all. The command did not start
 * then. A file `net` says that it missed the network.
 */
export const LINUX_LAUNCH = `k_box=$1
k_cwd=$2
k_way=$3
k_bridge=$4
k_door=$5
k_pty=$6
shift 6
k_mask=$(umask)
k_want=$PATH
PATH=/usr/bin:/bin:/usr/sbin:/sbin:$PATH
umask 077
k_stop=
trap 'k_stop=1' HUP INT TERM
refuse() {
  : > "$k_box/refused"
  rm -f "$k_box/before"
  exit 125
}
${NAP}${STARTED}${GIT_SCRIPT}${NOTES}${FENCE}
[ -d "$k_box" ] || mkdir "$k_box" || exit 125
for k_n in r w d k q; do : > "$k_box/$k_n" || refuse; done
while [ "$1" != -- ]; do
  printf '%s\\n' "$2" >> "$k_box/$1" || refuse
  shift 2
done
shift
printf '%s %s\\n' "$$" "$(started "$$")" > "$k_box/pid"
folders > "$k_box/was" || refuse
k_bwrap=$(command -v bwrap) || { : > "$k_box/failed"; refuse; }
fence || refuse
boxed() {
  case $k_way in
    door) PATH=$k_want "$k_bwrap" --args 9 -- "$k_bridge" ${DOOR_PORT} ${DOOR}/${DOOR_NAME} -- "$@" ;;
    host) PATH=$k_want "$k_bwrap" --args 9 -- "$@" ;;
    *) PATH=$k_want "$k_bwrap" --args 9 -- /bin/sh -c '${COUNTED}' koda "$@" 8> "$k_box/counts" ;;
  esac 9< "$k_box/args"
}
# The same sandbox, with nothing in it. When this ends well, a code is one of the command.
boxed /bin/sh -c : < /dev/null > /dev/null 2> "$k_box/why" || {
  # What this command may use can be the reason. A sandbox around everything has none of it.
  "$k_bwrap" --unshare-all --die-with-parent --ro-bind / / --proc /proc --dev /dev /bin/sh -c : \
    < /dev/null > /dev/null 2>&1 || : > "$k_box/failed"
  refuse
}
( trap - HUP INT TERM; while nap 1; do glance; done ) < /dev/null > /dev/null 2>&1 &
k_watch=$!
k_code=143
[ -n "$k_stop" ] || {
  umask "$k_mask"
  boxed "$@"
  k_code=$?
  umask 077
}
kill "$k_watch" 2> /dev/null
finish
if [ -f "$k_box/counts" ] && [ -n "$(awk '
  $1 == "Ip:" || $1 == "Udp:" {
    if ($2 ~ /^[A-Za-z]/) { for (i = 2; i <= NF; i++) name[i] = $i; next }
    for (i = 2; i <= NF; i++) if ($i > 0 && (name[i] == "OutNoRoutes" || name[i] == "NoPorts")) print
  }
  $1 == "Ip6OutNoRoutes" && $2 > 0' "$k_box/counts")" ]; then : > "$k_box/net"; fi
exit "$k_code"
`;
