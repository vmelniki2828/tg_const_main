#!/bin/bash
set -euo pipefail

log=/var/log/mongodb/mongod.log
rotate_at=100000000
keep_bytes=700000000

if [[ -f "$log" ]] && (( $(stat -c %s -- "$log") >= rotate_at )); then
    old_inode=$(stat -c %i -- "$log")
    systemctl kill --kill-whom=main --signal=USR1 mongod.service
    for ((attempt=0; attempt<50; attempt++)); do
        if [[ -f "$log" ]] && [[ $(stat -c %i -- "$log") != "$old_inode" ]]; then
            break
        fi
        sleep .1
    done
    if [[ ! -f "$log" ]] || [[ $(stat -c %i -- "$log") == "$old_inode" ]]; then
        echo 'Host MongoDB did not reopen its log' >&2
        exit 1
    fi
fi

total=0
if [[ -f "$log" ]]; then
    total=$(stat -c %s -- "$log")
fi
while IFS= read -r -d '' archive; do
    size=$(stat -c %s -- "$archive")
    if (( total + size > keep_bytes )); then
        rm -- "$archive"
    else
        total=$((total + size))
    fi
done < <(find /var/log/mongodb -maxdepth 1 -type f -name 'mongod.log.20??-??-??T*' -print0 | sort -zr)
printf 'Retained MongoDB host logs: %s bytes\n' "$total"
