#!/bin/bash
# Installs Warehouse Intelligence on the computer that stays in the warehouse, or brings it up to date.
#
#     sudo bash deploy/install.sh                 install, or update when it is already there
#     sudo bash deploy/install.sh --no-training   without the parts for learning new carton shapes at night (saves about 1.5 GB)
#     sudo bash deploy/install.sh --remove        takes the programs away; the records stay
#
# For Ubuntu 24.04 (or Debian 13) on a 64-bit Intel or AMD computer. Three programs run as services under a
# user of their own, start by themselves after a power cut, and a copy of the records is made every night.
set -euo pipefail

NAME=warehouse-intelligence
PEOPLE=warehouse                 # the user the programs run as
HOME_DIR=/opt/$NAME              # programs
DATA=/var/lib/$NAME              # clips, bills, copies of the records
CONF=/etc/$NAME                  # settings
ENV=$CONF/wi.env                 # … of the programs
ADMIN=/etc/$NAME.admin           # … of the installer and the nightly copy. Outside $CONF, where the programs may write: root reads it
UV_VERSION=0.11.32
UNITS=(warehouse-web warehouse-watch warehouse-work)

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

TRAINING=yes
REMOVE=no
for word in "$@"; do
  case $word in
    --no-training) TRAINING=no ;;
    --remove) REMOVE=yes ;;
    *) stop "I do not know \"$word\"." ;;
  esac
done

[ "$(id -u)" = 0 ] || stop "please start it with sudo."
[ -d /run/systemd/system ] || stop "this computer does not use systemd. Use the start file instead: start.sh"

if [ $REMOVE = yes ]; then
  systemctl disable --now "${UNITS[@]}" warehouse-backup.timer 2>/dev/null || true
  rm -f /etc/systemd/system/warehouse-{web,watch,work,backup}.service /etc/systemd/system/warehouse-backup.timer /etc/tmpfiles.d/$NAME.conf /usr/local/bin/wi
  systemctl daemon-reload
  rm -rf "$HOME_DIR"
  say "The programs are gone. The records are still in the database \"warehouse\", in $DATA and in $CONF."
  exit 0
fi

. /etc/os-release
[ "$(uname -m)" = x86_64 ] || stop "it needs a 64-bit Intel or AMD computer. This one is $(uname -m)."
case "$ID-${VERSION_ID%%.*}" in ubuntu-2[4-9] | debian-1[3-9]) ;; *) stop "it is made for Ubuntu 24.04 or Debian 13. This is $PRETTY_NAME." ;; esac
FROM=$(cd "$(dirname "$0")/.." && pwd)
[ -f "$FROM/server/pyproject.toml" ] && [ -f "$FROM/web/dist/index.html" ] || stop "the program is not complete. Please download all of it again."
AGAIN=no
[ -f "$ENV" ] && AGAIN=yes

# --- what comes from the system -----------------------------------------------------------------------------
say "1/6  Database and video tools"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq postgresql ffmpeg curl ca-certificates > /dev/null
# Only needed, and only there, for Intel graphics.
if [ -e /dev/dri/renderD128 ]; then apt-get install -y -qq intel-opencl-icd > /dev/null || echo "  The graphics unit stays unused. That is fine."; fi
systemctl enable --now postgresql > /dev/null 2>&1
PG_PORT=$(runuser -u postgres -- psql -XAtc 'show port') || stop "the database did not start. Look with: journalctl -u postgresql"
id "$PEOPLE" > /dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin "$PEOPLE"
for group in video render; do getent group $group > /dev/null && usermod -aG $group "$PEOPLE"; done
install -d -o "$PEOPLE" -g "$PEOPLE" -m 700 "$DATA" "$CONF"

# --- the program itself. The one before it stays beside it, in case something goes wrong --------------------
say "2/6  Programs (the first time this fetches a few hundred MB)"
install -d -m 755 "$HOME_DIR" "$HOME_DIR/tools"
if [ ! -x "$HOME_DIR/tools/uv" ] || [ "$("$HOME_DIR/tools/uv" --version | cut -d' ' -f2)" != $UV_VERSION ]; then
  curl -fsSL --retry 5 -o "$HOME_DIR/tools/uv.tar.gz" "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz"
  tar -xzf "$HOME_DIR/tools/uv.tar.gz" -C "$HOME_DIR/tools" --strip-components 1 --no-same-owner
  rm "$HOME_DIR/tools/uv.tar.gz"
