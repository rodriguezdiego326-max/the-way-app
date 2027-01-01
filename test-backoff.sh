#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source pull-with-bounded-backoff.REVIEW-ONLY.sh
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
ref=public.ecr.aws/supabase/postgres@sha256:965e2dfb5a23a0d6541b6106541e777b303656ebabd4e878746b189d550c0a66
export ref WORK
# Mock only; no network or Docker invocation. Every attempt verifies same digest.
timeout(){ [[ "$1" =~ ^[0-9]+$ ]];shift;"$@"; }
sleep(){ printf '%s\n' "$1" >>"$WORK/sleeps"; }
docker(){
 if [[ "$1" == pull ]]; then
  [[ "$2" == --platform && "$3" == linux/amd64 && "$4" == "$ref" ]] || return 2
  local n=0; if [[ -f "$WORK/count" ]]; then n=$(cat "$WORK/count");fi
  n=$((n+1));printf '%s' "$n" > "$WORK/count"
  case "$MODE" in
   recover) if [[ "$n" == 1 ]]; then echo '429 Too Many Requests';return 1;fi;;
   exhausted) echo '429 Too Many Requests';return 1;;
   denied) echo '401 unauthorized';return 1;;
   absent) echo 'manifest unknown';return 1;;
   long_wait) printf '%s\n' '429 Too Many Requests' 'Retry-After: 900';return 1;;
   retry_after) if [[ "$n" == 1 ]]; then printf '%s\n' '429 Too Many Requests' 'Retry-After: 85';return 1;fi;;
  esac
  return 0
 fi
 if [[ "$1" == image && "$2" == inspect ]]; then
  [[ "$3" == "$ref" ]]
  if [[ "$5" == '{{.Os}}/{{.Architecture}}' ]]; then
   if [[ "$MODE" == wrong_platform ]]; then echo linux/arm64; else echo linux/amd64;fi
  else
   if [[ "$MODE" == wrong_digest ]]; then echo '[]';else printf '["%s"]\n' "$ref";fi
  fi
  return 0
 fi
 return 2
}
case_test(){
 MODE=$1; local expected=$2 count=$3 waits=$4 rc=0 out
 rm -f "$WORK/count" "$WORK/sleeps"
 PULL_DEADLINE=$((SECONDS+600))
 out=$(pull "$ref" 2>"$WORK/status") || rc=$?
 [[ "$expected" == "$rc" && "$(cat "$WORK/count")" == "$count" ]]
 if [[ "$rc" == 0 ]];then [[ "$out" == "$ref" ]];else [[ -z "$out" ]];fi
 [[ "$(paste -sd, "$WORK/sleeps" 2>/dev/null || true)" == "$waits" ]]
 echo "PASS offline mock $MODE attempts=$count waits=${waits:-none}"
}
case_test recover 0 2 60
case_test exhausted 1 3 60,120
case_test denied 1 1 ''
case_test absent 1 1 ''
case_test long_wait 1 1 ''
case_test retry_after 0 2 85
case_test wrong_platform 1 1 ''
case_test wrong_digest 1 1 ''
echo 'PASS bounded anonymous exact-digest retry and fail-closed controls, no real registry requests'
