#!/bin/sh
set -e
if [ -n "${XDG_RUNTIME_DIR:-}" ]; then
  export TMPDIR="${XDG_RUNTIME_DIR}/app/${FLATPAK_ID:-com.deepseek.harness}"
  mkdir -p "$TMPDIR"
fi

if [ "${1:-}" = "--cli" ]; then
  shift
  exec /app/lib/deepseek-harness/resources/runtime/cli/bin/dsh "$@"
fi

exec zypak-wrapper /app/lib/deepseek-harness/deepseek-harness "$@"
