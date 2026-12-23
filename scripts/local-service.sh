# Shared PID ownership checks for the local stack scripts.
local_service_pid() {
  local service="$1"
  local dir executable pidfile pid command actual_dir
  pidfile="$ROOT/pids/$service.pid"
  case "$service" in
    postgres) dir=data/pgdata; executable=postgres; pidfile="$ROOT/$dir/postmaster.pid" ;;
    redis) dir=data/redis; executable=redis-server ;;
    muse2api) dir=muse2api; executable=python ;;
    agents-bridge) dir=tapcanvas/apps/agents-cli; executable=node ;;
    tapcanvas-api|inprocess-worker|async-image-worker|workflow-runtime-worker)
      dir=tapcanvas/apps/hono-api; executable=node ;;
    tapcanvas-web) dir=tapcanvas/apps/web; executable=node ;;
    admin-web) dir=admin-web; executable=node ;;
    *) return 1 ;;
  esac

  [ -f "$pidfile" ] || return 1
  IFS= read -r pid < "$pidfile" || return 1
  [[ "$pid" =~ ^[1-9][0-9]+$ ]] || return 1
  command="$(ps -ww -p "$pid" -o comm=)" || return 1
  command="${command##*/}"
  case "$executable:$command" in
    python:python*|python:Python*|redis-server:redis-server*) ;;
    *) [ "$command" = "$executable" ] || return 1 ;;
  esac

  actual_dir="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
  if [[ "$actual_dir" == *\\x* ]]; then
    actual_dir="$(python3 -c 'import re, sys; raw = sys.argv[1].encode("utf-8"); decoded = re.sub(rb"\\x([0-9a-fA-F]{2})", lambda m: bytes([int(m.group(1), 16)]), raw); sys.stdout.write(decoded.decode("utf-8"))' "$actual_dir")"
  fi
  [ "$actual_dir" = "$ROOT/$dir" ] || return 1
  printf '%s\n' "$pid"
}
