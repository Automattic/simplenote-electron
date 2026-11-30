# Tart VM lifecycle shared by the Tart-backed adapters. Requires an image with
# the Tart Guest Agent (all non-vanilla Cirrus Labs images ship it).

tart_up() {
  local image=$1 user=$2
  VM_NAME="simplenote-smoke-$PLATFORM-$RUN_ID"
  tart clone "$image" "$VM_NAME"
  tart run --no-graphics "$VM_NAME" >"$RUN_DIR/tart-run.log" 2>&1 &

  local deadline=$((SECONDS + 300))
  until tart exec "$VM_NAME" true >/dev/null 2>&1; do
    ((SECONDS < deadline)) || { echo "Guest agent in $VM_NAME never answered" >&2; return 1; }
    sleep 3
  done

  tart exec "$VM_NAME" sh -c \
    "mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '$SSH_PUBLIC_KEY' >> ~/.ssh/authorized_keys"
  SSH_TARGET="$user@$(tart ip "$VM_NAME")"
  wait_for_ssh
}

tart_down() {
  [[ -n "${VM_NAME:-}" ]] || return 0
  tart stop "$VM_NAME" >/dev/null 2>&1 || true
  tart delete "$VM_NAME"
}
