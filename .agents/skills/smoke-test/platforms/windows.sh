# Windows 11 arm64 in UTM. Releases ship no arm64 build, so the universal
# installer puts the x64 app on the guest, which runs it under emulation.

source "$SKILL_DIR/lib/utm.sh"

WINDOWS_BASE_VM=${SMOKE_WINDOWS_BASE_VM:-simplenote-smoke-windows-base}

platform_requirements() {
  vm_requirements
  require osascript hdiutil curl
  [[ -x "$UTMCTL" ]] || { echo "UTM not found: install it from https://mac.getutm.app" >&2; exit 1; }
  utm_keep_awake
}

# The universal installer, not the -x64 or -ia32 ones: it's what the
# auto-updater serves.
platform_asset_pattern() {
  echo 'Simplenote-win-*.[0-9].exe'
}

platform_up() {
  if ! utm_vm_exists "$WINDOWS_BASE_VM" || utm_base_building "$WINDOWS_BASE_VM"; then
    utm_build_windows_base "$WINDOWS_BASE_VM" "${SMOKE_WINDOWS_ISO:-}"
  fi
  utm_up "$WINDOWS_BASE_VM" smoke
  # sshd starts before the auto-logon session that platform_launch runs in.
  vm_ssh '$deadline = (Get-Date).AddMinutes(3)
    while (-not (Get-Process explorer -ErrorAction SilentlyContinue)) {
      if ((Get-Date) -gt $deadline) { exit 1 }
      Start-Sleep 2
    }'
}

signed_by_automattic() {
  vm_ssh "\$s = Get-AuthenticodeSignature '$1'
    if (\$s.Status -ne 'Valid' -or \$s.SignerCertificate.Subject -notmatch 'Automattic') { exit 1 }"
}

platform_install() {
  vm_scp_to "$1" C:/smoke/Simplenote-Setup.exe
  check "Installer is signed by Automattic" signed_by_automattic C:\\smoke\\Simplenote-Setup.exe
  vm_ssh "Start-Process C:\\smoke\\Simplenote-Setup.exe -ArgumentList '/S' -Wait"
  check "Installed app is signed by Automattic" \
    signed_by_automattic "C:\\Users\\smoke\\AppData\\Local\\Programs\\Simplenote\\Simplenote.exe"
}

# A process started over SSH gets no desktop. An interactive scheduled task runs
# in the session the VM logs into at boot, like a user's double-click.
#
# Both instances open at 0,0 at 1024x720, so `b` covers `a` exactly. Chromium's
# native window occlusion tracking then marks `a` hidden
# (`document.visibilityState` is 'hidden' even with focus), and Monaco's
# `.view-lines` stays at height 0 after "New Note": write-note times out
# waiting for the editor. Whether `a` ended up covered depended on stacking, so
# runs passed or failed at random. `Page.bringToFront` doesn't fix it, and
# Electron doesn't implement the CDP `Browser.*` window calls to move `b` aside.
# Electron passes Chromium switches through from its command line.
# Only the harness stacks two windows; a user's single window isn't affected.
# - https://chromium.googlesource.com/chromium/src/+/main/docs/windows_native_window_occlusion_tracking.md
# - https://www.electronjs.org/docs/latest/api/command-line-switches
platform_launch() {
  local name=$1 port=$2
  vm_ssh "Set-Content C:\\smoke\\launch-$name.cmd -Encoding ascii -Value '\"%LOCALAPPDATA%\\Programs\\Simplenote\\Simplenote.exe\" --user-data-dir=C:\\smoke\\profile-$name --remote-debugging-port=$port --disable-features=CalculateNativeWinOcclusion $APP_EXTRA_ARGS > C:\\smoke\\simplenote-$name.log 2>&1'
    schtasks /create /f /tn smoke-$name /tr C:\\smoke\\launch-$name.cmd /sc once /st 23:59 /ru smoke /it | Out-Null
    schtasks /run /tn smoke-$name | Out-Null"
  vm_forward "$port" "$port"
}

platform_collect_logs() {
  local name
  [[ -n "${SSH_TARGET:-}" ]] || return 0
  for name in "$@"; do
    vm_scp_from "C:/smoke/simplenote-$name.log" "$OUT_DIR/app-$name.log" || true
  done
}

platform_down() {
  utm_down
}
