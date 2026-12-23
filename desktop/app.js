'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  Menu,
  session,
  nativeTheme,
} = require('electron');

const path = require('path');
const windowStateKeeper = require('electron-window-state');

const config = require('./config');
const createMenuTemplate = require('./menus');
const importNotes = require('./evernote-import');
const platform = require('./detect/platform');
const updater = require('./updater');
const { isDev } = require('./env');
const contextMenu = require('./context-menu');
const { fileUrlForPath, guardFileRequests } = require('./file-guard');

require('module').globalPaths.push(path.resolve(path.join(__dirname)));

const externalProtocols = ['http:', 'https:', 'mailto:'];

/**
 * Opens a URL in the user's default app, but only for web and mail links
 *
 * @param {string} url URL requested by the renderer
 */
const openExternalUrl = (url) => {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return;
  }

  if (externalProtocols.includes(parsed.protocol)) {
    shell.openExternal(parsed.href);
  }
};

/**
 * Whether a URL is the WordPress.com OAuth authorize page that the
 * renderer's "Log in with WordPress.com" button sends us to
 *
 * @param {string} url URL requested by the renderer
 * @returns {boolean} whether the URL is the authorize page
 */
const isWordPressAuthorizeUrl = (url) => {
  try {
    const { origin, pathname, username, password } = new URL(url);
    return (
      origin === 'https://public-api.wordpress.com' &&
      pathname === '/oauth2/authorize' &&
      !username &&
      !password
    );
  } catch (e) {
    return false;
  }
};

