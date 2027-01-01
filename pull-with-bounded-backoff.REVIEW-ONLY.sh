# Proposed only for a separately authorized, verified-free public runner.
# All registry requests occur before the isolated database/service bridge.
# Never authenticate, substitute tag/mirror, spin a new runner, or bypass throttling.
# Caller must set PULL_DEADLINE=$((SECONDS+600)) once for all 3 images.
pull(){
 local ref=$1 rc platform category attempt=0 remaining cap wait required
 [[ "$ref" =~ ^public\.ecr\.aws/supabase/(postgres|gotrue|storage-api)@sha256:[a-f0-9]{64}$ ]] || { echo 'STOP unapproved registry ref' >&2; return 1; }
 [[ "${PULL_DEADLINE:-}" =~ ^[0-9]+$ ]] || { echo 'STOP missing shared pull deadline' >&2; return 1; }
 echo "CHECK pinned official image $ref" >&2
 while :; do
  remaining=$((PULL_DEADLINE-SECONDS))
  [[ "$remaining" -gt 0 ]] || { echo "STOP pull time budget exhausted ref=$ref" >&2; return 1; }
  cap=$remaining; if [[ "$cap" -gt 240 ]]; then cap=240; fi
  if timeout "$cap" docker pull --platform linux/amd64 "$ref" >"$WORK/pull.log" 2>&1; then
   break
  else
   rc=$?
   category=$(python3 pull_diagnostics.py "$rc" "$WORK/pull.log") || category=unclassified
  fi
  if [[ "$category" != registry_throttled || "$attempt" -ge 2 ]]; then
   echo "STOP pinned image pull ref=$ref category=$category exit=$rc attempts=$((attempt+1))" >&2; return 1
  fi
  wait=$((60*(attempt+1)))
  required=$(python3 retry_after.py "$WORK/pull.log") || { echo 'STOP unqualified Retry-After' >&2; return 1; }
  [[ "$required" =~ ^[0-9]{1,5}$ ]] || { echo 'STOP invalid Retry-After classification' >&2; return 1; }
  if [[ "$required" -gt "$wait" ]]; then wait=$required; fi
  remaining=$((PULL_DEADLINE-SECONDS))
  if [[ $((wait+30)) -gt "$remaining" ]]; then
   echo "STOP registry requested wait exceeds bounded budget ref=$ref category=registry_throttled" >&2; return 1
  fi
  echo "WAIT registry throttled ref=$ref seconds=$wait retry=$((attempt+1))/2" >&2
  sleep "$wait" || { echo "STOP registry wait interrupted ref=$ref" >&2; return 1; }
  attempt=$((attempt+1))
 done
 if ! platform=$(docker image inspect "$ref" --format '{{.Os}}/{{.Architecture}}' 2>"$WORK/inspect.log") || [[ "$platform" != linux/amd64 ]]; then
  echo "STOP pinned image platform verification ref=$ref" >&2; return 1
 fi
 if ! docker image inspect "$ref" --format '{{json .RepoDigests}}' 2>"$WORK/inspect.log" | python3 -c 'import json,sys; assert sys.argv[1] in json.load(sys.stdin)' "$ref" 2>"$WORK/digest.log"; then
  echo "STOP pinned image digest verification ref=$ref" >&2; return 1
 fi
 echo "PASS pinned official image digest $ref" >&2
 printf '%s' "$ref"
}
