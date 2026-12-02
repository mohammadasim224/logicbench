'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const FILE_FILTERS = [
  { name: 'LogicBench Circuit', extensions: ['lgc'] },
  { name: 'JSON', extensions: ['json'] },
  { name: 'All files', extensions: ['*'] },
];

let win = null;
let dirty = false;
let forceClose = false;
let pendingOpenPath = null;

function findArgFile(argv) {
  for (const a of argv.slice(1)) {
    if (/\.(lgc|json)$/i.test(a) && !a.startsWith('-') && fs.existsSync(a)) {
      return path.resolve(a);
    }
  }
  return null;
}

function sendOpenFile(filePath) {
  if (!win || win.isDestroyed()) return;
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    win.webContents.send('open-file', { path: filePath, content });
  } catch (err) {
    dialog.showErrorBox('Could not open file', `${filePath}\n\n${err.message}`);
  }
}

function send(cmd) {
  if (win && !win.isDestroyed()) win.webContents.send('menu', cmd);
}

function item(label, command, accelerator, extra) {
  return Object.assign(
    { label, accelerator, click: () => send(command) },
    extra || {}
  );
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [];

  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        item('About LogicBench', 'about'),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  template.push({
    label: 'File',
    submenu: [
      item('New', 'new', 'CmdOrCtrl+N'),
      item('Free Build (blank canvas, all parts)', 'freeBuild'),
      item('Open…', 'open', 'CmdOrCtrl+O'),
      item('Save', 'save', 'CmdOrCtrl+S'),
      item('Save As…', 'saveAs', 'CmdOrCtrl+Shift+S'),
      item('Export as PNG…', 'exportPng', 'CmdOrCtrl+E'),
      item('Make Chip from Circuit…', 'makeChip', 'CmdOrCtrl+Shift+K'),
      { type: 'separator' },
      ...(isMac ? [] : [{ label: 'Exit', role: 'quit' }]),
    ].filter((i, idx, arr) => !(i.type === 'separator' && idx === arr.length - 1)),
  });

  template.push({
    label: 'Edit',
    submenu: [
      item('Undo', 'undo', 'CmdOrCtrl+Z'),
      item('Redo', 'redo', 'CmdOrCtrl+Y'),
      item('Redo (alt)', 'redo', 'CmdOrCtrl+Shift+Z', { visible: false }),
      { type: 'separator' },
      item('Cut', 'cut', 'CmdOrCtrl+X'),
      item('Copy', 'copy', 'CmdOrCtrl+C'),
      item('Paste', 'paste', 'CmdOrCtrl+V'),
      item('Duplicate', 'duplicate', 'CmdOrCtrl+D'),
      item('Delete', 'delete', 'Delete'),
      { type: 'separator' },
      item('Rotate Right', 'rotateCW', 'R', { registerAccelerator: false }),
      item('Rotate Left', 'rotateCCW', 'Shift+R', { registerAccelerator: false }),
      { type: 'separator' },
      item('Select All', 'selectAll', 'CmdOrCtrl+A'),
    ],
  });

  template.push({
    label: 'View',
    submenu: [
      item('Zoom In', 'zoomIn', 'CmdOrCtrl+='),
      item('Zoom In (alt)', 'zoomIn', 'CmdOrCtrl+Plus', { visible: false }),
      item('Zoom Out', 'zoomOut', 'CmdOrCtrl+-'),
      item('Reset Zoom', 'zoomReset', 'CmdOrCtrl+0'),
      item('Fit to Window', 'fit', 'CmdOrCtrl+1'),
      item('Toggle Grid', 'toggleGrid', 'CmdOrCtrl+G'),
      {
        label: 'Theme',
        submenu: [
          item('Light Mode', 'themeLight'),
          item('Dark Mode', 'themeDark'),
          item('Auto (match computer)', 'themeAuto'),
          { type: 'separator' },
          item('Cycle Theme', 'toggleTheme', 'CmdOrCtrl+T'),
        ],
      },
      item('Sound Effects On/Off', 'toggleSound', 'CmdOrCtrl+M'),
      { type: 'separator' },
      { role: 'togglefullscreen' },
      { role: 'toggleDevTools' },
    ],
  });

  template.push({
    label: 'Simulation',
    submenu: [
      item('Pause/Resume Clocks', 'toggleRun', 'F5'),
      item('Reset Simulation', 'resetSim', 'Shift+F5'),
      { type: 'separator' },
      item('Truth Table…', 'truthTable', 'CmdOrCtrl+K'),
    ],
  });

  template.push({
    label: 'Learn',
    submenu: [
      item('Welcome Screen', 'welcome'),
      item('Free Build', 'freeBuild'),
      item('Example Circuits…', 'examples', 'CmdOrCtrl+Shift+E'),
      item('Challenges…', 'challenges', 'CmdOrCtrl+Shift+C'),
    ],
  });

  template.push({
    label: 'Help',
    submenu: [
      item('Keyboard Shortcuts', 'shortcuts', 'F1'),
      ...(isMac ? [] : [item('About LogicBench', 'about')]),
    ],
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  forceClose = false;
  dirty = false;
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'LogicBench',
    backgroundColor: '#1b1e24',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  // No popups; no navigation away from the app (e.g. dropping a file on the window).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.webContents.on('did-finish-load', () => {
    if (pendingOpenPath) {
      const p = pendingOpenPath;
      pendingOpenPath = null;
      sendOpenFile(p);
    }
  });

  win.on('close', (e) => {
    if (!dirty || forceClose) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      title: 'LogicBench',
      message: 'Save changes to this circuit before closing?',
      detail: 'Your changes will be lost if you do not save them.',
    });
    if (choice === 0) {
      send('saveAndClose');
    } else if (choice === 1) {
      forceClose = true;
      win.close();
    }
  });

  win.on('closed', () => {
    win = null;
  });
}

