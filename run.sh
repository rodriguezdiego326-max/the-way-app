#!/usr/bin/env bash
set -euo pipefail
# No repo, cloud, provider, Supabase or CI secret variables consumed.
[[ "${GITHUB_REPOSITORY:-}" == rodriguezdiego326-max/the-way-app && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/codex/core-no-egress-http-fixture-20270101 && "${GITHUB_RUN_ATTEMPT:-}" == 1 && "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]]
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
sha256sum -c --quiet MANIFEST.sha256
sha256sum -c --quiet VENDOR-SHA256SUMS
umask 077
WORK=$(mktemp -d)
LABEL="org.solapath.actual-closure=$GITHUB_RUN_ID"
PREFIX="sp-actual-$GITHUB_RUN_ID"
NETWORK="$PREFIX-net"; VOL="$PREFIX-dbvol"; STOREVOL="$PREFIX-files"
DB="$PREFIX-db"; AUTH="$PREFIX-auth"; STORAGE="$PREFIX-storage"; CLIENT="$PREFIX-client"
declare -a OWN=()
NET_CREATED=0; VOL_CREATED=0; STORE_CREATED=0
cleanup(){
 local rc=$? cleanup_rc=0
 trap - EXIT
 set +e
 for ((i=${#OWN[@]}-1;i>=0;i--)); do docker rm -fv "${OWN[i]}" >/dev/null 2>&1 || cleanup_rc=1; done
 if [[ "$STORE_CREATED" == 1 ]]; then docker volume rm "$STOREVOL" >/dev/null 2>&1 || cleanup_rc=1; fi
 if [[ "$VOL_CREATED" == 1 ]]; then docker volume rm "$VOL" >/dev/null 2>&1 || cleanup_rc=1; fi
 if [[ "$NET_CREATED" == 1 ]]; then docker network rm "$NETWORK" >/dev/null 2>&1 || cleanup_rc=1; fi
 [[ -z "$(docker ps -a --filter "label=$LABEL" -q)" ]] || cleanup_rc=1
 if [[ "$STORE_CREATED" == 1 ]] && docker volume inspect "$STOREVOL" >/dev/null 2>&1; then cleanup_rc=1; fi
 if [[ "$VOL_CREATED" == 1 ]] && docker volume inspect "$VOL" >/dev/null 2>&1; then cleanup_rc=1; fi
 if [[ "$NET_CREATED" == 1 ]] && docker network inspect "$NETWORK" >/dev/null 2>&1; then cleanup_rc=1; fi
 rm -rf -- "$WORK"
 if [[ "$cleanup_rc" == 0 ]]; then echo 'PASS CLEANUP_PASS synthetic containers, volumes, network and private credentials retired'; else echo 'STOP cleanup incomplete'; rc=1; fi
 exit "$rc"
}
trap cleanup EXIT
for c in "$DB" "$AUTH" "$STORAGE" "$AUTH-migrate" "$STORAGE-migrate" "$CLIENT"; do ! docker container inspect "$c" >/dev/null 2>&1 || exit 1; done
! docker network inspect "$NETWORK" >/dev/null 2>&1 || exit 1
! docker volume inspect "$VOL" >/dev/null 2>&1 || exit 1
! docker volume inspect "$STOREVOL" >/dev/null 2>&1 || exit 1
# Pinned digests previously executed in isolated native Auth and Storage trial.
# Fresh anonymous client config; do not select any external Docker daemon.
[[ -z "${DOCKER_HOST:-}" && -z "${DOCKER_CONTEXT:-}" ]]
mkdir "$WORK/docker-config"
export DOCKER_CONFIG="$WORK/docker-config"
[[ "$(docker context show)" == default ]]
pull(){
 local ref=$1 rc platform category
 echo "CHECK pinned official image $ref" >&2
 if timeout 300 docker pull --platform linux/amd64 "$ref" >"$WORK/pull.log" 2>&1; then
   :
 else
   rc=$?
   category=$(python3 pull_diagnostics.py "$rc" "$WORK/pull.log") || category=unclassified
   echo "STOP pinned image pull ref=$ref category=$category exit=$rc" >&2
   return 1
 fi
 if ! platform=$(docker image inspect "$ref" --format '{{.Os}}/{{.Architecture}}' 2>"$WORK/inspect.log") || [[ "$platform" != linux/amd64 ]]; then
   echo "STOP pinned image platform verification ref=$ref" >&2
   return 1
 fi
 if ! docker image inspect "$ref" --format '{{json .RepoDigests}}' 2>"$WORK/inspect.log" | python3 -c 'import json,sys; assert sys.argv[1] in json.load(sys.stdin)' "$ref" 2>"$WORK/digest.log"; then
   echo "STOP pinned image digest verification ref=$ref" >&2
   return 1
 fi
 echo "PASS pinned official image digest $ref" >&2
 printf '%s' "$ref"
}
PG_IMAGE=$(pull public.ecr.aws/supabase/postgres@sha256:965e2dfb5a23a0d6541b6106541e777b303656ebabd4e878746b189d550c0a66)
AUTH_IMAGE=$(pull public.ecr.aws/supabase/gotrue@sha256:87db8c737af49a64236c461882ed3925f8b1e5c2c47176c64694dedc65153573)
STORAGE_IMAGE=$(pull public.ecr.aws/supabase/storage-api@sha256:7c2baa572b6c75c5ba782ae3eef5762732b3905af83ae5202430fb0e02140cf2)
echo "PASS ALL_PINNED_IMAGES_AVAILABLE exact linux/amd64 digests"
python3 build-minimal-init.REVIEW-ONLY.py "$ROOT" "$WORK/minimal-init.sql"
docker network create --internal --ipv6=false --driver bridge --label "$LABEL" -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 -o com.docker.network.bridge.gateway_mode_ipv4=isolated "$NETWORK" >/dev/null
NET_CREATED=1
docker network inspect "$NETWORK" | python3 -c 'import json,sys;n=json.load(sys.stdin)[0];assert n["Internal"] and not n["EnableIPv6"] and n["Driver"]=="bridge" and n["Options"]["com.docker.network.bridge.gateway_mode_ipv4"]=="isolated" and not n["Containers"]'
NET_ID=$(docker network inspect -f '{{.Id}}' "$NETWORK"); [[ "$NET_ID" =~ ^[a-f0-9]{64}$ ]]
ip -j address show dev "br-${NET_ID:0:12}" | python3 -c 'import json,sys;a=json.load(sys.stdin);assert len(a)==1 and not a[0]["addr_info"]'
echo 'PASS isolated internal bridge, no host address, no other endpoints'
docker volume create --label "$LABEL" "$VOL" >/dev/null; VOL_CREATED=1
python3 - "$WORK" <<'PY'
from pathlib import Path
import base64,hashlib,hmac,json,secrets,sys,time
p=Path(sys.argv[1]); password=secrets.token_hex(32); jwt=secrets.token_hex(32); root=secrets.token_hex(32)
def enc(o): return base64.urlsafe_b64encode(o).decode().rstrip("=")
def key(role):
    data=enc(json.dumps({"alg":"HS256","typ":"JWT"},separators=(",",":")).encode())+"."+enc(json.dumps({"role":role,"iss":"local-fixture","iat":int(time.time()),"exp":int(time.time())+7200},separators=(",",":")).encode())
    return data+"."+enc(hmac.new(jwt.encode(),data.encode(),hashlib.sha256).digest())
def put(name,lines): (p/name).write_text("\n".join(lines)+"\n")
put("db.env",["POSTGRES_PASSWORD="+password,"POSTGRES_HOST=/var/run/postgresql","JWT_SECRET="+jwt,"JWT_EXP=3600","FIXTURE_ROOT_KEY="+root])
put("auth.env",["API_EXTERNAL_URL=http://127.0.0.1:9999","GOTRUE_LOG_LEVEL=error","GOTRUE_DB_DRIVER=postgres","GOTRUE_SITE_URL=http://127.0.0.1:3000","GOTRUE_JWT_SECRET="+jwt,
"GOTRUE_API_HOST=0.0.0.0","GOTRUE_API_PORT=9999","GOTRUE_DISABLE_SIGNUP=false","GOTRUE_JWT_ADMIN_ROLES=service_role","GOTRUE_JWT_AUD=authenticated","GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated","GOTRUE_JWT_EXP=900","GOTRUE_EXTERNAL_EMAIL_ENABLED=true","GOTRUE_EXTERNAL_PHONE_ENABLED=false","GOTRUE_MAILER_AUTOCONFIRM=true"])
put("storage.env",["DB_INSTALL_ROLES=false","DB_MIGRATIONS_FREEZE_AT=","ANON_KEY="+key("anon"),"SERVICE_KEY="+key("service_role"),"PGRST_JWT_SECRET="+jwt,"FILE_SIZE_LIMIT=52428800","STORAGE_BACKEND=file","STORAGE_FILE_BACKEND_PATH=/mnt","TENANT_ID=stub","REGION=stub","GLOBAL_S3_BUCKET=stub","SERVER_HOST=0.0.0.0","SERVER_PORT=5000","ENABLE_MULTITENANT=false","ENABLE_IMAGE_TRANSFORMATION=false"])
(p/"db.pass").write_text(password)
(p/"service.key").write_text(key("service_role"))
PY
{
 printf '%s\n' "set -eu" "cat <<'FIXTURE_INIT_SQL' > /etc/postgresql.schema.sql"
 cat "$WORK/minimal-init.sql"
 printf '%s\n' 'FIXTURE_INIT_SQL' 'printf "%s\n" "$FIXTURE_ROOT_KEY" > /etc/postgresql-custom/pgsodium_root.key' "cat <<'FIXTURE_PG_CONF' >> /etc/postgresql/postgresql.conf" "cron.launch_active_jobs = off" "FIXTURE_PG_CONF"
 cat preload-filter.sh fixture-entrypoint-tail.sh
} > "$WORK/entrypoint.sh"
common=(--pull=never --network "$NETWORK" --dns 127.0.0.1 --label "$LABEL" --security-opt no-new-privileges:true)
assert_container(){
 docker container inspect "$1" | python3 -c '
import json,sys
c=json.load(sys.stdin)[0];net,label,phase=sys.argv[1:]
h=c["HostConfig"]
assert c["Config"]["Labels"].get("org.solapath.actual-closure")==label
assert not h["Privileged"] and not h.get("CapAdd") and not h.get("PortBindings") and not h["PublishAllPorts"]
assert h["NetworkMode"]==net and h["PidMode"]!="host" and h["IpcMode"]!="host"
assert "no-new-privileges:true" in h["SecurityOpt"] and all(m["Type"]=="volume" for m in c["Mounts"])
assert set(c["NetworkSettings"]["Networks"])=={net}
assert all(not v for v in (c["NetworkSettings"]["Ports"] or {}).values())
if phase=="running": assert c["State"]["Running"]
' "$NETWORK" "$GITHUB_RUN_ID" "$2"
}
route_guard(){ docker exec "$1" cat /proc/net/route | awk 'NR>1 && $2=="00000000" {bad=1} END {exit bad?1:0}'; docker exec "$1" cat /proc/net/ipv6_route | awk '$1=="00000000000000000000000000000000" && $2=="00" && $NF!="lo" {bad=1} END {exit bad?1:0}'; }
DB_ID=$(docker create "${common[@]}" --name "$DB" --env-file "$WORK/db.env" --mount "type=volume,source=$VOL,target=/var/lib/postgresql/data" --entrypoint /bin/sh "$PG_IMAGE" -c "$(cat "$WORK/entrypoint.sh")")
OWN+=("$DB_ID"); assert_container "$DB_ID" created; docker start "$DB_ID" >/dev/null; assert_container "$DB_ID" running; route_guard "$DB_ID"
ready=0
for i in $(seq 1 90); do if docker exec "$DB_ID" pg_isready -q -U postgres -h 127.0.0.1 -p 5432; then ready=1; break; fi; [[ "$(docker inspect -f '{{.State.Running}}' "$DB_ID")" == true ]] || break; sleep 2; done
[[ "$ready" == 1 ]] || { echo 'STOP PostgreSQL startup'; exit 1; }
psql_local(){ docker exec -i "$DB_ID" psql -w -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h /var/run/postgresql -U postgres -d postgres; }
[[ "$(printf '%s\n' "select current_database()='postgres' and inet_server_addr() is null and current_setting('server_version_num')::int/10000=17 and exists(select from pg_roles where rolname='supabase_auth_admin') and exists(select from pg_roles where rolname='supabase_storage_admin');" | psql_local)" == t ]]
echo 'PASS native PostgreSQL 17 socket identity and service roles'
egress_guard(){
 local phase=$1 rc=0
 psql_local <egress-admission.READ-ONLY.sql >"$WORK/egress-readback" 2>"$WORK/egress-error" || rc=$?
 # Readback constrained to literal booleans and known allowlisted extension names.
 grep -E '^(extension=(pg_cron|pg_net|http|postgres_fdw|dblink)|native_net_namespace_objects=(true|false)|native_cron_job=(true|false)|webhook_namespace=(true|false)|external_worker=(true|false)|outbound_preload=(true|false))$' "$WORK/egress-readback" || true
 if [[ "$rc" != 0 ]]; then echo "STOP no-egress admission phase=$phase"; return 1; fi
 [[ "$(grep -cxE '(native_net_namespace_objects|native_cron_job|webhook_namespace|external_worker|outbound_preload)=false' "$WORK/egress-readback")" == 5 ]]
 echo "PASS no-egress initial catalog and worker admission phase=$phase"
}
egress_guard pre_service_migrations
get_ip(){ docker inspect "$1" | python3 -c 'import sys,json,ipaddress;c=json.load(sys.stdin)[0];a=ipaddress.ip_address(c["NetworkSettings"]["Networks"][sys.argv[1]]["IPAddress"]);assert a.version==4 and a.is_private and not a.is_loopback;print(a)' "$NETWORK"; }
DB_IP=$(get_ip "$DB_ID"); DB_PASS=$(cat "$WORK/db.pass")
printf 'GOTRUE_DB_DATABASE_URL=postgresql://supabase_auth_admin:%s@%s:5432/postgres\n' "$DB_PASS" "$DB_IP" >> "$WORK/auth.env"
printf 'DATABASE_URL=postgresql://supabase_storage_admin:%s@%s:5432/postgres\n' "$DB_PASS" "$DB_IP" >> "$WORK/storage.env"; unset DB_PASS
migrate(){
 local name=$1 image=$2 envfile=$3 phase=$4 id rc; shift 4
 id=$(docker create "${common[@]}" --name "$name" --env-file "$envfile" "$image" "$@")
 OWN+=("$id"); assert_container "$id" created; docker start "$id" >/dev/null
 rc=$(timeout 150 docker wait "$id") || { echo "STOP $phase migration timeout"; return 1; }
 [[ "$rc" == 0 ]] || { echo "STOP $phase migration failure"; return 1; }
 echo "PASS $phase actual schema migration"
}
migrate "$STORAGE-migrate" "$STORAGE_IMAGE" "$WORK/storage.env" Storage node dist/scripts/migrate-call.js
migrate "$AUTH-migrate" "$AUTH_IMAGE" "$WORK/auth.env" Auth gotrue migrate
[[ "$(printf '%s\n' "select to_regclass('auth.users') is not null and to_regclass('auth.sessions') is not null and to_regclass('storage.objects') is not null and to_regclass('cron.job') is null and not exists(select from auth.users) and not exists(select from storage.objects);" | psql_local)" == t ]]
echo 'PASS actual Auth and Storage schema empty, no cron'
egress_guard post_service_migrations
# Source-shaped replay on the real locally migrated Auth/Storage schemas.
# The dedicated container has no default route and no published port. No target
# project references, source credentials, production migration or live provider.
source owner-admission.sh
if ! psql_source <platform-standins.sql >"$WORK/source.log" 2>&1; then echo "STOP inert platform admission SQLSTATE=$(sqlstate "$WORK/source.log")"; exit 1; fi
if [[ "$(printf '%s\n' "SELECT to_regclass('vault.secrets') IS NULL;" | psql_source)" == t ]]; then
 if ! psql_source <vault-standin.sql >"$WORK/source.log" 2>&1; then echo "STOP inert vault creation SQLSTATE=$(sqlstate "$WORK/source.log")"; exit 1; fi
fi
mkdir "$WORK/source"
cat source-parts/part-* | base64 -d | tar -xz -C "$WORK/source"
( cd "$WORK/source"; test "$(find . -type f -name '*.sql' | wc -l)" = 126; sha256sum -c --quiet "$ROOT/SOURCE-SHA256SUMS" )
python3 split_source.py "$WORK/source" "$WORK/split"
count=0
while IFS= read -r f; do
 unit=$(basename "$f")
 case "$unit" in
   20261108150149_build134_sermon_transcripts_and_temp_audio.sql)
     apply_source supabase_storage_admin "$WORK/split/storage-bucket.sql" "$unit:bucket"
     apply_source postgres "$WORK/split/storage-app.sql" "$unit:app"
     apply_source supabase_storage_admin "$WORK/split/storage-policies.sql" "$unit:policies"
     check_query postgres source_storage_policies "SELECT count(*)=4 FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname IN ('select_own_transcription_temp_objects','insert_own_transcription_temp_objects','update_own_transcription_temp_objects','delete_own_transcription_temp_objects');"
     ;;
   20261205151257_communication_email_consent_unsubscribe_foundation.sql)
     apply_source postgres "$WORK/split/auth-before.sql" "$unit:before"
     auth_trigger "$unit"
     apply_source postgres "$WORK/split/auth-after.sql" "$unit:after"
     ;;
   *) apply_source postgres "$f" "$unit";;
 esac
 count=$((count+1))
 if [[ $((count%20)) = 0 ]]; then echo "SOURCE_REPLAY_PROGRESS $count/126"; fi
done < <(find "$WORK/source" -maxdepth 1 -type f -name '*.sql' | sort)
[[ "$count" = 126 ]]
# Permit the synthetic fixture definer to access only the exact source rows it tests.
printf '%s\n' "GRANT USAGE ON SCHEMA private TO postgres; GRANT SELECT,INSERT,UPDATE,DELETE ON public.profiles,public.sermon_notes,private.welcome_email_jobs TO postgres; SELECT count(*) FROM pg_tables WHERE schemaname IN ('public','private');" | psql_source >"$WORK/source-rows.log"
[[ "$(printf '%s\n' "SELECT NOT EXISTS(SELECT FROM cron.job WHERE active) AND to_regclass('private.welcome_email_jobs') IS NOT NULL AND to_regclass('public.sermon_notes') IS NOT NULL AND NOT EXISTS(SELECT FROM auth.users) AND NOT EXISTS(SELECT FROM storage.objects);" | psql_source)" == t ]]
[[ "$(printf '%s\n' "SELECT NOT EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_cron','pg_net','http','postgres_fdw','dblink')) AND NOT EXISTS(SELECT FROM pg_stat_activity WHERE backend_type ~* '(pg_net|pg_cron|net worker|cron scheduler)') AND to_regclass('net.http_request_queue') IS NULL AND to_regclass('net._http_response') IS NULL AND NOT EXISTS(SELECT FROM cron.job WHERE active);" | psql_source)" == t ]]
echo 'PASS no native outbound extension/worker/queue after source replay; fixture cron inactive'
echo 'PASS FULL_SOURCE_SCHEMA_REPLAY_ON_ACTUAL_AUTH_STORAGE_126 (sanitized source; not all private review overlays)' 
if ! psql_local <fixture.sql >"$WORK/fixture.log" 2>&1; then echo "STOP native synthetic control schema SQLSTATE=$(sqlstate "$WORK/fixture.log")"; exit 1; fi
if [[ "$added_ref" == 1 ]]; then
  echo "REVOKE REFERENCES(id) ON auth.users FROM postgres;" | psql_owner supabase_auth_admin >"$WORK/owner-op"
  check_query postgres restored_auth_fk_grant "SELECT NOT has_column_privilege(current_user,'auth.users','id','REFERENCES');"
fi
echo "PASS native synthetic control schema installed"
# Actual storage objects is owned by supabase_storage_admin, not postgres in
# this pinned image. Do not elevate postgres or any ordinary service role,
# and do not ALTER the already-enabled RLS setting. Verify owner first.
[[ "$(printf '%s\n' "SELECT r.rolname||':'||c.relrowsecurity::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_roles r ON r.oid=c.relowner WHERE n.nspname='storage' AND c.relname='objects';" | psql_local)" == supabase_storage_admin:true ]]
echo 'PASS verified actual Storage table owner and existing RLS'
docker exec -i "$DB_ID" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -w -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U supabase_storage_admin -d postgres' <storage-owner.TEST-ONLY.sql >/dev/null
echo 'PASS isolated test-only closure schema plus actual storage-owner policy/trigger installed'
AID=$(docker create "${common[@]}" --name "$AUTH" --env-file "$WORK/auth.env" "$AUTH_IMAGE"); OWN+=("$AID"); assert_container "$AID" created; docker start "$AID" >/dev/null; assert_container "$AID" running; route_guard "$AID"
SID=$(docker create "${common[@]}" --name "$STORAGE" --env-file "$WORK/storage.env" "$STORAGE_IMAGE"); OWN+=("$SID"); assert_container "$SID" created; docker start "$SID" >/dev/null; assert_container "$SID" running; route_guard "$SID"
AUTH_IP=$(get_ip "$AID")
# Independent native client uses the existing pinned DB image, but never
# starts a DB server, receives provider credentials, mounts DB data or publishes ports.
CID=$(docker create "${common[@]}" --name "$CLIENT" --entrypoint /bin/sh "$PG_IMAGE" -c 'exec sleep 900')
OWN+=("$CID"); assert_container "$CID" created; docker start "$CID" >/dev/null; assert_container "$CID" running; route_guard "$CID"
docker inspect "$DB_ID" "$CID" | python3 -c 'import sys,json; d,c=json.load(sys.stdin); assert not ({m["Source"] for m in d["Mounts"]}&{m["Source"] for m in c["Mounts"]}); assert not any(e.split("=",1)[0] in {"POSTGRES_PASSWORD","JWT_SECRET","FIXTURE_ROOT_KEY","SERVICE_KEY","ANON_KEY","GOTRUE_DB_DATABASE_URL","DATABASE_URL"} for e in c["Config"]["Env"])'
CLIENT_IP=$(get_ip "$CID")
[[ "$CLIENT_IP" != "$DB_IP" && "$CLIENT_IP" != "$AUTH_IP" ]]
docker network inspect "$NETWORK" | python3 -c 'import sys,json; n=json.load(sys.stdin)[0]; assert set(n["Containers"])==set(sys.argv[1:])' "$DB_ID" "$AID" "$SID" "$CID"
echo 'PASS separate isolated native client container network and no host ports/default route' 
docker cp client.mjs "$SID:/tmp/actual-closure-client.mjs"
echo 'PASS live service containment, internal-only endpoints, no default route'
[[ "$(docker exec "$SID" sh -c 'find /mnt -type f | wc -l' | tr -d ' ')" == 0 ]]
# Only manually generated local credentials and validated container IDs/IPv4.
node controller.mjs "$DB_ID" "$SID" "$AUTH_IP" "$WORK/service.key" "$CID" "$DB_IP" "$CLIENT_IP"
echo 'ACTUAL_LOCAL_PROVIDER_TRIAL_PASS'
