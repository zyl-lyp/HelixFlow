#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
node admin.mjs check
if [ ! -x ./node_modules/.bin/dsh ]; then
  echo '请在插件目录先执行 npm install --no-save --no-audit --no-fund @deepseek-ai/dsh@0.3.0-rc.4 @deepseek-ai/dsh-tools@0.3.0-rc.4'
  exit 1
fi
node patch.mjs
exec ./node_modules/.bin/dsh web --patch "$PWD/cordis.yml" --no-open "$@"
