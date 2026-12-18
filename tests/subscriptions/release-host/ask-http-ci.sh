#!/usr/bin/env bash
# Fetch the official static build before any local SQL fixture is initialized.
set -euo pipefail
umask 077
work="$(mktemp -d /tmp/solapath-rest-XXXXXXXX)"
trap 'rm -rf -- "$work"' EXIT
(
 cd "$work"
 curl -fsSL --retry 2 --max-time 60 --proto '=https' --proto-redir '=https' \
   https://github.com/PostgREST/postgrest/releases/download/v16.8/postgrest-v16.8-linux-static-x86-64.tar.xz -o rest.tar.xz
 echo "b71a3d14938c9539d04080d14ecfb21bf2ee010feb8f20261abd38eabcaf2fac  rest.tar.xz" | sha256sum --check
 tar -xJf rest.tar.xz postgrest
 ./postgrest --version
)
PATH="$work:$PATH" bash tests/subscriptions/release-host/ask-rate-postgres.sh --http
