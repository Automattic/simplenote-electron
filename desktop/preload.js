const { contextBridge, ipcRenderer, remote, webUtils } = require('electron');

const validChannels = [
  'appCommand',
  'appStateUpdate',
  'clearCookies',
  'closeWindow',
  'editorCommand',
  'noteImportChannel',
  'reallyCloseWindow',
  'reload',
  'setAutoHideMenuBar',
  'tokenLogin',
  'wpLogin',
];

const electronAPI = {
  confirmLogout: (changes) => {
    const response = remote.dialog.showMessageBoxSync({
      type: 'warning',
      buttons: [
        'Export Unsynced Notes',
        "Don't Logout Yet",
        'Lose Changes and Logout',
      ],
      title: 'Unsynced Notes Detected',
      message:
        'Logging out will delete any unsynced notes. ' +
        'Do you want to continue or give it a little more time to finish trying to sync?\n\n' +
        changes,
    });

    switch (response) {
      case 0:
        return 'export';

      case 1:
        return 'reconsider';

      case 2:
        return 'logout';
    }
  },
  // Import an Evernote export the user chose or dropped, by its path on disk
  importEvernote: (file) => {
    const filePath = webUtils.getPathForFile(file);
    if (!filePath) {
      return false;
    }
    ipcRenderer.send('importNotes', filePath);
    return true;
  },
  send: (channel, data) => {
    // allowed channels
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    }
  },
  receive: (channel, callback) => {
    if (validChannels.includes(channel)) {
      const newCallback = (_, data) => callback(data);
      ipcRenderer.on(channel, newCallback);
    }
  },
  removeListener: (channel) => {
    if (validChannels.includes(channel)) {
      ipcRenderer.removeAllListeners(channel);
    }
  },
  isMac: process.platform === 'darwin',
  isLinux: process.platform === 'linux',
};

contextBridge.exposeInMainWorld('electron', electronAPI);

module.exports = {
  electronAPI: electronAPI,
};
