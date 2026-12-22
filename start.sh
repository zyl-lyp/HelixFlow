#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
node admin.mjs check
exec node server.mjs
