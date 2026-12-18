# SSH into a guest with a per-run key. Adapters set SSH_TARGET (user@host) and
# get SSH_PUBLIC_KEY into the guest's authorized_keys however their VM allows.

FORWARD_PIDS=()

vm_requirements() {
  reject_option --env "$SMOKE_ENV"
  reject_option --expect-build "$SMOKE_EXPECT_BUILD"
  require ssh scp
}

ssh_init() {
  SSH_KEY="$RUN_DIR/id_ed25519"
  ssh-keygen -q -t ed25519 -N '' -C simplenote-smoke -f "$SSH_KEY"
  SSH_PUBLIC_KEY=$(cat "$SSH_KEY.pub")
  SSH_OPTS=(
    -i "$SSH_KEY"
    -o IdentitiesOnly=yes
    -o StrictHostKeyChecking=no
    -o UserKnownHostsFile=/dev/null
    -o LogLevel=ERROR
    -o ConnectTimeout=10
    # A shared connection from the user's ssh config would carry a second
    # tunnel over the first, and its ssh would exit as if the tunnel failed.
    -o ControlMaster=no
    -o ControlPath=none
  )
}

vm_ssh() {
  ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "$@"
}

vm_scp_to() {
  scp -q "${SSH_OPTS[@]}" "$1" "$SSH_TARGET:$2"
}

vm_scp_from() {
  scp -q "${SSH_OPTS[@]}" "$SSH_TARGET:$1" "$2"
}

wait_for_ssh() {
  local deadline=$((SECONDS + ${1:-180}))
  # `exit 0`, not `true`: Windows guests answer in PowerShell.
  until vm_ssh 'exit 0' 2>/dev/null; do
    ((SECONDS < deadline)) || { echo "SSH to $SSH_TARGET never came up" >&2; return 1; }
    sleep 3
  done
}

# A tunnel that fails to bind must stop the run: anything already listening on
# that port, such as another app's DevTools, would otherwise be tested instead.
start_tunnel() {
  ssh "${SSH_OPTS[@]}" -N -o ExitOnForwardFailure=yes "$@" "$SSH_TARGET" &
  local pid=$!
  sleep 3
  kill -0 "$pid" 2>/dev/null || { echo "SSH tunnel $* failed" >&2; return 1; }
  FORWARD_PIDS+=("$pid")
}

# Makes a guest loopback port reachable on a host loopback port.
vm_forward() {
  local host_port=$1 guest_port=$2
  start_tunnel -L "127.0.0.1:$host_port:127.0.0.1:$guest_port"
}

# Makes a proxy on the host's loopback reachable on the guest's loopback.
vm_reverse_forward() {
  local port=$1
  start_tunnel -R "127.0.0.1:$port:127.0.0.1:$port"
}

vm_forward_stop() {
  ((${#FORWARD_PIDS[@]})) && kill "${FORWARD_PIDS[@]}" 2>/dev/null
  FORWARD_PIDS=()
}

# For guests where instance <name> logs to /tmp/simplenote-<name>.log.
vm_collect_logs() {
  local name
  [[ -n "${SSH_TARGET:-}" ]] || return 0
  for name in "$@"; do
    vm_scp_from "/tmp/simplenote-$name.log" "$OUT_DIR/app-$name.log" || true
  done
}
