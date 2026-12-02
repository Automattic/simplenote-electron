# Ubuntu 24.04 arm64 in Tart. A stock Ubuntu kernel, unlike OrbStack's, so the
# .deb's AppArmor profile and the unprivileged-userns restriction are real.

source "$SKILL_DIR/lib/tart.sh"

LINUX_IMAGE=${SMOKE_LINUX_IMAGE:-ghcr.io/cirruslabs/ubuntu:24.04}

platform_requirements() {
  vm_requirements
  require tart
}

platform_asset_pattern() {
  echo 'Simplenote-linux-*-arm64.deb'
}

platform_up() {
  tart_up "$LINUX_IMAGE" admin
}

platform_install() {
  vm_scp_to "$1" /tmp/simplenote.deb
  # With --proxy, apt goes through the tunnel too: the guest's own NAT can be
  # dead on networks the host reaches fine.
  local apt_proxy=''
  [[ -z "$PROXY_URL" ]] || apt_proxy="-o Acquire::http::Proxy=socks5h://127.0.0.1:$PROXY_PORT"
  # The image is headless: Xvfb stands in for a display, and libasound2t64 is
  # something every desktop install has but the .deb doesn't declare.
  vm_ssh "sudo apt-get $apt_proxy update -qq &&
    sudo DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 apt-get $apt_proxy install -y -qq \
      xvfb xauth libasound2t64 /tmp/simplenote.deb >/dev/null"

  check "AppArmor profile 'simplenote' is loaded" \
    vm_ssh 'sudo aa-status | grep -qx "   simplenote"'
}

platform_launch() {
  local name=$1 port=$2
  vm_ssh "profile=\$(mktemp -d)
    nohup xvfb-run -a -s '-screen 0 1280x800x24' \
      /opt/Simplenote/simplenote --user-data-dir=\"\$profile\" --remote-debugging-port=$port $APP_EXTRA_ARGS \
      >/tmp/simplenote-$name.log 2>&1 </dev/null &"
  vm_forward "$port" "$port"
}

platform_collect_logs() {
  vm_collect_logs "$@"
}

platform_down() {
  tart_down
}