fi
rm -rf "$HOME_DIR/app.new"
install -d -m 755 "$HOME_DIR/app.new/web"
cp -r "$FROM/server" "$HOME_DIR/app.new/server"
cp -r "$FROM/web/dist" "$HOME_DIR/app.new/web/dist"
rm -rf "$HOME_DIR/app.new/server/.venv" "$HOME_DIR/app.new/server/tests"
chmod -R u=rwX,go=rX "$HOME_DIR/app.new"
EXTRA=(--extra cloud)
[ $TRAINING = yes ] && EXTRA+=(--extra train)
# A set of parts for each version: the running programs keep theirs until the new one is complete.
VERSION=$(date +%Y%m%d%H%M%S)
UV_CACHE_DIR=$HOME_DIR/cache UV_PYTHON_INSTALL_DIR=$HOME_DIR/python UV_PYTHON_PREFERENCE=only-managed UV_PROJECT_ENVIRONMENT=$HOME_DIR/parts-$VERSION \
  "$HOME_DIR/tools/uv" sync --quiet --project "$HOME_DIR/app.new/server" --python 3.12 --frozen --no-dev --no-editable --no-install-project "${EXTRA[@]}"
"$HOME_DIR/parts-$VERSION/bin/python" -m compileall -q "$HOME_DIR/app.new/server/wi" "$HOME_DIR/parts-$VERSION/lib" > /dev/null || true

# --- settings: made once, never overwritten -------------------------------------------------------------------
say "3/6  Settings"
secret() { tr -dc 'A-Za-z0-9' < /dev/urandom | head -c "$1" || true; }
if [ $AGAIN = no ]; then
  A=$(secret 32) B=$(secret 32) C=$(secret 32)
  # The installer's own user in the database may make databases and users, and nothing beyond that.
  runuser -u postgres -- psql -XAtq -v ON_ERROR_STOP=1 -v word="$A" > /dev/null <<'SQL'
select 'create role wi_owner login createdb createrole' where not exists (select from pg_roles where rolname = 'wi_owner') \gexec
alter role wi_owner password :'word';
SQL
  # Roles left over from an earlier installation belong to the new owner again.
  for role in wi_app wi_worker; do
    runuser -u postgres -- psql -XAtqc "select format('grant %I to wi_owner with admin option', rolname) from pg_roles where rolname = '$role'" | runuser -u postgres -- psql -XAtq
  done
  umask 077
  echo "WI_ADMIN_DB='postgresql://wi_owner:$A@127.0.0.1:$PG_PORT/warehouse'" > "$ADMIN"
  CODE=$(secret 8 | tr 'a-z' 'A-Z' | tr 'O0I1' 'X8K7')
  cat > "$ENV" <<SETTINGS
WI_APP_DB='postgresql://wi_app:$B@127.0.0.1:$PG_PORT/warehouse'
WI_WORKER_DB='postgresql://wi_worker:$C@127.0.0.1:$PG_PORT/warehouse'
WI_DATA='$DATA'
WI_MEMORY='/dev/shm/$NAME'
WI_HOST='127.0.0.1'
WI_PORT='8080'
WI_SAFE_PORT='8443'
WI_CERT='$CONF/lock.pem'
WI_OUTSIDE_PORT='8081'
WI_SETUP_CODE='$CODE'
SETTINGS
  chown "$PEOPLE:$PEOPLE" "$ENV"
  umask 022
fi
# `wi` for the person at this computer: with the rights of the installer for the database, but as the programs' own user.
cat > /usr/local/bin/wi <<WI
#!/bin/bash
[ "\$(id -u)" = 0 ] || exec sudo "\$0" "\$@"
set -a; . $ADMIN; set +a
export WI_ENV_FILE=$ENV HOME=$DATA PYTHONPATH=$HOME_DIR/app/server
cd $DATA && exec setpriv --reuid $PEOPLE --regid $PEOPLE --init-groups -- $HOME_DIR/parts/bin/python -P -m wi "\$@"
WI
chmod 755 /usr/local/bin/wi

