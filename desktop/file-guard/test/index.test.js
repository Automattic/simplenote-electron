/**
 * @jest-environment node
 */
const path = require('path');
const {
  fileUrlForPath,
  guardFileRequests,
  isFileUrlInFolder,
} = require('../index');

describe('isFileUrlInFolder', () => {
  const folder =
    '/Applications/Simplenote.app/Contents/Resources/app.asar/dist';
  const base = 'file://' + folder;
  const allowed = (url) => isFileUrlInFolder(url, folder, path.posix);

  it('allows files inside the folder', () => {
    expect(allowed(`${base}/index.html`)).toBe(true);
    expect(allowed(`${base}/fonts/a%20font.woff2`)).toBe(true);
    expect(allowed(`${base}/index.html?x=1#y`)).toBe(true);
  });

  it('blocks files outside the folder', () => {
    expect(allowed('file:///tmp/notes.txt')).toBe(false);
    expect(allowed('file:///Users/someone/Documents/notes.txt')).toBe(false);
    expect(allowed(`file://${folder}-other/index.html`)).toBe(false);
    expect(allowed(base)).toBe(false);
    expect(allowed(`${base}/`)).toBe(false);
  });

  it('blocks paths that climb out of the folder', () => {
    expect(allowed(`${base}/../../../../../tmp/notes.txt`)).toBe(false);
    expect(
      allowed(`${base}/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/tmp/notes.txt`)
    ).toBe(false);
    expect(allowed(`${base}/..%2f..%2f..%2ftmp%2fnotes.txt`)).toBe(false);
  });

  it('blocks other hosts and schemes', () => {
    expect(allowed(`file://server${folder}/index.html`)).toBe(false);
    expect(allowed('https://example.com/dist/index.html')).toBe(false);
    expect(allowed('not a url')).toBe(false);
  });

  describe('on Windows', () => {
    const winFolder =
      'C:\\Program Files\\Simplenote\\resources\\app.asar\\dist';
    const winAllowed = (url) => isFileUrlInFolder(url, winFolder, path.win32);

    it('allows files inside the folder, ignoring case', () => {
      expect(
        winAllowed(
          'file:///C:/Program%20Files/Simplenote/resources/app.asar/dist/index.html'
        )
      ).toBe(true);
      expect(
        winAllowed(
          'file:///c:/program%20files/simplenote/resources/app.asar/dist/app.js'
        )
      ).toBe(true);
    });

    it('blocks other folders, drives and network shares', () => {
      expect(winAllowed('file:///C:/Users/someone/Documents/notes.txt')).toBe(
        false
      );
      expect(
        winAllowed(
          'file:///D:/Program%20Files/Simplenote/resources/app.asar/dist/index.html'
        )
      ).toBe(false);
      expect(winAllowed('file://server/share/index.html')).toBe(false);
      expect(
        winAllowed(
          'file:///C:/Program%20Files/Simplenote/resources/app.asar/dist/..%5C..%5Cnotes.txt'
        )
      ).toBe(false);
    });
  });
});

describe('fileUrlForPath', () => {
  // the page URL the app loads must pass the guard for wherever it's
  // installed, and the page's neighbors must not
  const installs = [
    [path.posix, '/Applications/Simplenote.app/Contents/Resources/app.asar'],
    [path.posix, '/opt/Simple note/resources/app.asar'],
    [path.posix, '/tmp/.mount_Simple#1?x/resources/app.asar'],
    [path.posix, '/home/zoë/apps/50%25 off/a%2e%2e/resources/app.asar'],
    [path.posix, '/opt/back\\slash/resources/app.asar'],
    [path.win32, 'C:\\Program Files\\Simplenote\\resources\\app.asar'],
    [
      path.win32,
      'C:\\Users\\Zoë Ü\\AppData\\Local\\Programs\\simplenote\\resources\\app.asar',
    ],
    [path.win32, 'C:\\a#b?c%41\\resources\\app.asar'],
    [path.win32, '\\\\server\\home\\me\\simplenote\\resources\\app.asar'],
  ];

  it.each(installs)('round-trips the app page (%#)', (pathApi, install) => {
    const folder = pathApi.join(install, 'dist');
    const page = fileUrlForPath(pathApi.join(folder, 'index.html'), pathApi);

    expect(isFileUrlInFolder(page, folder, pathApi)).toBe(true);
    expect(
      isFileUrlInFolder(new URL('app.js', page).href, folder, pathApi)
    ).toBe(true);
    expect(
      isFileUrlInFolder(
        new URL('../desktop/app.js', page).href,
        folder,
        pathApi
      )
    ).toBe(false);
    expect(
      isFileUrlInFolder(
        new URL('../../../../../../x', page).href,
        folder,
        pathApi
      )
    ).toBe(false);
  });

  it('encodes characters that have a meaning in URLs', () => {
    expect(fileUrlForPath('/opt/a#b?c%d/index.html', path.posix)).toBe(
      'file:///opt/a%23b%3Fc%25d/index.html'
    );
    expect(fileUrlForPath('\\\\server\\share\\index.html', path.win32)).toBe(
      'file://server/share/index.html'
    );
  });
});

describe('guardFileRequests', () => {
  it('cancels file:// requests outside the folder', () => {
    let filter;
    let listener;
    const session = {
      webRequest: {
        onBeforeRequest: (f, l) => {
          filter = f;
          listener = l;
        },
      },
    };

    guardFileRequests(session, path.resolve('/app/dist'));
    expect(filter).toEqual({ urls: ['file://*/*'] });

    const decide = (url) => {
      let result;
      listener({ url }, (response) => (result = response));
      return result;
    };
    expect(decide('file:///app/dist/index.html')).toEqual({ cancel: false });
    expect(decide('file:///tmp/notes.txt')).toEqual({ cancel: true });
  });
});
