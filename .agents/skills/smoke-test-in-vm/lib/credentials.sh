# Test account credentials live in the host's login keychain, never on disk.

readonly SMOKE_KEYCHAIN_SERVICE=simplenote-electron-smoke-test

credentials_email() {
  security find-generic-password -s "$SMOKE_KEYCHAIN_SERVICE" 2>/dev/null |
    sed -n 's/^ *"acct"<blob>="\(.*\)"$/\1/p' || true
}

dialog_ask() {
  local prompt=$1 hidden=${2:-}
  # Without the timeout block, AppleScript gives up after two minutes.
  osascript \
    -e 'with timeout of 3600 seconds' \
    -e "display dialog \"$prompt\" default answer \"\" ${hidden:+with hidden answer} with title \"Simplenote smoke test\"" \
    -e 'text returned of result' \
    -e 'end timeout'
}

# Asks with native dialogs so the password never reaches a transcript or argv.
credentials_setup() {
  local email=${1:-} password escaped previous
  if [[ -z "$email" ]]; then
    email=$(dialog_ask "Simplenote test account email:")
  fi
  password=$(dialog_ask "Password for $email (stored in your login keychain):" hidden)
  if [[ -z "$email" || -z "$password" ]]; then
    echo "Email and password are both required." >&2
    return 1
  fi
  previous=$(credentials_email)
  escaped=${password//\\/\\\\}
  escaped=${escaped//\"/\\\"}
  printf 'add-generic-password -U -s %s -a "%s" -w "%s"\n' \
    "$SMOKE_KEYCHAIN_SERVICE" "$email" "$escaped" | security -i >/dev/null
  if [[ -n "$previous" && "$previous" != "$email" ]]; then
    security delete-generic-password -s "$SMOKE_KEYCHAIN_SERVICE" -a "$previous" >/dev/null
  fi
  echo "Stored the test account $email in the login keychain."
}

credentials_forget() {
  security delete-generic-password -s "$SMOKE_KEYCHAIN_SERVICE" >/dev/null
}

# Exports SMOKE_EMAIL and SMOKE_PASSWORD for the driver.
credentials_load() {
  SMOKE_EMAIL=$(credentials_email)
  if [[ -z "$SMOKE_EMAIL" ]]; then
    echo "No test account in the keychain. Run: smoke-test-in-vm credentials setup" >&2
    return 1
  fi
  SMOKE_PASSWORD=$(security find-generic-password -s "$SMOKE_KEYCHAIN_SERVICE" -a "$SMOKE_EMAIL" -w)
  export SMOKE_EMAIL SMOKE_PASSWORD
}
