// Minimal Chrome DevTools Protocol client for driving the Electron renderer.
// Inputs go through Input.* so React and Monaco see real events.
import { writeFile } from 'node:fs/promises';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function connect(port, { name, timeoutMs = 90_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const targets = await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
      ).json();
      const page = targets.find(
        (t) => t.type === 'page' && !t.url.startsWith('devtools://')
      );
      if (page) {
        const session = new Session(page.webSocketDebuggerUrl, name ?? port);
        await session.open();
        return session;
      }
      lastError = new Error('no page target yet');
    } catch (error) {
      lastError = error;
    }
    await sleep(1000);
  }
  throw new Error(
    `[${name ?? port}] no DevTools endpoint on port ${port}: ${lastError?.message}`
  );
}

class Session {
  #ws;
  #nextId = 1;
  #pending = new Map();
  #listeners = new Map();

  constructor(url, name) {
    this.url = url;
    this.name = name;
  }

  open() {
    return new Promise((resolve, reject) => {
      this.#ws = new WebSocket(this.url);
      this.#ws.addEventListener('open', resolve, { once: true });
      this.#ws.addEventListener('error', reject, { once: true });
      this.#ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method) {
          for (const listener of this.#listeners.get(message.method) ?? []) {
            listener(message.params);
          }
          return;
        }
        const pending = this.#pending.get(message.id);
        if (!pending) return;
        this.#pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      });
    });
  }

  send(method, params = {}) {
    const id = this.#nextId++;
    this.#ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) =>
      this.#pending.set(id, { resolve, reject })
    );
  }

  on(method, listener) {
    if (!this.#listeners.has(method)) this.#listeners.set(method, []);
    this.#listeners.get(method).push(listener);
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) {
      throw new Error(
        `[${this.name}] ${exceptionDetails.exception?.description ?? exceptionDetails.text}`
      );
    }
    return result.value;
  }

  // `expression` is evaluated in the page until it returns something truthy.
  // Nodes can't be returned by value, so they come back as `true`.
  async waitFor(expression, { label, timeoutMs = 30_000 } = {}) {
    const probe = `(() => { const v = (${expression}); return v instanceof Node ? true : v; })()`;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await this.evaluate(probe).catch(() => undefined);
      if (value) return value;
      await sleep(500);
    }
    throw new Error(
      `[${this.name}] timed out after ${timeoutMs / 1000}s waiting for ${label ?? expression}`
    );
  }

  // `finder` is a page expression returning an element (or null).
  async click(finder, { label, timeoutMs } = {}) {
    const point = await this.waitFor(
      `(() => {
        const el = ${finder};
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return null;
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`,
      { label: label ?? finder, timeoutMs }
    );
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', {
        type,
        ...point,
        button: 'left',
        clickCount: 1,
      });
    }
  }

  insertText(text) {
    return this.send('Input.insertText', { text });
  }

  async screenshot(path) {
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'png',
    });
    await writeFile(path, Buffer.from(data, 'base64'));
  }

  close() {
    this.#ws?.close();
  }
}
