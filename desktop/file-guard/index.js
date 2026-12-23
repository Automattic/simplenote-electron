'use strict';

const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');

/**
 * Whether a file:// URL points inside the given folder
 *
 * @param {string} url URL the page requested
 * @param {string} folder absolute path the app is served from
 * @param {object} [pathApi] path module for the platform (for tests)
 * @returns {boolean} whether the URL is a file inside the folder
 */
const isFileUrlInFolder = (url, folder, pathApi = path) => {
  let filePath;
  try {
    filePath = fileURLToPath(url, { windows: pathApi === path.win32 });
  } catch (e) {
    // not a file: URL, or one with encoded separators
    return false;
  }

  const relative = pathApi.relative(folder, pathApi.resolve(filePath));
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith('..' + pathApi.sep) &&
    !pathApi.isAbsolute(relative)
  );
};

/**
 * The file:// URL for a path, encoded so that any character in the path
 * (spaces, #, ?, %, network shares on Windows) survives the round trip
 *
 * @param {string} filePath absolute path
 * @param {object} [pathApi] path module for the platform (for tests)
 * @returns {string} file:// URL
 */
const fileUrlForPath = (filePath, pathApi = path) =>
  pathToFileURL(filePath, { windows: pathApi === path.win32 }).href;

/**
 * Lets the app's pages load file:// URLs only from the app's own folder
 *
 * @param {Electron.Session} session session the app window uses
 * @param {string} folder absolute path the app is served from
 */
const guardFileRequests = (session, folder) => {
  session.webRequest.onBeforeRequest(
    { urls: ['file://*/*'] },
    (details, callback) => {
      callback({ cancel: !isFileUrlInFolder(details.url, folder) });
    }
  );
};

module.exports = { fileUrlForPath, guardFileRequests, isFileUrlInFolder };
