/* eslint-disable no-console -- CLI output */
// Smoke scenario: two instances of the installed app, driven over DevTools.
// Usage: node scenario.mjs --a <port> --b <port> --out <dir>
// Reads SMOKE_EMAIL and SMOKE_PASSWORD from the environment.
import { parseArgs } from 'node:util';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { connect } from './cdp.mjs';

const { values: args } = parseArgs({
  options: {
    a: { type: 'string' },
    b: { type: 'string' },
    out: { type: 'string' },
  },
});
const { SMOKE_EMAIL: email, SMOKE_PASSWORD: password } = process.env;
if (!args.a || !args.b || !args.out || !email || !password) {
  console.error('Need --a, --b, --out, SMOKE_EMAIL and SMOKE_PASSWORD');
  process.exit(64);
}
await mkdir(args.out, { recursive: true });

const SYNC_TIMEOUT_MS = 90_000;
const token = `smoke-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;

// Page-side finders, evaluated inside the renderer.
const byText = (selector, text) =>
  `[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.trim() === ${JSON.stringify(text)})`;
const byLabelPrefix = (prefix) =>
  `document.querySelector('button[aria-label^=${JSON.stringify(prefix)}]')`;
const noteInList = `[...document.querySelectorAll('button[aria-label^="Edit note"]')].find((el) => el.getAttribute('aria-label').includes(${JSON.stringify(token)}))`;
const loginForm = `document.querySelector('#login__field-username')`;
const signedIn = `document.querySelector('.note-list, .note-list-placeholder')`;

let stepNumber = 0;
async function step(name, sessions, fn) {
  stepNumber += 1;
  const label = `${String(stepNumber).padStart(2, '0')}-${name}`;
  const started = Date.now();
  try {
    await fn();
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    await record(`PASS  ${name} (${seconds}s)`);
  } catch (error) {
    await record(`FAIL  ${name}: ${error.message}`);
    throw error;
  } finally {
    for (const session of sessions) {
      await session
        .screenshot(join(args.out, `${label}-${session.name}.png`))
        .catch(() => {});
    }
  }
}

async function record(line) {
  console.log(line);
  await appendFile(join(args.out, 'checks.txt'), `${line}\n`);
}

async function signIn(session) {
  await session.waitFor(loginForm, { label: 'login form' });
  await session.click(byText('a', 'log in manually'));
  await session.click(`document.querySelector('#login__field-username')`);
  await session.insertText(email);
  await session.click(`document.querySelector('#login__field-password')`);
  await session.insertText(password);
  await session.click(`document.querySelector('#login__login-button')`);
  const outcome = await session.waitFor(
    `(${signedIn}) ? 'signed-in' : document.querySelector('.login__auth-message.is-error')?.textContent.trim()`,
    { label: 'note list after sign-in', timeoutMs: 60_000 }
  );
  if (outcome !== 'signed-in') {
    throw new Error(`[${session.name}] sign-in rejected: ${outcome}`);
  }
}

async function signOut(session) {
  await session.click(byLabelPrefix('Menu'), { label: 'Menu button' });
  await session.click(byText('button', 'Settings'), {
    label: 'Settings in navigation bar',
  });
  await session.click(byText('button', 'Log Out'), { label: 'Log Out' });
  // A confirmation dialog here means the note never reached the server.
  await session.waitFor(loginForm, { label: 'login form after sign-out' });
}

async function trashNote(session) {
  await session.click(noteInList, { label: `note ${token} in list` });
  await session.click(byLabelPrefix('Actions'));
  await session.click(byText('button', 'Move to Trash'));
  await session.waitFor(`!(${noteInList})`, {
    label: 'note to leave the list',
  });
}

const a = await connect(Number(args.a), { name: 'a' });
const b = await connect(Number(args.b), { name: 'b' });
console.log(`Note token: ${token}`);

let failed = false;
try {
  await step('launch', [a, b], async () => {
    await a.waitFor(loginForm, { label: 'login form', timeoutMs: 60_000 });
    await b.waitFor(loginForm, { label: 'login form', timeoutMs: 60_000 });
  });

  await step('sign-in', [a, b], async () => {
    await signIn(a);
    await signIn(b);
  });

  await step('write-note', [a], async () => {
    await a.click(byLabelPrefix('New Note'), { label: 'New Note button' });
    await a.click(`document.querySelector('.monaco-editor .view-lines')`, {
      label: 'note editor',
    });
    await a.insertText(
      `Smoke test ${token}\n\nWritten by the smoke-test-in-vm skill.`
    );
    await a.waitFor(noteInList, { label: 'new note in the list' });
  });

  await step('sync-to-other-instance', [b], () =>
    b.waitFor(noteInList, {
      label: `note ${token} on instance b`,
      timeoutMs: SYNC_TIMEOUT_MS,
    })
  );

  await step('sign-out', [a], () => signOut(a));

  await step('sign-in-again', [a], () => signIn(a));

  await step('note-survives-sign-out', [a], () =>
    a.waitFor(noteInList, {
      label: `note ${token} after signing back in`,
      timeoutMs: SYNC_TIMEOUT_MS,
    })
  );
} catch {
  failed = true;
} finally {
  // Best effort, so the test account doesn't fill up with smoke notes.
  await trashNote(a).catch((error) =>
    record(`WARN  cleanup: could not trash ${token}: ${error.message}`)
  );
  a.close();
  b.close();
}

process.exit(failed ? 1 : 0);
