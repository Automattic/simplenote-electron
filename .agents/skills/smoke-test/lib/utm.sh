# UTM VM lifecycle for the Windows adapter. Each run clones a golden VM that
# utm_build_windows_base installs once, unattended, from Microsoft's Windows 11
# arm64 ISO.

source "$SKILL_DIR/lib/vm-ssh.sh"

UTMCTL=${UTMCTL:-/Applications/UTM.app/Contents/MacOS/utmctl}
UTM_CACHE=${UTM_CACHE:-$HOME/Library/Caches/simplenote-smoke/windows}
readonly UTM_GUEST_TOOLS_URL=https://github.com/utmapp/qemu/releases/download/v10.0.2-utm/utm-guest-tools-0.1.271.iso
readonly OPENSSH_RELEASE=10.4.0.0p1-Preview

utm_vm_exists() {
  "$UTMCTL" list | awk 'NR > 1 { print $NF }' | grep -qx "$1"
}

# A base whose build didn't finish is left for inspection, then rebuilt.
utm_base_building() {
  [[ -f "$UTM_CACHE/$1.building" ]]
}

utm_status() {
  "$UTMCTL" status "$1" 2>/dev/null
}

# Builds the unattend ISO: answer file, setup scripts, UTM's guest tools
# and drivers, and the OpenSSH server.
utm_unattend_iso() {
  local stage="$UTM_CACHE/unattend" iso="$UTM_CACHE/unattend.iso" mnt="$UTM_CACHE/guest-tools-mnt"
  mkdir -p "$UTM_CACHE"
  [[ -f "$UTM_CACHE/guest-tools.iso" ]] ||
    curl -fsSL -o "$UTM_CACHE/guest-tools.iso" "$UTM_GUEST_TOOLS_URL"
  [[ -n "$(find "$UTM_CACHE" -maxdepth 1 -name 'OpenSSH-ARM64-*.msi')" ]] ||
    gh release download "$OPENSSH_RELEASE" --repo PowerShell/Win32-OpenSSH \
      --pattern 'OpenSSH-ARM64-*.msi' --dir "$UTM_CACHE"

  # Setup only notices an over-long command in the middle of the install.
  local too_long
  too_long=$(xmllint --xpath '//*[local-name()="Path" or local-name()="CommandLine"]/text()' \
    "$SKILL_DIR/lib/windows/autounattend.xml" | awk 'length($0) > 259')
  [[ -z "$too_long" ]] || { echo "autounattend.xml commands over 259 characters: $too_long" >&2; return 1; }

  rm -rf "$stage"
  mkdir -p "$stage" "$mnt"
  hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "$UTM_CACHE/guest-tools.iso" >/dev/null
  cp -R "$mnt"/utm-guest-tools-*.exe "$mnt/Drivers" "$stage/"
  hdiutil detach -quiet "$mnt"
  cp "$SKILL_DIR"/lib/windows/* \
    "$UTM_CACHE"/OpenSSH-ARM64-*.msi "$stage/"
  hdiutil makehybrid -quiet -ov -iso -joliet -default-volume-name SMOKE -o "$iso" "$stage"
  echo "$iso"
}

# Microsoft's download page, minus the page: the session has to be vetted by
# its anti-abuse endpoints before the API hands out a link (as pbatard/Fido does).
utm_download_windows_iso() {
  local iso="$UTM_CACHE/windows11-arm64.iso" page=https://www.microsoft.com/en-us/software-download/windows11arm64
  local api=https://www.microsoft.com/software-download-connector/api profile=606624d44113
  local instance=560dc9f3-1aa5-4a2f-b63c-9e18f8d0e175
  local ua='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
  local edition session mdt w rticks sku url
  mkdir -p "$UTM_CACHE"
  if [[ -f "$iso" ]]; then
    echo "$iso"
    return
  fi

  edition=$(curl -fsSL -A "$ua" "$page" | grep -oE '<option value="[0-9]+">Windows 11[^<]*Arm64' | grep -oE '[0-9]+' | head -n 1)
  session=$(uuidgen | tr '[:upper:]' '[:lower:]')
  curl -fsS -A "$ua" -o /dev/null "https://vlscppe.microsoft.com/tags?org_id=y6jn8c31&session_id=$session"
  mdt=$(curl -fsS -A "$ua" "https://ov-df.microsoft.com/mdt.js?instanceId=$instance&PageId=si&session_id=$session")
  w=$(grep -oE '[?&]w=[A-F0-9]+' <<<"$mdt" | head -n 1 | cut -d= -f2)
  rticks=$(grep -oE 'rticks="\+?[0-9]+' <<<"$mdt" | grep -oE '[0-9]+' | head -n 1)
  curl -fsS -A "$ua" -o /dev/null \
    "https://ov-df.microsoft.com/?session_id=$session&CustomerId=$instance&PageId=si&w=$w&mdt=$(($(date +%s) * 1000))&rticks=$rticks"
  sku=$(curl -fsS -A "$ua" "$api/getskuinformationbyproductedition?profile=$profile&productEditionId=$edition&SKU=undefined&friendlyFileName=undefined&Locale=en-US&sessionID=$session" |
    node -e 'const r = JSON.parse(require("fs").readFileSync(0)); console.log(r.Skus.find((s) => s.Language === "English").Id)')
  url=$(curl -fsS -A "$ua" -H "Referer: $page" "$api/GetProductDownloadLinksBySku?profile=$profile&productEditionId=undefined&SKU=$sku&friendlyFileName=undefined&Locale=en-US&sessionID=$session" |
    node -e 'const r = JSON.parse(require("fs").readFileSync(0)); if (r.Errors) throw new Error(JSON.stringify(r.Errors)); console.log(r.ProductDownloadOptions[0].Uri)')

  echo "Downloading the Windows 11 arm64 ISO from Microsoft (about 8 GB)" >&2
  curl -fL --retry 5 --retry-all-errors -C - --progress-bar -o "$iso.part" "$url"
  mv "$iso.part" "$iso"
  echo "$iso"
}

utm_build_windows_base() {
  local name=$1 windows_iso=${2:-} unattend_iso
  [[ -n "$windows_iso" ]] || windows_iso=$(utm_download_windows_iso)
  [[ -f "$windows_iso" ]] || { echo "Windows ISO not found: $windows_iso" >&2; return 1; }
  unattend_iso=$(utm_unattend_iso)

  if utm_vm_exists "$name"; then
    "$UTMCTL" stop "$name" --kill >/dev/null 2>&1 || true
    "$UTMCTL" delete "$name"
  fi
  touch "$UTM_CACHE/$name.building"
  echo "Building $name from $(basename "$windows_iso"). This takes 20 to 40 minutes, once." >&2
  osascript - "$name" "$windows_iso" "$unattend_iso" <<'EOF' >/dev/null
on run {vmName, windowsIso, unattendIso}
  tell application "UTM"
    make new virtual machine with properties {backend:qemu, configuration:{name:vmName, architecture:"aarch64", memory:6144, cpu cores:4, hypervisor:true, uefi:true, drives:{{removable:true, interface:USB, source:(POSIX file windowsIso)}, {removable:true, interface:USB, source:(POSIX file unattendIso)}, {interface:NVMe, guest size:65536}}, network interfaces:{{hardware:"virtio-net-pci", mode:shared}}}}
  end tell
end run
EOF
  utm_patch_config "$name"

  "$UTMCTL" start "$name" 2>/dev/null
  utm_press_any_key "$name"

  # smoke-finish.ps1 powers the VM off when it's done.
  local deadline=$((SECONDS + 90 * 60))
  until [[ "$(utm_status "$name")" == stopped ]]; do
    ((SECONDS < deadline)) || {
      echo "$name never finished installing; see C:\\smoke-setup.log and C:\\smoke-finish-transcript.log in it" >&2
      return 1
    }
    sleep 30
  done
  rm "$UTM_CACHE/$name.building"
  echo "Built $name." >&2
}

utm_config_plist() {
  echo "$HOME/Library/Containers/com.utmapp.UTM/Data/Documents/$1.utm/config.plist"
}

utm_vms_running() {
  "$UTMCTL" list | awk 'NR > 1 && $2 != "stopped"' | grep -q .
}

utm_quit() {
  osascript -e 'tell application "UTM" to quit'
  while pgrep -x UTM >/dev/null || pgrep -x QEMUHelper >/dev/null; do sleep 1; done
}

# macOS App Nap naps UTM about a minute after it's hidden or has no visible
# window. Its QEMUHelper is napped with it, and every QEMU it launches from then
# on runs all threads at background priority 4 (`ps -M` shows `4T`; `sudo
# taskinfo <pid>` shows all QoS time in BG and disk I/O at the UTILITY tier).
# Seen on macOS 26.7 with UTM 4.5.3: a 222 MB install took 25 minutes and
# the app 9 minutes to launch, past every timeout. Defender's CPU use and
# "Connection timed out during banner exchange" from SSH are symptoms of it.
# A VM already running when UTM naps keeps its priority, and activating UTM
# or `taskpolicy -B` doesn't undo a nap: only a UTM started with App Nap
# off does.
#
# NSAppSleepDisabled has to be in UTM's defaults when it launches. OmacVM
# found it also prevents macOS 27's Utility QoS clamp, which an NSProcessInfo
# activity alone doesn't. Drop this if UTM ships its own fix.
# - https://github.com/utmapp/UTM/pull/8235 (UTM holding an activity; the
#   maintainers couldn't reproduce with UTM merely hidden)
# - https://github.com/gillesgoetsch/OmacVM/pull/808 (NSAppSleepDisabled)
# - https://gitlab.com/qemu-project/qemu/-/issues/334 (App Nap and QEMU)
utm_keep_awake() {
  [[ "$(defaults read com.utmapp.UTM NSAppSleepDisabled 2>/dev/null)" == 1 ]] && return
  defaults write com.utmapp.UTM NSAppSleepDisabled -bool YES
  pgrep -x UTM >/dev/null || return 0
  if utm_vms_running; then
    echo "Turned App Nap off for UTM, which takes effect when UTM restarts: stop its VMs and quit it, then run again." >&2
    exit 1
  fi
  utm_quit
}

# Fails fast instead of 30 minutes later at a timeout, if UTM was napped
# despite utm_keep_awake, e.g. started before the default was written. Both
# QEMULauncher processes for the VM match the pattern.
utm_assert_awake() {
  local pid
  for pid in $(pgrep -f "Documents/$VM_NAME.utm/"); do
    if ps -M -o pri= -p "$pid" | awk '{ print $NF }' | grep -qx '4T\?'; then
      echo "$VM_NAME runs at background priority because macOS napped UTM: quit UTM and run again." >&2
      return 1
    fi
  done
}

# AppleScript can't set a display or a TPM. UTM caches each VM's config and
# rejects a Display entry with any key missing, so it's patched with UTM closed.
utm_patch_config() {
  local plist
  plist=$(utm_config_plist "$1")
  if utm_vms_running; then
    echo "Building the Windows image restarts UTM: stop the VMs running in it first." >&2
    return 1
  fi
  utm_quit
  /usr/libexec/PlistBuddy \
    -c 'Add :Display:0 dict' \
    -c 'Add :Display:0:Hardware string virtio-ramfb' \
    -c 'Add :Display:0:DynamicResolution bool true' \
    -c 'Add :Display:0:NativeResolution bool false' \
    -c 'Add :Display:0:UpscalingFilter string Nearest' \
    -c 'Add :Display:0:DownscalingFilter string Linear' \
    -c 'Set :QEMU:TPMDevice true' \
    "$plist"
  open -g -a UTM
  until "$UTMCTL" list >/dev/null 2>&1; do sleep 1; done
}

# The ISO's boot loader waits for "press any key to boot from CD"; the
# firmware console is also on the VM's serial port.
utm_press_any_key() {
  local pty
  pty=$(osascript -e "tell application \"UTM\" to get address of serial port 1 of virtual machine named \"$1\"")
  for _ in {1..30}; do
    printf '\r' >"$pty" 2>/dev/null || true
    sleep 1
  done
}

utm_up() {
  local base=$1 user=$2 ip=''
  ssh_init
  VM_NAME="simplenote-smoke-$PLATFORM-$RUN_ID"
  "$UTMCTL" clone "$base" --name "$VM_NAME" >/dev/null
  "$UTMCTL" start "$VM_NAME" 2>/dev/null

  local deadline=$((SECONDS + 300))
  until ip=$("$UTMCTL" ip-address "$VM_NAME" 2>/dev/null | grep -E '^[0-9]+(\.[0-9]+){3}$' | grep -vm1 '^169\.254\.'); do
    ((SECONDS < deadline)) || { echo "Guest agent in $VM_NAME never reported an IP" >&2; return 1; }
    sleep 3
  done
  utm_assert_awake

  # The guest agent garbles arguments with spaces, so the key goes in as a file.
  echo "$SSH_PUBLIC_KEY" | "$UTMCTL" file push "$VM_NAME" 'C:\ProgramData\ssh\administrators_authorized_keys'
  SSH_TARGET="$user@$ip"
  wait_for_ssh

  if [[ -n "$PROXY_URL" ]]; then
    vm_reverse_forward "$PROXY_PORT"
    APP_EXTRA_ARGS="--proxy-server=$PROXY_URL"
  fi
}

utm_down() {
  [[ -n "${VM_NAME:-}" ]] || return 0
  vm_forward_stop
  if [[ -n "$KEEP_VM" ]]; then
    echo "Kept VM $VM_NAME. SSH: ssh -i $SSH_KEY $SSH_TARGET" >&2
    return 0
  fi
  "$UTMCTL" stop "$VM_NAME" --kill >/dev/null 2>&1 || true
  "$UTMCTL" delete "$VM_NAME"
}
