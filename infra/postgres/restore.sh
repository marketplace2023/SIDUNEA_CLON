set -euo pipefail
umask 077
cd /archive
point=$1
if [ "$point" = latest ]; then
  point=$(ls -1 points | LC_ALL=C sort | tail -1)
fi
[[ $point =~ ^[0-9]{8}T[0-9]{15}Z$ ]]
read -r base < "points/$point"
[[ $base =~ ^[0-9]{8}T[0-9]{15}Z$ ]]
data=$PGDATA
mkdir -p "$data"
test -z "$(ls -A "$data")"
chmod 700 "$data"
pg_verifybackup "base/$base"
cp -a "base/$base/." "$data/"
cp "$data/postgresql.auto.conf" /tmp/original.conf
cat >> "$data/postgresql.auto.conf" <<EOF

restore_command = 'cp /archive/wal/%f %p'
recovery_target_name = 'agd_$point'
recovery_target_action = 'promote'
EOF
touch "$data/recovery.signal"
trap 'tail -30 /tmp/server.log >&2' ERR
pg_ctl -D "$data" -l /tmp/server.log -o "-c listen_addresses='' -c unix_socket_directories=/tmp -c archive_mode=off" -w -t 14400 start
sql() { psql -XqAt -v ON_ERROR_STOP=1 -h /tmp -U postgres -d agd "$@"; }
until [ "$(sql -c 'select pg_is_in_recovery()')" = f ]; do
  pg_ctl -D "$data" status >/dev/null
  sleep 1
done
# Abort on invalid references before accessing the read-only mirror.
count=$(sql <<'SQL'
create temp view refs as
select storage_ref ref,sha256 digest,size_bytes bytes from docs.document_versions
union all select pdf_ref,pdf_sha256,null from agd.reception_acts where pdf_ref is not null;
do $$
declare r record; content bytea;
begin
  for r in select * from refs loop
    if r.ref !~ '^(cuarentena/|originales/[0-9]{4}/[0-9]{2}/[a-f0-9]{64}-)[a-f0-9-]{36}$' then
      raise exception 'Invalid document path';
    end if;
    content := pg_read_binary_file('/documents/' || r.ref,0,26214401);
    if length(content)>26214400 or length(content)<>r.bytes or encode(sha256(content),'hex') is distinct from r.digest then
      raise exception 'Document checksum or length mismatch: %', r.ref;
    end if;
  end loop;
end $$;
select count(*) from refs;
SQL
)
pg_ctl -D "$data" -m fast -w stop
cp /tmp/original.conf "$data/postgresql.auto.conf"
echo "verified $point $base $count"
