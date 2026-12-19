#!/usr/bin/env bash
# windows-xp-web 启动脚本：先生成静态站点，再启动本地静态预览
set -e
cd "$(dirname "$0")"
export PORT="${PORT:-5180}"
node tools/build-static.js
echo "打开 http://localhost:${PORT}"
exec node tools/serve-static.js