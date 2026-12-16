const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');

let mainWindow = null;
let agentProcess = null;

function loadConfig() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
    return cfg;
  } catch {
    return { serverUrl: 'ws://localhost:3000/ws' };
  }
}

function getWebUrl(wsUrl) {
  return wsUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/ws$/, '');
}

app.whenReady().then(() => {
  const cfg = loadConfig();
  agentProcess = fork(path.join(__dirname, 'agent.js'));

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    title: 'RemoteDesk',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(getWebUrl(cfg.serverUrl));
});

app.on('window-all-closed', () => {
  if (agentProcess) agentProcess.kill();
  if (process.platform !== 'darwin') app.quit();
});
