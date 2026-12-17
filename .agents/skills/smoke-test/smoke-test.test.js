/**
 * @jest-environment node
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const run = (args, env = {}) =>
  spawnSync(path.join(__dirname, 'smoke-test'), ['run', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });

describe('run arguments', () => {
  it.each([
    [['--platform'], '--platform needs a value'],
    [['--platform', '--release'], '--platform needs a value'],
    [
      ['--platform', 'web', '--env', 'staging', '--expect-build', ''],
      '--expect-build needs a value',
    ],
    [
      ['--platform', 'web', '--env', 'staging', '--expect-build', 'c'],
      '--expect-build must be 7 to 40 lowercase hex digits: c',
    ],
    [
      ['--platform', 'web', '--env', 'staging', '--keep-vm'],
      "--platform web doesn't take --keep-vm",
    ],
    [
      ['--platform', 'linux', '--env', 'staging'],
      "--platform linux doesn't take --env",
    ],
    [
      ['--platform', 'macos', '--expect-build', 'c27bf5e3'],
      "--platform macos doesn't take --expect-build",
    ],
    [
      ['--platform', 'windows', '--env', 'staging'],
      "--platform windows doesn't take --env",
    ],
    [
      ['--platform', 'linux', '--artifact', '/nope.deb'],
      '--artifact is not a file: /nope.deb',
    ],
    [
      ['--platform', 'linux', '--release', 'v1', '--artifact', __filename],
      'Use --release or --artifact, not both',
    ],
  ])('%j is rejected', (args, message) => {
    const { status, stderr } = run(args);
    expect(stderr.trim()).toBe(message);
    expect(status).toBe(64);
  });
});

describe('credentials', () => {
  it('names the setup command when no account is stored', () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-test-'));
    for (const tool of ['security', 'tart', 'ssh', 'scp', 'gh']) {
      fs.writeFileSync(path.join(bin, tool), '#!/bin/sh\nexit 44\n', {
        mode: 0o755,
      });
    }
    const { status, stderr } = run(['--platform', 'linux'], {
      PATH: `${bin}:${process.env.PATH}`,
    });
    expect(stderr).toContain('No test account in the keychain');
    expect(status).toBe(1);
  });
});

describe('log collection', () => {
  it.each(['linux', 'macos', 'windows'])(
    'on %s, lets teardown go on when the VM never got an SSH target',
    (platform) => {
      const { status, stdout, stderr } = spawnSync(
        'bash',
        [
          '-c',
          'set -euo pipefail; source "$SKILL_DIR/platforms/$0.sh"; set +e; platform_collect_logs a b; echo torn-down',
          platform,
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, SKILL_DIR: __dirname, OUT_DIR: os.tmpdir() },
        }
      );
      expect(stderr).toBe('');
      expect(stdout).toBe('torn-down\n');
      expect(status).toBe(0);
    }
  );
});
