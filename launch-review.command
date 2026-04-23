#!/bin/zsh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

PORT="$(
python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
)"

URL="http://127.0.0.1:${PORT}/"

echo "Serving review build from:"
echo "${SCRIPT_DIR}"
echo
echo "Open in browser:"
echo "${URL}"
echo
echo "Keep this window open while reviewing. Press Ctrl+C to stop the server."
echo

cd "${SCRIPT_DIR}"

python3 -m http.server "${PORT}" &
SERVER_PID=$!

sleep 1
open "${URL}"

cleanup() {
  kill "${SERVER_PID}" >/dev/null 2>&1 || true
}

trap cleanup EXIT INT TERM

wait "${SERVER_PID}"
