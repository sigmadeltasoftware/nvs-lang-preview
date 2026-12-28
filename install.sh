#!/bin/sh
# The installer of nvs (docs/recurse/specs/2026-11-05-install-and-release-design.md, section 5). A
# private preview uses --from with the assets downloaded through gh. For a public release use
#     curl -fsSL https://github.com/sigmadeltasoftware/nvs-lang-preview/releases/download/v0.3.0/install.sh | sh
#
# It checks the archive digest and the nvs digest against SHA256SUMS (and against --sha256 when
# given), runs `nvs --version`, puts the version in PREFIX/releases/<store key>/, and then moves the
# link BIN_DIR/nvs to it. The store key is the digest of the digests of bin/nvs and its data files, or the nvs digest
# without them. It refuses a release with a Rust worker (bin/nvs-legacy). A relative PREFIX or BIN_DIR is read from the current directory. It never
# rewrites or removes a store version, and it never touches PREFIX/bin, the PATH entry of the proof
# compiler: a BIN_DIR that is PREFIX/bin makes it refuse. It sets no NVS_* variable and writes no
# shell profile.
#
# usage: install.sh [--from DIR] [--version V] [--sha256 HEX] [--prefix DIR] [--bin-dir DIR]
#                   [--no-link] [--force] [--print-target]
# Exit 0 is success, 1 is a refusal (one line that starts with `install.sh:`), 2 is a usage error.
set -eu

# The version of this release asset. `scripts/repo.sh texts` binds it, and the URL of the one command above, to
# bootstrap/version.
release_version() { printf '%s\n' 0.3.0; }
version=$(release_version)
base_url="https://github.com/sigmadeltasoftware/nvs-lang-preview/releases/download"

usage() {
    echo "install.sh: $1" >&2
    echo "usage: install.sh [--from DIR] [--version V] [--sha256 HEX] [--prefix DIR] [--bin-dir DIR] [--no-link] [--force] [--print-target]" >&2
    exit 2
}

# A refusal is one line: a message that holds the output of a tool joins its lines.
refuse() {
    printf 'install.sh: %s\n' "$(printf '%s' "$1" | tr '\n' ' ')" >&2
    exit 1
}

from=""
pin=""
prefix=""
bin_dir=""
link=1
force=0
print_target=0
while [ $# -gt 0 ]; do
    case "$1" in
        --from|--version|--sha256|--prefix|--bin-dir)
            [ $# -ge 2 ] || usage "$1 needs a value"
            case "$1" in
                --from) from=$2 ;;
                --version) version=$2 ;;
                --sha256) pin=$2 ;;
                --prefix) prefix=$2 ;;
                --bin-dir) bin_dir=$2 ;;
            esac
            shift 2 ;;
        --no-link) link=0; shift ;;
        --force) force=1; shift ;;
        --print-target) print_target=1; shift ;;
        *) usage "unknown argument $1" ;;
    esac
done

# 1. The target of this host. `scripts/repo.sh texts` binds this table to `shipped_targets` of the capsule distpolicy.
# The machine of the host whose `uname -s` is $1, as `uname -m` names it. A shell under Rosetta
# reports x86_64 on Apple silicon (sysctl.proc_translated is 1); the arm64 archive runs there
# natively. An Intel Mac has no such key.
machine() {
    m=$(uname -m)
    if [ "$1/$m" = Darwin/x86_64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || :)" = 1 ]; then
        m=arm64
    fi
    printf '%s\n' "$m"
}
os=$(uname -s)
arch=$(machine "$os")
case "$os/$arch" in
    Darwin/arm64|Darwin/aarch64) target=aarch64-apple-darwin ;;
    Linux/arm64|Linux/aarch64) target=aarch64-unknown-linux-gnu ;;
    Linux/x86_64|Linux/amd64) target=x86_64-unknown-linux-gnu ;;
    *) refuse "no release exists for $os $arch; the releases are aarch64-apple-darwin, aarch64-unknown-linux-gnu and x86_64-unknown-linux-gnu" ;;
esac
if [ "$print_target" = 1 ]; then
    echo "$target"
    exit 0
fi

