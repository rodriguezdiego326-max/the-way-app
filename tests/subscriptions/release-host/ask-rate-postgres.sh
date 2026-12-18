#!/usr/bin/env bash
# From the repo root, use a fresh local PostgreSQL cluster with no TCP listeners.
set -euo pipefail
umask 077
bin="$(pg_config --bindir)"
for cmd in initdb pg_ctl createdb psql; do test -x "$bin/$cmd"; done
export PATH="$bin:$PATH"
socket="$(mktemp -d /tmp/solapath-ask-XXXXXXXX)"
cleanup() {
  if test -s "$socket/data/postmaster.pid"; then
    "$bin/pg_ctl" -D "$socket/data" -m fast -w stop || return 1
  fi
  rm -rf -- "$socket"
}
trap cleanup EXIT
"$bin/initdb" -D "$socket/data" --auth-local=trust --auth-host=reject --no-locale -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$socket/data" -l "$socket/server.log" -o "-c listen_addresses='' -k $socket -p 5432" -w start
"$bin/createdb" -h "$socket" -p 5432 ask_fixture
SOLAPATH_DISPOSABLE_SOCKET="$socket" node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/release-host/ask-rate-concurrency.mjs
if [[ "${1:-}" == "--http" ]]; then
  SOLAPATH_DISPOSABLE_SOCKET="$socket" node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/release-host/ask-postgrest.mjs
fi
