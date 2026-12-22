set -euo pipefail
umask 077
cd /archive
sql() { psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d agd -c "$1"; }
test "$(sql 'show archive_mode')" = on
cluster=$(sql 'select system_identifier from pg_control_system()')
id=$(date -u +%Y%m%dT%H%M%S%NZ)
if [ "$1" = base ]; then
  pg_basebackup --checkpoint=fast -U postgres -D "base/$id" -X stream --manifest-checksums=SHA256
  pg_verifybackup "base/$id"
  echo "$cluster $id" > "base/current.$id"
  mv "base/current.$id" base/current
fi
read -r owner base < base/current
test "$owner" = "$cluster"
id=$(date -u +%Y%m%dT%H%M%S%NZ)
wal=$(sql "select pg_walfile_name(pg_create_restore_point('agd_$id'))")
sql 'select pg_switch_wal()' >/dev/null
for i in {1..120}; do
  if [ -s "wal/$wal" ]; then
    echo "$base" > "points/.$id"
    mv "points/.$id" "points/$id"
    sync -f points
    echo "base=$base point=$id wal=$wal"
    exit 0
  fi
  sleep 1
done
echo "WAL archive timeout: $wal" >&2
exit 1
