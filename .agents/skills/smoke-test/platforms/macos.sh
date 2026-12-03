# macOS Tahoe in Tart. The Cirrus Labs base image logs `admin` into a GUI
# session at boot, which `open` needs. It publishes no tag but `latest`.

source "$SKILL_DIR/lib/tart.sh"

MACOS_IMAGE=${SMOKE_MACOS_IMAGE:-ghcr.io/cirruslabs/macos-tahoe-base@sha256:65c3133a633fda8753cf1f71f2d55727792d534a2125b0032466563dcc8e58fd}

platform_requirements() {
  vm_requirements
  require tart
}

platform_asset_pattern() {
  echo 'Simplenote-macOS-*.dmg'
}

platform_up() {
  tart_up "$MACOS_IMAGE" admin
}

platform_install() {
  vm_scp_to "$1" /tmp/Simplenote.dmg
  # Quarantine it so Gatekeeper judges it as it would a user's download.
  vm_ssh 'xattr -w com.apple.quarantine "0081;$(printf %x "$(date +%s)");Safari;" /tmp/Simplenote.dmg'
  vm_ssh 'hdiutil attach -nobrowse -quiet -mountpoint /tmp/simplenote-dmg /tmp/Simplenote.dmg &&
    ditto /tmp/simplenote-dmg/Simplenote.app /Applications/Simplenote.app &&
    hdiutil detach -quiet /tmp/simplenote-dmg'

  check "Code signature verifies" \
    vm_ssh 'codesign --verify --deep --strict /Applications/Simplenote.app'
  check "Gatekeeper accepts the app as notarized" \
    vm_ssh 'spctl --assess --type execute -vv /Applications/Simplenote.app 2>&1 | grep -q "source=Notarized Developer ID"'

  # The first-launch prompt is a modal that nothing can click in the VM.
  vm_ssh 'xattr -dr com.apple.quarantine /Applications/Simplenote.app'
}

platform_launch() {
  local name=$1 port=$2
  vm_ssh "profile=\$(mktemp -d)
    open -n -a /Applications/Simplenote.app \
      --stdout /tmp/simplenote-$name.log --stderr /tmp/simplenote-$name.log \
      --args --user-data-dir=\"\$profile\" --remote-debugging-port=$port $APP_EXTRA_ARGS"
  vm_forward "$port" "$port"
}

platform_collect_logs() {
  vm_collect_logs "$@"
}

platform_down() {
  tart_down
}