# --- change over ----------------------------------------------------------------------------------------------
say "4/6  Records"
if [ $AGAIN = yes ] && [ -d "$HOME_DIR/app" ]; then
  wi backup || stop "no copy of the records could be made, so nothing was changed."
fi
systemctl stop "${UNITS[@]}" 2> /dev/null || true
BEFORE=$(readlink "$HOME_DIR/parts" 2> /dev/null || true)
rm -rf "$HOME_DIR/app.old"
[ -d "$HOME_DIR/app" ] && mv "$HOME_DIR/app" "$HOME_DIR/app.old"
mv "$HOME_DIR/app.new" "$HOME_DIR/app"
ln -sfn "$HOME_DIR/parts-$VERSION" "$HOME_DIR/parts"
for old in "$HOME_DIR"/parts-*; do
  case $old in "$HOME_DIR/parts-$VERSION" | "$BEFORE") ;; *) rm -rf "$old" ;; esac
done
echo "d /dev/shm/$NAME 0700 $PEOPLE $PEOPLE -" > /etc/tmpfiles.d/$NAME.conf
systemd-tmpfiles --create /etc/tmpfiles.d/$NAME.conf
wi migrate
if [ $AGAIN = no ]; then wi keys >> "$ENV"; fi

say "5/6  Picture model and speed"
[ -f "$DATA/embed/model.onnx" ] || wi fetch
grep -q '^WI_BACKEND=' "$ENV" || wi bench

# --- services ---------------------------------------------------------------------------------------------------
say "6/6  Services"
unit() { # name, what it is, command, more lines
  cat > "/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=Warehouse Intelligence: $2
After=network-online.target postgresql.service
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=$PEOPLE
Environment=WI_ENV_FILE=$ENV HOME=$DATA PYTHONPATH=$HOME_DIR/app/server
WorkingDirectory=$DATA
ExecStart=$HOME_DIR/parts/bin/python -P -m wi $3
$4
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$DATA $CONF /dev/shm/$NAME
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
LockPersonality=yes
CapabilityBoundingSet=
UNIT
}
STAY=$'Restart=always\nRestartSec=3\nTimeoutStopSec=30'
unit warehouse-web "screens" serve "$STAY"
unit warehouse-watch "cameras" watch "$STAY"$'\nNice=5'
unit warehouse-work "matching, bills and learning" work "$STAY"$'\nNice=10'
unit warehouse-backup "copy of the records" backup $'Type=oneshot\n'"EnvironmentFile=$ADMIN"$'\nNice=15'
for u in "${UNITS[@]}"; do printf '\n[Install]\nWantedBy=multi-user.target\n' >> "/etc/systemd/system/$u.service"; done
cat > /etc/systemd/system/warehouse-backup.timer <<'TIMER'
[Unit]
Description=Warehouse Intelligence: a copy of the records every night

[Timer]
OnCalendar=*-*-* 03:20
RandomizedDelaySec=20min
Persistent=true

[Install]
WantedBy=timers.target
TIMER
systemctl daemon-reload
systemctl enable --quiet "${UNITS[@]}" warehouse-backup.timer
systemctl restart "${UNITS[@]}" warehouse-backup.timer

for _ in $(seq 60); do curl -fs -o /dev/null http://127.0.0.1:8080/api/door && break; sleep 1; done
if ! curl -fs -o /dev/null http://127.0.0.1:8080/api/door; then
  journalctl -u warehouse-web -n 30 --no-pager || true
  stop "the screens did not come up. The lines above say why. The version before is in $HOME_DIR/app.old"
fi
ADDRESS=$(hostname -I | tr ' ' '\n' | grep -m1 -E '^(10|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.' || hostname -I | cut -d' ' -f1)
say "Ready."
if [ $AGAIN = yes ]; then
  echo "It was brought up to date. The records are as before."
else
  CODE=$(sed -n "s/^WI_SETUP_CODE='\(.*\)'/\1/p" "$ENV")
  cat <<END
On this computer:      http://localhost:8080
On a phone, same Wi-Fi: https://$ADDRESS:8443
  The phone says that it does not know this computer. Press "Advanced", then "Proceed".

The first person who opens it becomes the owner. Setup code:  $CODE

Next: in the app, Cameras, Connect a camera, CCTV recorder.
Is everything all right?  sudo wi doctor
END
fi
