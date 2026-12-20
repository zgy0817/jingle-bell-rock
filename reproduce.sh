#!/usr/bin/env bash
# Jingle Bell Rock · Linux / Windows Git Bash
# bash reproduce.sh [--midi-only | --fast-mix]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/src"
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    export JBR_NO_PAUSE=1
    cd ..
    exec cmd.exe //d //c reproduce.cmd "$@"
    ;;
esac
if ! command -v node >/dev/null 2>&1; then
  echo "请先安装 Node.js 18 或以上。" >&2
  exit 1
fi

# The MIDI-only mode needs Node.js alone.
if [ "${1:-}" != "--midi-only" ] && [ "${1:-}" != "--fast-mix" ] && [ "$(uname -s)" = "Linux" ] && ! command -v sfizz_render >/dev/null 2>&1 && [ ! -f "assets/bin/sfizz_render" ]; then
  echo "[Setup] Linux 环境未检测到 sfizz_render，尝试通过系统包管理器自动安装..."
  SUDO=""
  if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  fi
  if command -v apt-get >/dev/null 2>&1; then
    ($SUDO apt-get update && $SUDO apt-get install -y sfizz) || true
  elif command -v dnf >/dev/null 2>&1; then
    $SUDO dnf install -y sfizz || true
  elif command -v pacman >/dev/null 2>&1; then
    $SUDO pacman -S --noconfirm sfizz || true
  fi
  if ! command -v sfizz_render >/dev/null 2>&1; then
    echo "[ERROR] 未能自动安装 sfizz_render。请手动安装 sfizz 后重跑: bash reproduce.sh" >&2
    exit 1
  fi
fi

exec node scripts/reproduce.mjs "$@"