case "$pin" in
    sha256:*) pin=${pin#sha256:} ;;
esac
if [ -n "$pin" ]; then
    case "$pin" in
        *[!0-9a-f]*) usage "--sha256 needs 64 lowercase hex digits" ;;
    esac
    [ ${#pin} -eq 64 ] || usage "--sha256 needs 64 lowercase hex digits"
fi
case "$version" in
    ''|*[!0-9a-z.+-]*) usage "--version needs a version such as 0.3.0" ;;
esac
if [ -z "$prefix" ] || [ -z "$bin_dir" ]; then
    [ -n "${HOME:-}" ] || refuse "HOME is not set; give --prefix and --bin-dir"
fi
[ -n "$prefix" ] || prefix="$HOME/.local/share/nvs-lang"
[ -n "$bin_dir" ] || bin_dir="$HOME/.local/bin"

# $1 as an absolute path without a trailing `/`; a relative path is read from the current directory.
# The link names its target by this path, so a relative --prefix still gives a link that resolves
# from BIN_DIR.
absolute() {
    case "$1" in
        /*) a=$1 ;;
        *) here=$(pwd 2>/dev/null) || return 1; a="$here/$1" ;;
    esac
    while [ "$a" != / ] && [ "${a%/}" != "$a" ]; do a=${a%/}; done
    printf '%s\n' "$a"
}
prefix=$(absolute "$prefix") || refuse "cannot read the current directory for --prefix $prefix"
bin_dir=$(absolute "$bin_dir") || refuse "cannot read the current directory for --bin-dir $bin_dir"

# The absolute path $1 with each link resolved: its longest existing directory through `cd -P`, then
# the rest as written.
physical() {
    p=$1
    rest=""
    while [ ! -d "$p" ]; do
        rest="/${p##*/}$rest"
        case "$p" in
            */*) p=${p%/*}; [ -n "$p" ] || p=/ ;;
            *) p=. ;;
        esac
    done
    q=$(cd -P "$p" 2>/dev/null && pwd -P) || q=$p
    q="${q%/}$rest"
    printf '%s\n' "${q:-/}"
}

# Refuses a bin directory that is a PATH entry of the proof compiler, whatever its spelling: PREFIX/bin,
# and the fixed entry $HOME/.local/share/nvs-lang/bin of .axon_code/config.toml for any PREFIX. A
# link there would replace the proof compiler. The text compare reads a spelling before the directory
# exists; `-ef` compares the directories once both exist, so a case that the file system ignores
# (APFS) names the same directory too. Step 6 checks it again after it makes the directory.
check_bin_dir() {
    for entry in "$prefix/bin" ${HOME:+"$HOME/.local/share/nvs-lang/bin"}; do
        if [ "$(physical "$bin_dir")" = "$(physical "$entry")" ] || [ "$bin_dir" -ef "$entry" ]; then
            refuse "the bin directory $bin_dir is $entry, the PATH entry of the proof compiler; give another --bin-dir"
        fi
    done
}

# Refuses the link place before any download or store write; steps 6 and 8 check it again.
check_link_place() {
    if [ -h "$1" ]; then
        [ ! -d "$1" ] || refuse "$1 links to a directory; move it away"
    elif [ -d "$1" ]; then
        refuse "$1 is a directory; move it away"
    elif [ -e "$1" ] && [ "$force" != 1 ]; then
        refuse "$1 is a file, not a link; rerun with --force to keep it in the store and move the link"
    fi
}
if [ "$link" = 1 ]; then
    check_bin_dir
    check_link_place "$bin_dir/nvs"
fi

# The digest of the file $1, or nothing when it cannot be read: each caller refuses then.
if command -v shasum >/dev/null 2>&1; then
    digest() { shasum -a 256 "$1" 2>/dev/null | cut -d ' ' -f 1; }
elif command -v sha256sum >/dev/null 2>&1; then
    digest() { sha256sum "$1" 2>/dev/null | cut -d ' ' -f 1; }
else
    refuse "neither shasum nor sha256sum exists; install one of them"
fi

root="nvs-$version-$target"
archive="$root.tar.gz"
releases="$prefix/releases"
# A tool that fails gives its reason inside the one refusal line.
made=$(mkdir -p "$releases" 2>&1) || refuse "cannot make the directory $releases: $made"
# The link names the store by this text: no `.`, `..` or `//`, and each link resolved.
canonical=$(cd -P "$releases" 2>&1 && pwd -P) || refuse "cannot read the directory $releases: $canonical"
releases=$canonical
work=$(mktemp -d "$releases/.staging.XXXXXX" 2>&1) || refuse "cannot make a staging directory in $releases: $work"
lock=""
new_link=""
foreign=""
cleanup() {
    rm -rf "$work"
    if [ -n "$lock" ]; then rmdir "$lock" 2>/dev/null || :; fi
    if [ -n "$new_link" ]; then rm -f "$new_link" 2>/dev/null || :; fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# 2. SHA256SUMS and the archive, from the release or from --from DIR.
if [ -n "$from" ]; then
    for name in SHA256SUMS "$archive"; do
        [ -f "$from/$name" ] || refuse "$from has no $name"
        copied=$(cp "$from/$name" "$work/$name" 2>&1) || refuse "cannot read $from/$name: $copied"
    done
else
    command -v curl >/dev/null 2>&1 || refuse "curl does not exist; download the release and use --from DIR"
    for name in SHA256SUMS "$archive"; do
        fetched=$(curl -fsSL "$base_url/v$version/$name" -o "$work/$name" 2>&1) || refuse "cannot download $base_url/v$version/$name: $fetched"
    done
fi

# The digest that SHA256SUMS gives for the path $1, or nothing.
listed() {
    awk -v name="$1" '$2 == name { print $1; exit }' "$work/SHA256SUMS"
}

# 3. The archive digest.
archive_expected=$(listed "$archive")
[ -n "$archive_expected" ] || refuse "SHA256SUMS names no $archive"
archive_actual=$(digest "$work/$archive")
if [ "$archive_actual" != "$archive_expected" ]; then
    refuse "the archive digest of $archive is $archive_actual, and SHA256SUMS gives $archive_expected"
fi

# 4. Extract in the store, then check bin/nvs against SHA256SUMS and the pin.
made=$(mkdir "$work/x" 2>&1) || refuse "cannot make a directory in $work: $made"
extracted=$( (cd "$work/x" && gzip -dc "../$archive" | tar -xf -) 2>&1) || refuse "cannot extract $archive: $extracted"
nvs="$work/x/$root/bin/nvs"
if [ ! -f "$nvs" ] || [ -h "$nvs" ]; then
    refuse "$archive holds no regular file $root/bin/nvs"
fi
nvs_expected=$(listed "$root/bin/nvs")
[ -n "$nvs_expected" ] || refuse "SHA256SUMS names no $root/bin/nvs"
nvs_actual=$(digest "$nvs")
if [ "$nvs_actual" != "$nvs_expected" ]; then
    refuse "the nvs digest is $nvs_actual, and SHA256SUMS gives $nvs_expected"
fi
if [ -n "$pin" ] && [ "$nvs_actual" != "$pin" ]; then
    refuse "the nvs digest is $nvs_actual, and the pin --sha256 gives $pin"
fi
legacy="$work/x/$root/bin/nvs-legacy"
if [ -h "$legacy" ] || [ -e "$legacy" ]; then
    refuse "$archive holds a Rust worker, bin/nvs-legacy, which no release has now"
fi

resources="$work/x/$root/bin/nvs.resources"
if [ -h "$resources" ] || { [ -e "$resources" ] && [ ! -f "$resources" ]; }; then
    refuse "$archive holds no regular file $root/bin/nvs.resources"
fi

bind="$work/x/$root/bin/nvs.bind"
if [ -h "$bind" ] || { [ -e "$bind" ] && [ ! -f "$bind" ]; }; then
    refuse "$archive holds no regular file $root/bin/nvs.bind"
fi

# The store key covers the names and the bytes of the library. A link has bytes that the key does not cover.
library="$work/x/$root/nvs-std"
if [ -h "$library" ] || [ -e "$library" ]; then
    odd=$(find "$library" ! -type f ! -type d) || refuse "cannot read $root/nvs-std of $archive"
    if [ ! -d "$library" ] || [ -n "$odd" ]; then
        refuse "$archive holds more than regular files and folders in $root/nvs-std"
    fi
fi

# The data file names the compiler version and fixes the runtime of every build.
# Include it in the store key. Preserve the keys of older archives without it.
version_key() {
    key_nvs=$(digest "$1/bin/nvs")
    [ -n "$key_nvs" ] || return 0
    if [ ! -f "$1/bin/nvs.resources" ]; then
        echo "$key_nvs"
        return 0
    fi
    printf '%s  bin/nvs\n' "$key_nvs" > "$work/key" || return 0
    for extra in nvs.bind nvs.resources; do
        [ ! -h "$1/bin/$extra" ] || return 0
        if [ -f "$1/bin/$extra" ]; then
            key_extra=$(digest "$1/bin/$extra")
            [ -n "$key_extra" ] || return 0
            printf '%s  bin/%s\n' "$key_extra" "$extra" >> "$work/key" || return 0
        fi
    done
    # The capsules that a program names with `std` belong to the version too: their names, sizes and bytes.
    if [ -d "$1/nvs-std" ]; then
        (cd "$1" && find nvs-std -type f | LC_ALL=C sort > "$work/library.names" && xargs cksum < "$work/library.names" && xargs cat < "$work/library.names") > "$work/library" || return 0
        printf '%s  nvs-std\n' "$(digest "$work/library")" >> "$work/key" || return 0
    fi
    digest "$work/key"
}
key=$(version_key "$work/x/$root")
[ -n "$key" ] || refuse "cannot read the binaries of $root/bin"

# Moves the directory $2 to the store version $1 (a store key), unless that version exists; an
# existing version must have that key. The lock directory makes the check and the
# move one step: without it, a second mv would move into the first version.
store() {
    lock="$releases/.lock-$1"
    mkdir "$lock" 2>/dev/null || { lock=""; refuse "another install of $1 runs, or a lock remains: remove $releases/.lock-$1 if no install runs"; }
    if [ -e "$releases/$1" ] || [ -h "$releases/$1" ]; then
        [ "$(version_key "$releases/$1")" = "$1" ] || refuse "the store version $releases/$1 holds another nvs; it stays as it is"
    else
        moved=$(mv "$2" "$releases/$1" 2>&1) || refuse "cannot move the version into $releases/$1: $moved"
    fi
    rmdir "$lock" 2>/dev/null || :
    lock=""
}

# 5. `nvs --version` of the staged binary, before any store or link write: a binary that cannot run
# on this host (another glibc) never enters the store. The store version holds these bytes.
reported=$("$nvs" --version 2>&1) || refuse "$root/bin/nvs --version failed: $reported"
[ "$reported" = "nvs $version" ] || refuse "$root/bin/nvs --version gives \"$reported\", not \"nvs $version\""

# 6. The link place: the bin directory, a new link beside the old one, and a copy of a file at the
# link. Each write that can fail comes before the store, so its refusal leaves no new store version.
dest="$releases/$key"
at="$bin_dir/nvs"
prepare_link() {
    made=$(mkdir -p "$bin_dir" 2>&1) || refuse "cannot make the directory $bin_dir: $made"
    check_bin_dir
    check_link_place "$at"
    new_link="$bin_dir/.nvs.new.$$"
    rm -f "$new_link" 2>/dev/null || :
    linked=$(ln -s "$dest/bin/nvs" "$new_link" 2>&1) || refuse "cannot write in $bin_dir: $linked"
    if [ ! -h "$at" ] && [ -e "$at" ]; then
        made=$(mkdir -p "$work/foreign/bin" 2>&1) || refuse "cannot make a directory in $work: $made"
        copied=$(cp -p "$at" "$work/foreign/bin/nvs" 2>&1) || refuse "cannot copy the file $at: $copied"
        foreign=$(digest "$work/foreign/bin/nvs")
        [ -n "$foreign" ] || refuse "cannot read the copy of the file $at"
    fi
}
if [ "$link" = 1 ]; then prepare_link; fi

# 7. The store version.
store "$key" "$work/x/$root"

# 8. The link: a file at the link goes into the store first, and a link that names a path outside
# the store gets a note, because the user loses that target from the PATH.
move_link() {
    check_link_place "$at"
    if [ -n "$foreign" ]; then
        store "$foreign" "$work/foreign"
        echo "install.sh: kept the file $at as $releases/$foreign/bin/nvs"
    elif [ -h "$at" ]; then
        old=$(readlink "$at" 2>/dev/null || :)
        case "$old" in
            "$releases"/*) ;;
            *) echo "install.sh: the link $at named $old; it now names the store version" ;;
        esac
    fi
    moved=$(mv -f "$new_link" "$at" 2>&1) || refuse "cannot move the link $at: $moved"
    new_link=""
}
if [ "$link" = 1 ]; then move_link; fi

# 9. The report.
echo "$reported ($target)"
echo "digest sha256:$nvs_actual"
echo "store  $dest"
if [ "$link" = 1 ]; then
    echo "link   $bin_dir/nvs"
    case ":${PATH:-}:" in
        *":$bin_dir:"*) ;;
        *) echo "install.sh: $bin_dir is not on PATH; add it to use nvs" ;;
    esac
else
    echo "no link: put $dest/bin first on PATH"
fi
