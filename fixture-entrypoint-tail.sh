# Appended to the generated shell script inside the disposable database container.
# Do not reconfigure an existing database. The custom PG config is image-local.
raw_preload=''
if [ "$(id -u)" = 0 ]; then
  if command -v gosu >/dev/null 2>&1; then
    raw_preload=$(gosu postgres postgres -D /etc/postgresql -C shared_preload_libraries 2>/dev/null) || { echo 'STOP fixture preload discovery'; exit 1; }
  elif command -v runuser >/dev/null 2>&1; then
    raw_preload=$(runuser -u postgres -- postgres -D /etc/postgresql -C shared_preload_libraries 2>/dev/null) || { echo 'STOP fixture preload discovery'; exit 1; }
  else echo 'STOP fixture preload discovery no existing postgres OS identity switch'; exit 1; fi
else
  [ "$(id -un)" = postgres ] || { echo 'STOP fixture OS identity'; exit 1; }
  raw_preload=$(postgres -D /etc/postgresql -C shared_preload_libraries 2>/dev/null) || { echo 'STOP fixture preload discovery'; exit 1; }
fi
safe_preload=$(printf '%s\n' "$raw_preload" | fixture_preload_filter) || { echo 'STOP fixture preload unrecognized or unexpected outbound library'; exit 1; }
# No dropping extensions, no SQL role change; only omit optional network/scheduler
# worker preloads for a brand-new isolated Auth/Storage-only cluster.
printf '%s\n' "shared_preload_libraries = '$safe_preload'" >> /etc/postgresql/postgresql.conf
exec docker-entrypoint.sh postgres -D /etc/postgresql -c "shared_preload_libraries=$safe_preload"
