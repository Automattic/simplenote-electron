---
name: smoke-test
description: Smoke-test a Simplenote desktop release in a fresh VM, or a web deployment (develop, staging, production) against the desktop app — sign in, write a note, watch it sync to a second instance, sign out and back in. Use when asked to "smoke test the release", "test the build in a VM", "check the 2.x.y artifacts", "smoke test staging/production", after a web deploy, or before publishing a draft GitHub release.
---

# Smoke test

Drives two Simplenote instances over the Chrome DevTools Protocol:

1. Both instances launch.
2. Both sign in with the test account.
3. Instance `a` writes a note with a unique token.
4. Instance `b` receives it through sync.
5. Instance `a` signs out, signs back in, and finds the note again.
6. The note is moved to the trash, pass or fail.

The platform decides what `a` and `b` are:

| Platform  | `a`                                            | `b`                     | Extra checks                 |
| --------- | ---------------------------------------------- | ----------------------- | ---------------------------- |
| `linux`   | Desktop `.deb` in an Ubuntu VM                 | Same                    | AppArmor profile loaded      |
| `macos`   | Desktop `.dmg` in a macOS VM                   | Same                    | Code signature, notarization |
| `windows` | Desktop `.exe` installer in a Windows 11 VM    | Same                    | Authenticode signatures      |
| `web`     | The deployment, in headless Chrome on the host | Desktop app on the host | Deployed commit              |

## Requirements

- An Apple Silicon Mac with `gh` authenticated against `Automattic/simplenote-electron` and Node 22 or later.
- [Tart](https://tart.run) for `linux` and `macos`, [UTM](https://mac.getutm.app) for `windows`, Google Chrome for `web`.
- A Simplenote test account with a password, in the login keychain (see below).

The first run per VM platform pulls an image: about 5 GB for Ubuntu, about 33 GB for macOS.

Windows has no image to pull.
The first `windows` run downloads Microsoft's Windows 11 arm64 ISO (about 8 GB) and builds a golden UTM VM, `simplenote-smoke-windows-base`, from it.
The install is unattended, takes 20 to 40 minutes, and restarts UTM once.
`SMOKE_WINDOWS_ISO` points it at an ISO you already have instead.
Every run after that clones the golden VM.

A `windows` run turns App Nap off for UTM (`NSAppSleepDisabled`), restarting UTM if no VM is running in it.
Without that, macOS naps a hidden UTM and the VMs it starts run at background priority, too slow to finish.

## Workflow

The entry point is `smoke-test` in this directory.

### 1. Make sure the test account is stored

```bash
security find-generic-password -s simplenote-electron-smoke-test >/dev/null && echo stored
```

If it isn't, run `./smoke-test credentials setup`.
It opens native macOS dialogs for the email and password and writes them to the login keychain.
Never ask for the password in chat and never write it to a file: the dialog keeps it out of the transcript.
`credentials forget` removes it.

### 2. Run

```bash
./smoke-test run --platform linux --release v2.27.2
./smoke-test run --platform macos --release v2.27.2
./smoke-test run --platform windows --release v2.27.2
./smoke-test run --platform web --env staging --expect-build c27bf5e3
```

- `--release` downloads the platform's asset from that GitHub release, drafts included; without it, the latest published release.
  `--artifact <path>` tests a local build instead.
- `--env develop|staging|production` picks the web deployment.
  `--expect-build <sha>` fails the run unless the deployment serves that commit; use it straight after a deploy.
- `--proxy socks5://127.0.0.1:<port>` sends the app's traffic, and Chrome's on `web`, through a proxy on the host's loopback (tunnelled into the VM, apt included).
  Use it when the host's network can't reach a Simperium endpoint directly: sign-in then spins until it times out.
- `--out <dir>` sets where results go; the default is printed at the end.
  The run's other temporary files are deleted, unless `--keep-vm` is set.
- `--keep-vm` leaves the VM running and prints the SSH command, for digging into a failure.

Run it as a background task: a cold VM run takes several minutes, a web run about one.
Apple's licence allows two macOS VMs per Mac, so don't run more than two macOS smoke tests at once.

### 3. Report

`checks.txt` in the results directory has one `PASS` or `FAIL` line per check.
Every step leaves a screenshot per instance (`NN-step-a.png`), and `app-a.log` / `app-b.log` hold the instances' output.
`devtools-<name>.log` is the page's own view: console output, uncaught exceptions, failed requests, navigations and every Simperium WebSocket frame, with the access token redacted.
On a failure, look at the screenshot of the failing step and that instance's `devtools-<name>.log` before explaining it.

A `sign-in rejected` failure quotes the app's own error.
"This password has appeared in a data breach" means the account's password must be changed, then stored again with `credentials setup`.

## How the web run signs in

The deployments' App Engine login has a reCAPTCHA, so `a` never uses it.
`b` signs in with the password, and the run replays `b`'s sign-in request to get `a` a session of its own, set as the `token` and `email` cookies App Engine's login would set.
`a` loads the bundle from its VIP origin, which serves exactly what `npm run deploy` pushed, and the run stands in for App Engine's `webConfig.signout` hook so sign-out follows the real path to the login page.
The App Engine wrapper itself — its login page and session — is outside this repo and not covered.

## What it doesn't cover

- **Auto-update.** electron-updater ignores draft releases, so updating from the previous version can only be tested after publishing.
- **x64 hardware.** The VMs are arm64 guests.
  On Windows the x64 app runs under the guest's emulation, so it is exercised, but not on the hardware most users have.

## Adding a platform

Drop a `platforms/<name>.sh` next to the others; `run --platform <name>` picks it up.
It is sourced by the entry point and defines:

| Function                         | Does                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `platform_requirements`          | Fails early if a host tool is missing (`require tool …`) or an option is invalid.                           |
| `platform_asset_pattern`         | Echoes the release asset glob to download.                                                                  |
| `platform_up`                    | Prepares where the instances run, such as booting a fresh VM. May set `APP_EXTRA_ARGS` and `SCENARIO_ARGS`. |
| `platform_install <artifact>`    | Installs the artifact as a user would, wrapping assertions in `check "<label>" <command…>`.                 |
| `platform_launch <name> <port>`  | Starts instance `<name>` with a fresh profile, its DevTools reachable on the host's `127.0.0.1:<port>`.     |
| `platform_collect_logs <names…>` | Copies each instance's log to `$OUT_DIR/app-<name>.log`.                                                    |
| `platform_down`                  | Stops everything it started, and deletes the VM unless `$KEEP_VM` is set.                                   |

For VMs, `lib/tart.sh` handles the Tart lifecycle, the per-run SSH key and the `--proxy` tunnel, and `lib/vm-ssh.sh` provides `vm_ssh`, `vm_scp_to`, `vm_scp_from` and `vm_forward`.
`lib/utm.sh` does the same for UTM.
The scenario itself (`lib/scenario.mjs`) is shared by every platform.
