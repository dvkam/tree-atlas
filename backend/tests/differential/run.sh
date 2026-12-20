#!/usr/bin/env bash
# Imports cities into PostgreSQL, starts the API, compares it with the static engine
# (diff.ts) and every stored record with the release files (records.ts), then stops the API.
#
#   DATABASE_URL=postgres://user@127.0.0.1:5432/db backend/tests/differential/run.sh porto frankfurt
#
# Run from anywhere after `cargo build --release` (in backend/) and `pnpm install`.
# Environment: DATA (default public/data), PORT (default 18080), BIN (default backend/target/release).
# A city may name an archived release (porto:porto-ac49bc8ef867a843); archives are then imported.
set -euo pipefail
cd "$(dirname "$0")/../../.."
: "${DATABASE_URL:?set DATABASE_URL to a database the importer may write}"
DATA=${DATA:-public/data}
PORT=${PORT:-18080}
BIN=${BIN:-backend/target/release}
if [ "$#" -eq 0 ]; then
  echo "usage: $0 city[:release] ..." >&2
  exit 2
fi

import_args=(--init-schema --data-dir "$DATA")
for city in "$@"; do
  import_args+=(--dataset "${city%%:*}")
  [[ "$city" == *:* ]] && import_args+=(--include-archived)
done
"$BIN/tree-atlas-import" "${import_args[@]}"

log=$(mktemp)
BIND_ADDR="127.0.0.1:$PORT" "$BIN/tree-atlas-server" >"$log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
for _ in $(seq 100); do
  if "$BIN/tree-atlas-server" --healthcheck --bind-addr "127.0.0.1:$PORT"; then break; fi
  if ! kill -0 "$server" 2>/dev/null; then
    cat "$log" >&2
    exit 1
  fi
  sleep 0.1
done

status=0
node backend/tests/differential/diff.ts --api "http://127.0.0.1:$PORT" --data "$DATA" "$@" || status=1
node backend/tests/differential/records.ts --database-url "$DATABASE_URL" --data "$DATA" "$@" || status=1
if [ "$status" -ne 0 ]; then
  echo "--- server log ---" >&2
  tail -n 50 "$log" >&2
fi
exit "$status"
