#!/usr/bin/env bash
# 千音爱听 Web 版启动脚本
set -e
cd "$(dirname "$0")"
export PORT="${PORT:-5180}"
echo "打开 http://localhost:${PORT}"
exec node server/index.js