// ---- IPC ----

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: FILE_FILTERS,
  });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  const content = await fs.promises.readFile(p, 'utf8');
  return { path: p, content };
});

async function saveAs(content, name) {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: name || 'Untitled.lgc',
    filters: FILE_FILTERS,
  });
  if (r.canceled || !r.filePath) return null;
  let p = r.filePath;
  if (!path.extname(p)) p += '.lgc';
  await fs.promises.writeFile(p, content, 'utf8');
  return p;
}

ipcMain.handle('file:save', async (_e, { path: p, content, name }) => {
  if (!p) return saveAs(content, name);
  await fs.promises.writeFile(p, content, 'utf8');
  return p;
});

ipcMain.handle('file:saveAs', (_e, { content, name }) => saveAs(content, name));

ipcMain.handle('file:exportPng', async (_e, { dataUrl, name }) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: name || 'circuit.png',
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return null;
  let p = r.filePath;
  if (!path.extname(p)) p += '.png';
  const base64 = String(dataUrl).replace(/^data:image\/png;base64,/, '');
  await fs.promises.writeFile(p, Buffer.from(base64, 'base64'));
  return p;
});

ipcMain.handle('app:confirmDiscard', async (_e, name) => {
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    title: 'LogicBench',
    message: `Save changes to ${name || 'this circuit'}?`,
    detail: 'Your changes will be lost if you do not save them.',
  });
  return ['save', 'discard', 'cancel'][r.response];
});

ipcMain.on('app:setDirty', (_e, v) => {
  dirty = !!v;
});

ipcMain.on('app:close', () => {
  forceClose = true;
  if (win && !win.isDestroyed()) win.close();
});

// ---- lifecycle ----

pendingOpenPath = findArgFile(process.argv.slice(app.isPackaged ? 0 : 1));

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// macOS file association / drop on dock icon
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (win && win.webContents && !win.webContents.isLoading()) sendOpenFile(p);
  else pendingOpenPath = p;
});
