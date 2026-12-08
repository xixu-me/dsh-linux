#!/bin/sh
set -e

if [ -f /opt/deepseek-harness/chrome-sandbox ]; then
  chown root:root /opt/deepseek-harness/chrome-sandbox || true
  chmod 4755 /opt/deepseek-harness/chrome-sandbox || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
