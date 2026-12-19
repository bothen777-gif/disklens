'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');
const { execFile } = require('child_process');
const { rulesMeta } = require('./rules');

let win = null;
let worker = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 1024, minHeight: 640,
    title: 'DiskLens 磁盘透视',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0B1220' : '#F8FAFC',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  win.setMenu(null);
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // 外部链接用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 15000, maxBuffer: 4 << 20, ...opts }, (err, stdout) => resolve({ err, stdout: stdout || '' }));
  });
}

async function statfs(p) {
  try { const s = await fs.promises.statfs(p); return { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; }
  catch { return null; }
}

async function listDrives() {
  if (process.platform === 'win32') {
    const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace,FileSystem | ConvertTo-Json -Compress";
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
    let items = [];
    try { const j = JSON.parse(stdout.trim()); items = Array.isArray(j) ? j : [j]; } catch { /* 回退 */ }
    const sysDrive = (process.env.SystemDrive || 'C:').toUpperCase();
    if (items.length) {
      return items.filter((d) => d && d.Size).map((d) => ({
        path: d.DeviceID + '\\', id: d.DeviceID, label: d.VolumeName || '',
        type: ({ 2: 'removable', 3: 'local', 4: 'network', 5: 'cdrom' })[d.DriveType] || 'local',
        fs: d.FileSystem || '', total: Number(d.Size) || 0, free: Number(d.FreeSpace) || 0,
        system: d.DeviceID.toUpperCase() === sysDrive
      }));
    }
    const out = [];
    for (const L of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      const p = L + ':\\';
      const s = await statfs(p);
      if (s && s.total) out.push({ path: p, id: L + ':', label: '', type: 'local', fs: '', ...s, system: (L + ':') === sysDrive });
    }
    return out;
  }
  // macOS / Linux
  const cands = ['/'];
  for (const base of ['/Volumes', '/media', '/mnt', '/run/media']) {
    try {
      for (const n of await fs.promises.readdir(base)) {
        const p = path.join(base, n);
        if (base === '/media' || base === '/run/media') {
          try { for (const m of await fs.promises.readdir(p)) cands.push(path.join(p, m)); } catch { cands.push(p); }
        } else cands.push(p);
      }
    } catch { /* 无此目录 */ }
  }
  const out = [];
  for (const p of cands) {
    const s = await statfs(p);
    if (s && s.total) out.push({ path: p, id: p === '/' ? '/' : path.basename(p), label: p === '/' ? '系统磁盘' : '', type: 'local', fs: '', ...s, system: p === '/' });
  }
  return out;
}

async function isAdmin() {
  if (process.platform !== 'win32') return typeof process.getuid === 'function' && process.getuid() === 0;
  const { err } = await run('net', ['session']);
  return !err;
}

function stopWorker() {
  if (worker) { worker.terminate().catch(() => {}); worker = null; }
}

app.whenReady().then(() => {
  ipcMain.handle('rules:get', () => rulesMeta());
  ipcMain.handle('drives:list', async () => process.env.DISKLENS_DEV_STRIP
    ? [{ path: process.env.DISKLENS_DEV_STRIP, id: 'C:', label: '', type: 'local', fs: 'NTFS', total: 512e9, free: 38e9, system: true }, { path: '/tmp', id: 'D:', label: '资料', type: 'local', fs: 'NTFS', total: 1e12, free: 420e9, system: false }]
    : listDrives());
  ipcMain.handle('app:isAdmin', () => isAdmin());
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));

  ipcMain.handle('scan:start', (_e, root) => {
    stopWorker();
    const w = new Worker(path.join(__dirname, 'scanner-worker.js').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep), { workerData: { root, topN: 2000, strip: process.env.DISKLENS_DEV_STRIP || '' } });
    worker = w;
    w.on('message', (m) => {
      if (worker !== w || !win || win.isDestroyed()) return;
      if (m.type === 'progress') win.webContents.send('scan:progress', m);
      else {
        win.webContents.send(m.type === 'done' ? 'scan:done' : 'scan:error', m);
        w.terminate().catch(() => {}); worker = null;
      }
    });
    w.on('error', (e) => { if (worker === w && win) win.webContents.send('scan:error', { message: String(e.message || e) }); worker = null; });
    return true;
  });
  ipcMain.handle('scan:cancel', () => { if (worker) worker.postMessage('cancel'); return true; });

  ipcMain.handle('file:reveal', (_e, p) => { shell.showItemInFolder(p); return true; });

  ipcMain.handle('file:trash', async (_e, paths) => {
    const results = [];
    for (const p of paths) {
      try { await shell.trashItem(p); results.push({ path: p, ok: true }); }
      catch (e) { results.push({ path: p, ok: false, error: String(e.message || e) }); }
    }
    return results;
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: '选择要扫描的文件夹', properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('app:relaunchAdmin', async () => {
    if (process.platform !== 'win32') return false;
    const exe = process.execPath;
    const args = app.isPackaged ? [] : [app.getAppPath()];
    const argList = args.length ? ` -ArgumentList '${args.map((a) => '"' + a + '"').join(' ').replace(/'/g, "''")}'` : '';
    const cmd = `Start-Process -FilePath '${exe.replace(/'/g, "''")}'${argList} -Verb RunAs`;
    const { err } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd]);
    if (err) return false; // 用户在 UAC 中点了“否”
    app.quit();
    return true;
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { stopWorker(); if (process.platform !== 'darwin') app.quit(); });
