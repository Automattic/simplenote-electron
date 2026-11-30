---
name: smoke-test-in-vm
description: Smoke-test a Simplenote desktop release build in a fresh VM — install it the way a user would, sign in, write a note, watch it sync to a second instance, sign out and back in. Use when asked to "smoke test the release", "test the build in a VM", "check the 2.x.y artifacts", or before publishing a draft GitHub release.
---

# Smoke test in a VM

Installs a packaged build in a throwaway VM and drives two instances of it over the Chrome DevTools Protocol:

1. Both instances launch to the login screen.
2. Both sign in with the test account.
3. Instance `a` writes a note with a unique token.
4. Instance `b` receives it through sync.
5. Instance `a` signs out, signs back in, and finds the note again.
6. The note is moved to the trash, pass or fail.

Platform adapters add install-time checks: the AppArmor profile on Linux, code signature and notarization on macOS.

## Requirements

- An Apple Silicon Mac with [Tart](https://tart.run), `gh` authenticated against `Automattic/simplenote-electron`, and Node 22 or later.
- A Simplenote test account with a password, in the login keychain (see below).

The first run per platform pulls a VM image: about 5 GB for Ubuntu, about 33 GB for macOS.

## Workflow

The entry point is `smoke-test-in-vm` in this directory.

### 1. Make sure the test account is stored

```bash
security find-generic-password -s simplenote-electron-smoke-test >/dev/null && echo stored
```

If it isn't, run `./smoke-test-in-vm credentials setup`.
It opens native macOS dialogs for the email and password and writes them to the login keychain.
Never ask for the password in chat and never write it to a file: the dialog keeps it out of the transcript.
`credentials forget` removes it.

### 2. Run

```bash
./smoke-test-in-vm run --platform linux --release v2.27.2
./smoke-test-in-vm run --platform macos --release v2.27.2
```

- `--release` downloads the platform's asset from that GitHub release, drafts included.
  `--artifact <path>` tests a local build instead.
- `--proxy socks5://127.0.0.1:<port>` sends the app's traffic through a proxy on the host's loopback, tunnelled into the VM.
  Use it when the host's network can't reach a Simperium endpoint directly: sign-in then spins until it times out.
- `--out <dir>` sets where results go; the default is printed at the end.
- `--keep-vm` leaves the VM running and prints the SSH command, for digging into a failure.

Run it as a background task: a cold run takes several minutes.
Apple's licence allows two macOS VMs per Mac, so don't run more than two macOS smoke tests at once.

### 3. Report

`checks.txt` in the results directory has one `PASS` or `FAIL` line per check.
Every step leaves a screenshot per instance (`NN-step-a.png`), and `app-a.log` / `app-b.log` hold the app's output.
On a failure, look at the screenshot of the failing step before explaining it.

A `sign-in rejected` failure quotes the app's own error.
"This password has appeared in a data breach" means the account's password must be changed, then stored again with `credentials setup`.

## What it doesn't cover

- **Auto-update.** electron-updater ignores draft releases, so updating from the previous version can only be tested after publishing.
- **x64 builds.** The VMs are arm64 guests.

## Adding a platform

Drop a `platforms/<name>.sh` next to the others; `run --platform <name>` picks it up.
It is sourced by the entry point and defines:

| Function                         | Does                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `platform_requirements`          | Fails early if a host tool is missing (`require tool …`).                                                  |
| `platform_asset_pattern`         | Echoes the release asset glob to download.                                                                 |
| `platform_up`                    | Creates and boots a fresh VM, then sets `SSH_TARGET` and authorizes `$SSH_PUBLIC_KEY` there.               |
| `platform_install <artifact>`    | Installs the artifact as a user would, wrapping assertions in `check "<label>" <command…>`.                |
| `platform_launch <name> <port>`  | Starts an instance with a fresh `--user-data-dir`, `--remote-debugging-port=<port>` and `$APP_EXTRA_ARGS`. |
| `platform_collect_logs <names…>` | Copies each instance's log to `$OUT_DIR/app-<name>.log`.                                                   |
| `platform_down`                  | Stops and deletes the VM.                                                                                  |

`lib/vm-ssh.sh` provides `vm_ssh`, `vm_scp_to`, `vm_scp_from` and the port forwarding.
Tart-backed adapters reuse `lib/tart.sh`; one backed by another hypervisor, such as UTM for Windows, only needs to reach the same SSH contract.
The scenario itself (`lib/scenario.mjs`) is platform-agnostic.
