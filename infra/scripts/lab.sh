#!/bin/bash
# Laboratorio: el backend completo, aislado de producción.
# Base nexe_test, Redis propio y puertos 18xxx. Sin claves de Twitch, Kick, correo ni R2.
#
#   lab.sh redis   solo Redis (lo que necesitan las pruebas de Rust)
#   lab.sh start   Redis + servicios en Go + nexe-api delante (13037)
#   lab.sh start go   igual, pero los avisos los crea Go: solo para grabar el contrato
#   lab.sh stop
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUN="${NEXE_LAB_DIR:-$ROOT/target/lab}"
mkdir -p "$RUN/uploads" "$RUN/bin"
[ -f "$ROOT/.dev/rust.env" ] && { set -a; . "$ROOT/.dev/rust.env"; set +a; }
: "${NEXE_TEST_DB_URL:?falta NEXE_TEST_DB_URL}"
case "$NEXE_TEST_DB_URL" in */nexe_test|*/nexe_test\?*) ;; *) echo "NEXE_TEST_DB_URL debe apuntar a nexe_test"; exit 1;; esac

# Solo cierra lo que este script abrió: guarda el número de proceso y comprueba que sea el mismo programa.
launch() { # nombre, carpeta, programa...
  local name=$1 dir=$2; shift 2
  (cd "$dir" && exec setsid "$@" >"$RUN/$name.log" 2>&1 </dev/null) &
  echo "$! $(basename "$1")" > "$RUN/$name.pid"
}
wait_http() { for _ in $(seq 50); do curl -sf -m 1 "$1" >/dev/null && return; sleep 0.1; done; echo "no responde: $1"; return 1; }

start_redis() {
  redis-cli -p 16379 ping >/dev/null 2>&1 && return
  launch redis "$RUN" redis-server --port 16379 --bind 127.0.0.1 --save '' --appendonly no
  for _ in $(seq 50); do redis-cli -p 16379 ping >/dev/null 2>&1 && return; sleep 0.1; done
  echo "Redis no arrancó"; return 1
}

stop() {
  local f pid prog
  for f in "$RUN"/*.pid; do
    [ -e "$f" ] || continue
    read -r pid prog < "$f"
    if [ "$(cat "/proc/$pid/comm" 2>/dev/null)" = "${prog:0:15}" ]; then
      kill "$pid"
      for _ in $(seq 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
    fi
    rm -f "$f"
  done
}

start() {
  start_redis
  export NEXE_ENV=lab NEXE_DB_URL="$NEXE_TEST_DB_URL?sslmode=disable" NEXE_REDIS_URL=redis://127.0.0.1:16379/0
  export NEXE_JWT_SECRET=lab-secret-lab-secret-lab-secret-lab
  export NEXE_GATEWAY_PORT=18090 NEXE_GUILDS_PORT=18082 NEXE_MESSAGING_PORT=18083
  export NEXE_PRESENCE_PORT=18084 NEXE_VOICE_PORT=18085 NEXE_NOTIFICATIONS_PORT=18086
  export NEXE_GATEWAY_URL=http://127.0.0.1:18090 NEXE_GUILDS_URL=http://127.0.0.1:18082
  export NEXE_MESSAGING_URL=http://127.0.0.1:18083 NEXE_PRESENCE_URL=http://127.0.0.1:18084
  export NEXE_VOICE_URL=http://127.0.0.1:18085 NEXE_NOTIFICATIONS_URL=http://127.0.0.1:18086
  export NEXE_BASE_URL=http://127.0.0.1:13037 NEXE_UPLOAD_PATH="$RUN/uploads" NEXE_UPLOAD_URL=http://127.0.0.1:13037/lab-uploads
  export NEXE_LIVEKIT_HOST=http://127.0.0.1:1 NEXE_LIVEKIT_API_KEY=lab NEXE_LIVEKIT_API_SECRET=lab-secret-lab-secret-lab-secret-lab
  export NEXE_GUILDS_GRPC_ADDR=127.0.0.1:19082
  export NEXE_API_BIND=127.0.0.1:13037 NEXE_LEGACY_URL=http://127.0.0.1:18090
  export NEXE_TWITCH_EVENTSUB_SECRET=laboratorio
  unset NEXE_SENTRY_DSN RESEND_API_KEY
  # Se compilan desde el código: los de producción pueden ser más viejos.
  # Los avisos los crea un solo proceso; si no, llegarían dos veces.
  local s services="guilds messaging presence voice gateway"
  if [ "${1:-}" = go ]; then
    services="notifications $services"; export NEXE_NOTIFICATIONS_WORKER=false
  else
    export NEXE_NOTIFICATIONS_URL=http://127.0.0.1:13037 NEXE_NOTIFICATIONS_WORKER=true
  fi
  for s in $services; do
    (cd "$ROOT/services/$s" && PATH="$PATH:/snap/bin" go build -o "$RUN/bin/$s" ./cmd/main.go)
  done
  for s in $services; do
    # Desde una carpeta vacía: así no intentan aplicar sus migraciones.
    mkdir -p "$RUN/$s"; launch "$s" "$RUN/$s" "$RUN/bin/$s"
  done
  for s in 18082 18083 18084 18085 18090; do wait_http "http://127.0.0.1:$s/health"; done
  launch nexe-api "$RUN" "${NEXE_API_BIN:-$ROOT/target/debug/nexe-api}"
  wait_http http://127.0.0.1:13037/health
  echo "laboratorio listo: Go en 18090, nexe-api en 13037"
}

case "${1:-}" in
  redis) start_redis ;;
  start) stop; start "${2:-}" ;;
  stop) stop ;;
  *) echo "uso: lab.sh redis|start [go]|stop"; exit 1 ;;
esac
