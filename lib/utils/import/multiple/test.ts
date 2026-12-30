import MultipleImporter from './';

const makeFile = (name: string, content: string) =>
  new File([content], name, { lastModified: 1700000000000 });

const makeSimplenoteJson = (...contents: string[]) =>
  JSON.stringify({
    activeNotes: contents.map((content) => ({ content })),
    trashedNotes: [],
  });

const flush = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('MultipleImporter', () => {
  it('emits an error when no files are provided', () => {
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(jest.fn(), {}, jest.fn());
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes(null);

    expect(events).toEqual([['error', 'No files to import.']]);
  });

  it('continues importing remaining text files when one exceeds 1 MB', async () => {
    const notes: Array<{ content: string }> = [];
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(
      (note) => notes.push(note),
      {},
      jest.fn()
    );
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes([
      makeFile('a.txt', 'note a'),
      makeFile('large.txt', 'x'.repeat(1000001)),
      makeFile('c.txt', 'note c'),
      makeFile('d.md', 'note d'),
    ]);
    await flush();

    expect(notes).toHaveLength(3);
    expect(events).toEqual([
      ['error', 'File should be less than 1 MB.'],
      ['complete', 3],
    ]);
  });

  it('continues importing remaining JSON files after an invalid JSON file', async () => {
    const notes: Array<{ content: string }> = [];
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(
      (note) => notes.push(note),
      {},
      jest.fn()
    );
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes([
      makeFile('bad.json', '{invalid'),
      makeFile('good.json', makeSimplenoteJson('note 1', 'note 2')),
    ]);
    await flush();

    expect(notes).toHaveLength(2);
    expect(events).toEqual([
      ['error', 'Invalid JSON file.'],
      ['complete', 2],
    ]);
  });

  it('continues importing remaining JSON files after an oversized JSON file', async () => {
    const notes: Array<{ content: string }> = [];
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(
      (note) => notes.push(note),
      {},
      jest.fn()
    );
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes([
      makeFile('large.json', 'x'.repeat(5000001)),
      makeFile('good.json', makeSimplenoteJson('note 1', 'note 2')),
    ]);
    await flush();

    expect(notes).toHaveLength(2);
    expect(events).toEqual([
      ['error', 'File should be less than 5 MB.'],
      ['complete', 2],
    ]);
  });

  it('emits complete once after all valid files finish', async () => {
    const notes: Array<{ content: string }> = [];
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(
      (note) => notes.push(note),
      {},
      jest.fn()
    );
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes([
      makeFile('a.txt', 'note a'),
      makeFile('c.txt', 'note c'),
    ]);
    await flush();

    expect(notes).toHaveLength(2);
    expect(events).toEqual([['complete', 2]]);
  });

  it('does not emit complete when all files fail', async () => {
    const notes: Array<{ content: string }> = [];
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(
      (note) => notes.push(note),
      {},
      jest.fn()
    );
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes([
      makeFile('bad1.json', '{invalid'),
      makeFile('bad2.json', '{invalid'),
    ]);
    await flush();

    expect(notes).toHaveLength(0);
    expect(events).toEqual([
      ['error', 'Invalid JSON file.'],
      ['error', 'Invalid JSON file.'],
    ]);
  });

  it('emits complete with 0 notes for a valid empty JSON export', async () => {
    const notes: Array<{ content: string }> = [];
    const events: Array<[string, unknown]> = [];
    const importer = new MultipleImporter(
      (note) => notes.push(note),
      {},
      jest.fn()
    );
    importer.on('status', (type, arg) => events.push([type, arg]));

    importer.importNotes([makeFile('empty.json', makeSimplenoteJson())]);
    await flush();

    expect(notes).toHaveLength(0);
    expect(events).toEqual([['complete', 0]]);
  });
});
