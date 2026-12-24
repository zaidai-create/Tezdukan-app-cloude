#!/bin/sh
# Warehouse Intelligence on an ordinary Mac (Apple chip) or Linux computer. In a terminal:  sh start.sh
# Everything goes into one folder. To remove it, delete that folder.
set -eu
FROM=${WI_FROM:-https://github.com/zaidai-create/Tezdukan-app-cloude/archive/refs/heads/claude/nifty-feynman-fhte9j.tar.gz}
UV_VERSION=0.11.32

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) UV_FILE=uv-aarch64-apple-darwin; HOME_DIR="$HOME/Library/Application Support/WarehouseIntelligence" ;;
  Linux-x86_64) UV_FILE=uv-x86_64-unknown-linux-gnu; HOME_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/warehouse-intelligence" ;;
  Linux-aarch64) UV_FILE=uv-aarch64-unknown-linux-gnu; HOME_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/warehouse-intelligence" ;;
  Darwin-*) echo "  A Mac with an Intel processor is not supported: some of the parts are no longer made for it."; exit 1 ;;
  *) echo "  This computer is not supported."; exit 1 ;;
esac
export UV_CACHE_DIR="$HOME_DIR/cache" UV_PYTHON_INSTALL_DIR="$HOME_DIR/python" UV_PROJECT_ENVIRONMENT="$HOME_DIR/programs"
UV="$HOME_DIR/tools/uv"

printf '\n  Warehouse Intelligence\n\n'
mkdir -p "$HOME_DIR/tools"
chmod 700 "$HOME_DIR"

get() { curl -fL --retry 5 --progress-bar -o "$2" "$1"; }

# --- the program itself: beside this file, or fetched once --------------------------------------------------
HERE=$(cd "$(dirname "$0")" 2>/dev/null && pwd || pwd)
APP="$HERE/server"
if [ ! -f "$APP/pyproject.toml" ]; then
  APP="$HOME_DIR/app/server"
  NEWER=y
  if [ -f "$APP/pyproject.toml" ]; then
    NEWER=n
    if [ -t 0 ]; then printf '  Look for a newer version first? [y/N] '; read -r NEWER || NEWER=n; fi
  fi
  case "$NEWER" in
    [yY]*)
      echo "  Getting the program, about 60 MB ..."
      if get "$FROM" "$HOME_DIR/app.tar.gz"; then
        rm -rf "$HOME_DIR/new"; mkdir "$HOME_DIR/new"
        tar -xzf "$HOME_DIR/app.tar.gz" -C "$HOME_DIR/new" --strip-components 1
        [ -f "$HOME_DIR/new/warehouse-intelligence/server/pyproject.toml" ] || { echo "  The file that came is not complete. Please start again."; exit 1; }
        rm -rf "$HOME_DIR/app"; mv "$HOME_DIR/new/warehouse-intelligence" "$HOME_DIR/app"; rm -rf "$HOME_DIR/new" "$HOME_DIR/app.tar.gz"
      elif [ -f "$APP/pyproject.toml" ]; then
        echo "  No newer version could be fetched. Going on with the one that is here."
      else
        echo "  The program could not be fetched. Is this computer connected to the internet?"; exit 1
      fi ;;
  esac
fi

# --- what it needs: fetched once, about 400 MB, and kept in the same folder -----------------------------------
if [ ! -x "$UV" ]; then
  echo "  Getting the installer of the Python parts ..."
  get "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/$UV_FILE.tar.gz" "$HOME_DIR/tools/uv.tar.gz"
  tar -xzf "$HOME_DIR/tools/uv.tar.gz" -C "$HOME_DIR/tools" --strip-components 1
  rm "$HOME_DIR/tools/uv.tar.gz"
fi
echo "  Preparing. The first time this fetches about 400 MB. After that it takes a moment."
"$UV" sync --quiet --project "$APP" --python 3.12 --frozen --no-dev --extra try || "$UV" sync --project "$APP" --python 3.12 --frozen --no-dev --extra try || {
  echo "  Something could not be fetched. Please start again: it goes on where it stopped."; exit 1; }
exec "$HOME_DIR/programs/bin/python" -P -m wi start "$@"
