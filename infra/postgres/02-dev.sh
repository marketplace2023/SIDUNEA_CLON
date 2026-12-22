#!/usr/bin/env bash
set -euo pipefail

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 <<'SQL'
\getenv owner_password AGD_OWNER_PASSWORD
\getenv api_password AGD_API_PASSWORD
\getenv worker_password AGD_WORKER_PASSWORD
ALTER ROLE agd_owner PASSWORD :'owner_password';
ALTER ROLE agd_api PASSWORD :'api_password';
ALTER ROLE agd_worker PASSWORD :'worker_password';
ALTER DATABASE agd OWNER TO agd_owner;
SQL
