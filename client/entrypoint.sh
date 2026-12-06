#!/bin/bash
set -euo pipefail

angular_pid=''
react_pid=''
cleanup() {
  trap - EXIT
  for pid in "$angular_pid" "$react_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 0' TERM INT

# Both development servers share this container; production uses only nginx.
node node_modules/@angular/cli/bin/ng.js serve \
  --configuration="${NODE_ENV:-localnginx}" --host 0.0.0.0 --poll 1000 &
angular_pid=$!
(
  cd /user/src/client-react
  exec node node_modules/vite/bin/vite.js --host 0.0.0.0
) &
react_pid=$!

# Stop the other server too if either one exits.
set +e
wait -n "$angular_pid" "$react_pid"
status=$?
exit "$status"
