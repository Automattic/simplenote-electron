import EvernoteImporter from './';

describe('EvernoteImporter', () => {
  describe('getConvertedDate', () => {
    let dateNowSpy;
    let importer;

    beforeAll(() => {
      dateNowSpy = jest
        .spyOn(Date, 'now')
        .mockImplementation(() => 1542312140788);
    });

    beforeEach(() => {
      importer = new EvernoteImporter({ noteBucket: {}, tagBucket: {} });
    });

    afterAll(() => {
      dateNowSpy.mockRestore();
    });

    it('should return a Unix timestamp, given an un-delimited ISO string', () => {
      const convertedDate = importer.getConvertedDate('20181008T172440Z');
      expect(convertedDate).toBe(1539019480);
    });

    it('should fall back to the current Unix timestamp', () => {
      const fallbackDate = importer.getConvertedDate('broken-timestamp');
      expect(fallbackDate).toBe(1542312140.788);
    });
  });

  describe('importNotes', () => {
    const realElectron = window.electron;
    let importer: EvernoteImporter;
    let statuses: unknown[][];

    beforeEach(() => {
      importer = new EvernoteImporter(jest.fn(), {}, jest.fn());
      statuses = [];
      importer.on('status', (...args) => statuses.push(args));
      window.electron = {
        importEvernote: jest.fn(() => true),
        receive: jest.fn(),
        removeListener: jest.fn(),
      } as unknown as typeof window.electron;
    });

    afterEach(() => {
      window.electron = realElectron;
    });

    it('hands the chosen file to the desktop app', () => {
      const file = new File(['<en-export/>'], 'Notes.ENEX');
      importer.importNotes([file]);
      expect(window.electron.importEvernote).toHaveBeenCalledWith(file);
      expect(statuses).toEqual([]);
    });

    it('requires an .enex file', () => {
      importer.importNotes([new File([''], 'notes.txt')]);
      expect(window.electron.importEvernote).not.toHaveBeenCalled();
      expect(statuses).toEqual([
        ['error', 'An Evernote .enex file is required.'],
      ]);
    });

    it('reports an error when the desktop app cannot read the file', () => {
      (window.electron.importEvernote as jest.Mock).mockReturnValue(false);
      importer.importNotes([new File([''], 'notes.enex')]);
      expect(window.electron.removeListener).toHaveBeenCalledWith(
        'noteImportChannel'
      );
      expect(statuses).toEqual([
        ['error', 'Could not find Evernote export file.'],
      ]);
    });
  });
});