module.exports = function main() {
  // Keep a global reference of the window object, if you don't, the window will
  // be closed automatically when the JavaScript object is GCed.
  let mainWindow = null;
  let isAuthenticated;
  let shouldQuit = false;

  // Checks to see if the application was asked to quit instead of just close the window
  // we then use this variable to check if we should quit the app.
  // Important for MacOS so it will quit when pressing CMD+Q
  app.on('before-quit', () => {
    shouldQuit = true;
  });

  // Fixes rendering bug on Linux when sandbox === true (Electron 11.0)
  if (process.platform === 'linux') {
    app.disableHardwareAcceleration();
  }

  app.on('will-finish-launching', function () {
    setTimeout(updater.ping.bind(updater), config.updater.delay);
    app.on('open-url', function (event, url) {
      event.preventDefault();
      if (url.startsWith('simplenote://auth')) {
        mainWindow.webContents.send('wpLogin', url);
      } else if (url.startsWith('simplenote://login')) {
        mainWindow.webContents.send('tokenLogin', url);
      }
    });
  });

  const appFolder = path.join(__dirname, '..', 'dist');
  const url =
    // DEV_SERVER is a string: the Makefile passes "false" by default
    isDev && process.env.DEV_SERVER === 'true'
      ? 'http://localhost:4000' // TODO: find a solution to use host and port based on make config.
      : fileUrlForPath(path.join(appFolder, 'index.html'));

  const activateWindow = function () {
    // Only allow a single window
    // to be open at any given time
    if (mainWindow) {
      return;
    }

    const mainWindowState = windowStateKeeper({
      defaultWidth: 1024,
      defaultHeight: 768,
    });

    mainWindow = new BrowserWindow({
      backgroundColor: '#fff',
      x: mainWindowState.x,
      y: mainWindowState.y,
      width: mainWindowState.width,
      height: mainWindowState.height,
      minWidth: 370,
      minHeight: 520,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, './preload.js'),
      },
    });

    // and load the index of the app.
    if (typeof mainWindow.loadURL === 'function') {
      mainWindow.loadURL(url);
    } else {
      mainWindow.loadUrl(url);
    }

    contextMenu(mainWindow);

    if (
      'test' !== process.env.NODE_ENV &&
      (isDev || process.argv.includes('--devtools'))
    ) {
      mainWindow.openDevTools({
        mode: 'detach',
      });
    }

    // Configure and set the application menu
    const menuTemplate = createMenuTemplate();
    const appMenu = Menu.buildFromTemplate(menuTemplate, mainWindow);
    Menu.setApplicationMenu(appMenu);

    ipcMain.on('appStateUpdate', function (event, args) {
      const settings = args['settings'] || {};
      isAuthenticated = settings && 'accountName' in settings;
      Menu.setApplicationMenu(
        Menu.buildFromTemplate(createMenuTemplate(args), mainWindow)
      );
      if ('theme' in settings) {
        nativeTheme.themeSource = settings.theme;
      }
    });

    ipcMain.on('clearCookies', function () {
      // Removes any cookies stored in the app. We're particularly interested in
      // removing the WordPress.com cookies that may have been set during sign in.
      session.defaultSession.cookies.get({}, (error, cookies) => {
        cookies.forEach((cookie) => {
          // Reconstruct the url to pass to the cookies.remove function
          let cookieUrl = '';
          cookieUrl += cookie.secure ? 'https://' : 'http://';
          cookieUrl += cookie.domain.charAt(0) === '.' ? 'www' : '';
          cookieUrl += cookie.domain;
          cookieUrl += cookie.path;

          session.defaultSession.cookies.remove(
            cookieUrl,
            cookie.name,
            () => {} // Ignore callback
          );
        });
      });
      mainWindow.reload();
    });

    ipcMain.on('setAutoHideMenuBar', function (event, autoHideMenuBar) {
      mainWindow.setAutoHideMenuBar(autoHideMenuBar || false);
      mainWindow.setMenuBarVisibility(!autoHideMenuBar);
    });

    ipcMain.on('wpLogin', function (event, wpLoginUrl) {
      if (
        event.senderFrame !== mainWindow.webContents.mainFrame ||
        !isWordPressAuthorizeUrl(wpLoginUrl)
      ) {
        return;
      }

      openExternalUrl(wpLoginUrl);
    });

    ipcMain.on('importNotes', function (event, filePath) {
      if (event.senderFrame !== mainWindow.webContents.mainFrame) {
        return;
      }

      importNotes(filePath, mainWindow);
    });

    ipcMain.on('reload', function () {
      mainWindow.reload();
    });

    mainWindowState.manage(mainWindow);

    mainWindow.webContents.setWindowOpenHandler((details) => {
      openExternalUrl(details.url);
      return { action: 'deny' };
    });

    // Disables navigation for app window drag and drop
    mainWindow.webContents.on('will-navigate', (event) =>
      event.preventDefault()
    );

    // Fullscreen should be disabled on launch
    if (platform.isOSX()) {
      mainWindow.on('close', () => {
        mainWindow.setFullScreen(false);
      });
    } else {
      mainWindow.setFullScreen(false);
    }

    // When we receive a close event prevent the window from closing and
    // tell the app to check for unsynchronized notes.
    mainWindow.on('close', (event) => {
      if (isAuthenticated) {
        event.preventDefault();
        mainWindow.webContents.send('appCommand', { action: 'closeWindow' });
      }
    });

    // Once the app has dealt with unsynchronized notes close the window.
    // If we are on OSX do not close the app. All other OS's close the app.
    ipcMain.on('reallyCloseWindow', () => {
      // On OSX we potentially have an ipc listerner that does not have a mainWindow.
      mainWindow && mainWindow.destroy();
      if (!platform.isOSX() || shouldQuit) {
        app.exit(0);
      }
      shouldQuit = false;
    });

    // Emitted when the window is closed.
    mainWindow.on('closed', function () {
      // Dereference the window object, usually you would store windows
      // in an array if your app supports multi windows, this is the time
      // when you should delete the corresponding element.
      mainWindow = null;
    });

    // wait until window is presentable
    mainWindow.once('ready-to-show', mainWindow.show);
  };

  const gotTheLock = app.requestSingleInstanceLock();

  app.on('second-instance', (e, argv) => {
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }

    if (process.platform === 'darwin') {
      // macOS communicates deep-linking via the `open-url` event (see above)
      // but we might still end up with this message so ignore it if we do
      return;
    }
    // Protocol handler for platforms other than macOS
    // argv: An array of the second instance’s (command line / deep linked) arguments
    // The last index of argv is the full deeplink url (simplenote://SOME_URL)
    if (argv[argv.length - 1].startsWith('simplenote://auth')) {
      mainWindow.webContents.send('wpLogin', argv[argv.length - 1]);
    } else if (argv[argv.length - 1].startsWith('simplenote://login')) {
      mainWindow.webContents.send('tokenLogin', argv[argv.length - 1]);
    }
  });

  if (!gotTheLock) {
    return app.quit();
  }

  if (!app.isDefaultProtocolClient('simplenote')) {
    // Define custom protocol handler. This allows for deeplinking into the app from simplenote://
    app.setAsDefaultProtocolClient('simplenote');
  }

  // Quit when all windows are closed.
  app.on('window-all-closed', function () {
    // On OS X it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('browser-window-created', function (event, window) {
    window.webContents.on('did-finish-load', () => {
      // Disable drag and drop operations on the window
      window.webContents.executeJavaScript(
        "document.addEventListener('dragover', event => event.preventDefault());"
      );
      window.webContents.executeJavaScript(
        "document.addEventListener('drop', event => event.preventDefault());"
      );
    });
  });

  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  app.on('ready', () => guardFileRequests(session.defaultSession, appFolder));
  app.on('ready', activateWindow);
  app.on('ready', () => app.setAppUserModelId('com.automattic.simplenote'));
  app.on('activate', activateWindow);
};
