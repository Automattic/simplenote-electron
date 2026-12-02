# A web deployment in headless Chrome (instance a) paired with the desktop
# build (instance b), both on the host. The deployment's App Engine login has a
# captcha, so b signs in with the password and a gets a session of its own
# from b's sign-in request, as the cookies that login would set. The bundle is
# loaded from its VIP origin, which serves exactly what `npm run deploy` pushed.

readonly CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
HOST_PIDS=()

platform_requirements() {
  reject_option --keep-vm "$KEEP_VM"
  [[ -x "$CHROME" ]] || { echo "Google Chrome is required at $CHROME" >&2; exit 1; }
  require curl ditto
  case $SMOKE_ENV in
    develop) WEB_ORIGIN=https://simplenote-develop.go-vip.net ;;
    staging) WEB_ORIGIN=https://simplenote-staging.go-vip.net ;;
    production) WEB_ORIGIN=https://simplenote.go-vip.co ;;
    *) echo "--platform web needs --env develop|staging|production" >&2; exit 64 ;;
  esac
}

# The desktop build that signs in for the deployment and syncs with it.
platform_asset_pattern() {
  echo 'Simplenote-macOS-*.zip'
}

platform_up() {
  [[ -z "$PROXY_URL" ]] || APP_EXTRA_ARGS="--proxy-server=$PROXY_URL"
  SCENARIO_ARGS=(--a-kind web --web-origin "$WEB_ORIGIN")
}

# Build references look like v1.6.0-alpha-1151-gc27bf5e3; --expect-build takes
# a full or abbreviated SHA.
served_build_matches() {
  local abbrev=${SERVED_BUILD##*-g}
  [[ -n "$abbrev" && ("$SMOKE_EXPECT_BUILD" == "$abbrev"* || "$abbrev" == "$SMOKE_EXPECT_BUILD"*) ]]
}

platform_install() {
  ditto -x -k "$1" "$RUN_DIR/desktop"
  DESKTOP_APP=$(find "$RUN_DIR/desktop" -maxdepth 1 -name '*.app' | head -n 1)

  SERVED_BUILD=$(curl -fsSL "$WEB_ORIGIN/index.html" |
    sed -n 's/.*name=["]*app-build-reference["]* content=["]*\([^" >]*\).*/\1/p')
  echo "INFO  $SMOKE_ENV serves ${SERVED_BUILD:-an unknown build}" | tee -a "$OUT_DIR/checks.txt"
  if [[ -n "$SMOKE_EXPECT_BUILD" ]]; then
    check "$SMOKE_ENV serves build $SMOKE_EXPECT_BUILD" served_build_matches
  fi
}

platform_launch() {
  local name=$1 port=$2 profile
  profile=$(mktemp -d "$RUN_DIR/profile-$name.XXXXXX")
  if [[ $name == a ]]; then
    # No --proxy here: the deployment is tested as users reach it. Through the
    # proxy, its Simperium connection never came up.
    "$CHROME" --headless=new --use-mock-keychain --password-store=basic \
      --no-first-run --no-default-browser-check --window-size=1280,800 \
      --user-data-dir="$profile" --remote-debugging-port="$port" \
      "$WEB_ORIGIN/" >"$RUN_DIR/$name.log" 2>&1 &
  else
    local previous
    previous=$(lsappinfo info -only bundleid "$(lsappinfo front)" | cut -d'"' -f4)
    "$DESKTOP_APP/Contents/MacOS/Simplenote" \
      --user-data-dir="$profile" --remote-debugging-port="$port" $APP_EXTRA_ARGS \
      >"$RUN_DIR/$name.log" 2>&1 &
    HOST_PIDS+=($!)
    [[ -z "$previous" ]] || { give_focus_back $! "$previous" & HOST_PIDS+=($!); }
    return
  fi
  HOST_PIDS+=($!)
}

# The desktop app takes focus when its window shows, and whatever the user is
# typing elsewhere then lands in its login form.
give_focus_back() {
  local pid=$1 previous=$2 i
  for ((i = 0; i < 120; i++)); do
    if [[ $(lsappinfo info -only pid "$(lsappinfo front)") == "\"pid\"=$pid" ]]; then
      open -b "$previous"
      return
    fi
    sleep 0.5
  done
}

platform_collect_logs() {
  local name
  for name in "$@"; do
    cp "$RUN_DIR/$name.log" "$OUT_DIR/app-$name.log" 2>/dev/null || true
  done
}

platform_down() {
  ((${#HOST_PIDS[@]})) || return 0
  kill "${HOST_PIDS[@]}" 2>/dev/null || true
  wait "${HOST_PIDS[@]}" 2>/dev/null || true
}
