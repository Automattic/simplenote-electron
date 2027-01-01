/**
 * @jest-environment node
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const importNotes = require('../index');

const enex = `<?xml version="1.0" encoding="UTF-8"?>
<en-export><note><title>A title</title><content><![CDATA[<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note><div>Body</div></en-note>]]></content><tag>a-tag</tag></note></en-export>`;

const run = (filePath) =>
  new Promise((resolve) => {
    const messages = [];
    const mainWindow = {
      webContents: {
        send: (channel, data) => {
          messages.push(data);
          if (data.complete || data.error) {
            resolve(messages);
          }
        },
      },
    };
    importNotes(filePath, mainWindow);
    setTimeout(() => resolve(messages), 1000);
  });

describe('importNotes', () => {
  let dir;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enex-'));
    fs.writeFileSync(path.join(dir, 'notes.enex'), enex);
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads notes from an absolute .enex path', async () => {
    const messages = await run(path.join(dir, 'notes.enex'));
    expect(messages).toEqual([
      { note: { content: 'A title\nBody', tags: ['a-tag'] } },
      { complete: true },
    ]);
  });

  it('keeps the whole of a long note', async () => {
    const body = 'long note '.repeat(15000) + 'the end';
    const filePath = path.join(dir, 'long.enex');
    fs.writeFileSync(filePath, enex.replace('Body', body));
    const [{ note }] = await run(filePath);
    expect(note.content).toBe(`A title\n${body}`);
  });

  it('ignores relative paths', async () => {
    expect(await run('notes.enex')).toEqual([]);
  });

  it('ignores files that are not .enex', async () => {
    expect(await run(path.join(dir, 'notes.txt'))).toEqual([]);
  });

  it('reports a missing file instead of throwing', async () => {
    expect(await run(path.join(dir, 'missing.enex'))).toEqual([
      { error: true },
    ]);
  });
});
