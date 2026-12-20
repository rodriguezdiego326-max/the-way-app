#!/usr/bin/env bash
# Never link to a hosted project. Start from an empty temporary CLI workspace.
set -euo pipefail
umask 077
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "$(supabase --version)" = 2.84.2
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD OPENAI_API_KEY
export SUPABASE_TELEMETRY_DISABLED=true
case "${1:-ask}" in
  storage) mode=storage; slug= ;;
  ask) mode=ask; slug=the-way-intelligence ;;
  export) mode=export; slug=memory-retrieval ;;
  deletion) mode=deletion; slug=delete-account ;;
  *) exit 2 ;;
esac
root="$PWD"
work="$(mktemp -d)"
cd "$work"
project="${mode}local${GITHUB_RUN_ID}"
[[ "$project" =~ ^(ask|deletion|export|storage)local[0-9]+$ ]]
if docker inspect "supabase_db_$project" >/dev/null 2>&1; then exit 1; fi
cleanup() {
  cd "$work"
  supabase stop --no-backup > stop.log 2>&1 || { echo "Local shutdown failed"; return 1; }
  if docker inspect "supabase_db_$project" >/dev/null 2>&1; then return 1; fi
  rm -rf -- "$work"
  echo "Disposable Supabase stack removed"
}
supabase init >/dev/null
exclude=realtime,storage-api,imgproxy,inbucket,postgres-meta,studio,logflare,vector,supavisor
if [[ "$mode" == export && "${SOLAPATH_COMBINED_TEST:-}" == 1 && "${SOLAPATH_RECOVERY_TEST:-}" == 1 ]]; then
  exclude=realtime,imgproxy,inbucket,postgres-meta,studio,logflare,vector,supavisor
fi
if [[ "$mode" == storage ]]; then
  sed -i "s/^project_id = .*/project_id = \"$project\"/" supabase/config.toml
  exclude=realtime,imgproxy,inbucket,postgres-meta,studio,logflare,vector,supavisor
else
python3 - "$project" "$slug" <<'PY'
import sys,pathlib,re
p=pathlib.Path('supabase/config.toml')
s=p.read_text()
s,n=re.subn(r'(?m)^project_id\s*=.*$', 'project_id = "'+sys.argv[1]+'"',s,count=1)
assert n==1
s,n=re.subn(r'(?ms)^\[auth\.mfa\.totp\]\s*\n.*?(?=^\[|\Z)','[auth.mfa.totp]\nenroll_enabled = true\nverify_enabled = true\n\n',s,count=1)
assert n==1
p.write_text(s+'\n[functions.'+sys.argv[2]+']\nverify_jwt = true\n')
PY
mkdir -p "supabase/functions/$slug"
entry="$mode-local-edge.mjs"
deletion_entry=deletion-local-edge.mjs
if [[ "${SOLAPATH_CUSTOMER_CLOSURE:-}" == 1 ]]; then
  deletion_entry=customer-closure-edge.mjs
  if [[ "$mode" == deletion ]]; then entry="$deletion_entry"; fi
fi
(cd "$root" && node tests/subscriptions/release-host/"$entry") >"supabase/functions/$slug/index.ts"
if [[ "$mode" == export && "${SOLAPATH_COMBINED_TEST:-}" == 1 ]]; then
  printf '\n[functions.delete-account]\nverify_jwt = true\n' >>supabase/config.toml
  mkdir -p supabase/functions/delete-account
  (cd "$root" && node tests/subscriptions/release-host/"$deletion_entry") >supabase/functions/delete-account/index.ts
fi
if [[ "$mode" == ask ]]; then
  printf '\n[functions.memory-retrieval]\nverify_jwt = true\n' >>supabase/config.toml
  mkdir -p supabase/functions/memory-retrieval
  (cd "$root" && node tests/subscriptions/release-host/export-local-edge.mjs) >supabase/functions/memory-retrieval/index.ts
  printf '\n[functions.apple-subscription-production]\nverify_jwt = true\n' >>supabase/config.toml
  mkdir -p supabase/functions/apple-subscription-production
  (cd "$root" && node scripts/assemble-subscription-release-host.mjs "$work/handler" &&
    node tests/subscriptions/release-host/family-local-edge.mjs "$work/handler") >supabase/functions/apple-subscription-production/index.ts
  printf '\n[functions.checkout-local]\nverify_jwt = true\n' >>supabase/config.toml
  mkdir -p supabase/functions/checkout-local
  (cd "$root" && node tests/subscriptions/release-host/family-local-edge.mjs "$work/handler" checkout) >supabase/functions/checkout-local/index.ts
fi
fi
trap cleanup EXIT
echo 'Starting local Auth, API gateway, PostgREST, database and Edge Runtime'
if ! supabase start --exclude "$exclude" >start.log 2>&1; then
  grep -Ei 'error|unhealthy|failed|fatal|timeout|refused|invalid|unknown|unexpected' start.log | tail -10 | sed -E 's/(eyJ[A-Za-z0-9._-]+|sb_secret_[A-Za-z0-9_-]+)/[redacted]/g' | cut -c1-180 || true
  exit 1
fi
supabase status -o env >local.env
set -a
source local.env
set +a
test "$API_URL" = http://127.0.0.1:54321
test -n "$ANON_KEY" && test -n "$SERVICE_ROLE_KEY"
cd "$root"
if [[ "$mode" == deletion && "${SOLAPATH_CIRCLE_SESSION_RACE_ONLY:-}" == 1 ]]; then
  node tests/subscriptions/release-host/customer-closure/circle-session-race-local.mjs
elif [[ "$mode" == deletion && "${SOLAPATH_CIRCLE_GATEWAY_ONLY:-}" == 1 ]]; then
  node scripts/assemble-subscription-release-db.mjs "$work/ledger"
  node tests/subscriptions/release-host/customer-closure/circle-gateway-local.mjs "$work/ledger/candidate.sql"
elif [[ "$mode" == storage ]]; then
  node tests/subscriptions/release-host/storage-local-auth.mjs
elif [[ "$mode" != ask ]]; then
  node scripts/assemble-subscription-release-db.mjs "$work/ledger"
  node tests/subscriptions/release-host/"$mode"-local-auth.mjs "$work/ledger/candidate.sql"
else
  node tests/subscriptions/release-host/ask-local-auth.mjs
fi
