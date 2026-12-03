/**
 * @jest-environment node
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// A child process, because webpack's loaders can't run inside jest's VM.
const build = (outputPath) =>
  execFileSync(
    process.execPath,
    [
      require.resolve('webpack-cli/bin/cli.js'),
      '--mode',
      'production',
      '--config',
      './webpack.config.js',
      '--output-path',
      outputPath,
    ],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'production' },
      stdio: 'pipe',
    }
  );

describe('production web build index.html', () => {
  let outputPath;
  let html;

  beforeAll(() => {
    outputPath = fs.mkdtempSync(path.join(os.tmpdir(), 'simplenote-web-'));
    build(outputPath);
    html = fs.readFileSync(path.join(outputPath, 'index.html'), 'utf8');
  }, 180000);

  afterAll(() => {
    fs.rmSync(outputPath, { recursive: true, force: true });
  });

  // app.simplenote.com lifts the bundle URL out of this file and breaks
  // (blank screen after login) when the attribute is unquoted.
  it('references the app bundle through a double-quoted script src', () => {
    const src = html.match(/<script\b[^>]*\ssrc="([^"]+)"/)?.[1];

    expect(src).toBeDefined();
    expect(fs.existsSync(path.join(outputPath, path.basename(src)))).toBe(true);
  });
});
