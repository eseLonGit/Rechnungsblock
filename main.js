// Rechnungsblock – Desktop-Programm (Electron, Hauptprozess)
// Speichert alle Daten als JSON-Dateien in einem frei wählbaren Ordner (z. B. OneDrive),
// legt abgeschlossene Dokumente als PDF ab, sichert täglich und vor jedem Update.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

if (process.env.RB_USERDATA) app.setPath('userData', process.env.RB_USERDATA); // nur für Tests

const COLLECTIONS = ['settings', 'draft', 'customers', 'items', 'invoices', 'texts'];
const KEEP_BACKUPS = 30;
const LOCK_STALE_MS = 3 * 60 * 1000;

let win = null;
let base = null;          // <gewählter Ordner>/Rechnungsblock
let lockTimer = null;
let updater = null;
let otherHostAtStart = null; // anderes Gerät, das beim Start noch aktiv war

/* ---------- Konfiguration (nur der Pfad zum Datenordner, liegt lokal) ---------- */
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');
function readCfg() { try { return JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); } catch { return {}; } }
function writeCfg(c) { fs.mkdirSync(path.dirname(cfgPath()), { recursive: true }); fs.writeFileSync(cfgPath(), JSON.stringify(c, null, 2)); }

/* ---------- Dateihilfen ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function retry(fn) { // Cloud-Programme sperren Dateien manchmal kurz
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (i >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      await sleep(150 * (i + 1));
    }
  }
}
async function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  await retry(() => fs.writeFileSync(tmp, data));
  await retry(() => fs.renameSync(tmp, file));
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
const dataDir = () => path.join(base, 'daten');
const colFile = n => path.join(dataDir(), n + '.json');
const safeName = s => String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 150);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

function loadAll() {
  const out = {};
  for (const n of COLLECTIONS) out[n] = readJson(colFile(n), n === 'settings' || n === 'draft' ? null : []);
  return out;
}

/* ---------- Sicherungen ---------- */
async function backup(label) {
  const dir = path.join(base, 'Sicherungen');
  const file = path.join(dir, safeName('Sicherung ' + label) + '.json');
  const all = loadAll();
  const payload = { app: 'rechnungsblock', v: 1, at: new Date().toISOString(), programmVersion: app.getVersion(), ...all };
  await writeAtomic(file, JSON.stringify(payload, null, 1));
  // Nur die neuesten Sicherungen behalten
  const files = fs.readdirSync(dir).filter(f => f.startsWith('Sicherung ') && f.endsWith('.json'))
    .map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  files.slice(KEEP_BACKUPS).forEach(x => { try { fs.unlinkSync(path.join(dir, x.f)); } catch {} });
  return file;
}
async function dailyBackup() {
  const hasData = COLLECTIONS.some(n => fs.existsSync(colFile(n)));
  if (!hasData) return;
  const file = path.join(base, 'Sicherungen', 'Sicherung ' + today() + '.json');
  if (!fs.existsSync(file)) await backup(today());
}

/* ---------- Sperre gegen gleichzeitige Nutzung auf zwei Geräten ---------- */
const lockFile = () => path.join(dataDir(), 'in-benutzung.json');
const me = () => ({ host: os.hostname(), user: os.userInfo().username, pid: process.pid });
function checkLock() {
  const l = readJson(lockFile(), null);
  if (!l) return null;
  const fresh = Date.now() - new Date(l.at).getTime() < LOCK_STALE_MS;
  if (fresh && l.host !== os.hostname()) return l.host;
  return null;
}
function touchLock() { writeAtomic(lockFile(), JSON.stringify({ ...me(), at: new Date().toISOString() })).catch(() => {}); }
function releaseLock() {
  try { const l = readJson(lockFile(), null); if (l && l.host === os.hostname() && l.pid === process.pid) fs.unlinkSync(lockFile()); } catch {}
}

/* ---------- Datenordner wählen ---------- */
function cloudCandidates() {
  const h = os.homedir(), c = [];
  const add = (label, p) => { if (p && fs.existsSync(p) && !c.some(x => x.p === p)) c.push({ label, p }); };
  add('OneDrive', process.env.OneDriveConsumer); add('OneDrive', process.env.OneDrive); add('OneDrive (Firma)', process.env.OneDriveCommercial);
  add('OneDrive', path.join(h, 'OneDrive'));
  add('Dropbox', path.join(h, 'Dropbox'));
  add('iCloud Drive', path.join(h, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'));
  add('Google Drive', path.join(h, 'Google Drive'));
  add('Google Drive', 'G:\\Meine Ablage'); add('Google Drive', 'G:\\My Drive');
  try { // macOS: ~/Library/CloudStorage/OneDrive-..., Dropbox, GoogleDrive-...
    const cs = path.join(h, 'Library', 'CloudStorage');
    for (const f of fs.readdirSync(cs)) add(f.split('-')[0].replace('GoogleDrive', 'Google Drive'), path.join(cs, f));
  } catch {}
  return c;
}
async function chooseDir(parent, first) {
  const cands = cloudCandidates();
  const buttons = [...cands.map(x => x.label + ' (' + x.p + ')'), 'Dokumente-Ordner', 'Anderen Ordner wählen …'];
  if (!first) buttons.push('Abbrechen');
  const r = await dialog.showMessageBox(parent, {
    type: 'question', title: 'Rechnungsblock – Datenordner',
    message: first ? 'Wo sollen deine Daten gespeichert werden?' : 'Neuen Datenordner wählen',
    detail: 'Empfehlung: ein Cloud-Ordner (z. B. OneDrive). Dann werden Kunden, Rechnungen und Sicherungen automatisch in der Cloud gesichert.\n\nDas Programm legt dort den Unterordner „Rechnungsblock“ an.',
    buttons, defaultId: 0, cancelId: first ? buttons.length - 1 : buttons.length - 1, noLink: true
  });
  if (!first && r.response === buttons.length - 1) return null;
  if (r.response < cands.length) return cands[r.response].p;
  if (r.response === cands.length) return app.getPath('documents');
  const pick = await dialog.showOpenDialog(parent, { title: 'Ordner für Rechnungsblock wählen', properties: ['openDirectory', 'createDirectory'] });
  if (pick.canceled || !pick.filePaths[0]) return first ? chooseDir(parent, first) : null;
  return pick.filePaths[0];
}
function setBase(parentDir) {
  base = path.basename(parentDir) === 'Rechnungsblock' ? parentDir : path.join(parentDir, 'Rechnungsblock');
  fs.mkdirSync(dataDir(), { recursive: true });
}

/* ---------- Fenster ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 920, minWidth: 820, minHeight: 600, title: 'Rechnungsblock', backgroundColor: '#f3f5fa',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'Datei', submenu: [
      { label: 'Datenordner öffnen', click: () => shell.openPath(base) },
      { type: 'separator' }, mac ? { role: 'close', label: 'Fenster schließen' } : { role: 'quit', label: 'Beenden' }] },
    { label: 'Bearbeiten', submenu: [
      { role: 'undo', label: 'Rückgängig' }, { role: 'redo', label: 'Wiederholen' }, { type: 'separator' },
      { role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' }] },
    { label: 'Ansicht', submenu: [
      { role: 'zoomIn', label: 'Größer' }, { role: 'zoomOut', label: 'Kleiner' }, { role: 'resetZoom', label: 'Normale Größe' },
      { type: 'separator' }, { role: 'togglefullscreen', label: 'Vollbild' }, { role: 'reload', label: 'Neu laden' }] },
    { label: 'Hilfe', submenu: [{ label: 'Version ' + app.getVersion(), enabled: false }, { role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' }] }
  ]));
}

/* ---------- Schnittstelle zur Oberfläche ---------- */
ipcMain.handle('rb:load', () => ({
  version: app.getVersion(), dataDir: base, data: loadAll(), otherHost: otherHostAtStart, platform: process.platform
}));
ipcMain.handle('rb:save', async (_e, name, json) => {
  if (!COLLECTIONS.includes(name)) throw new Error('Unbekannte Sammlung');
  await writeAtomic(colFile(name), json);
  return true;
});
// Abgeschlossene Dokumente: automatisch in die Ablage (z. B. Rechnungen/2026)
ipcMain.handle('rb:fileDoc', async (_e, { folder, name, bytes }) => {
  const parts = String(folder).split('/').map(safeName).filter(Boolean);
  const file = path.join(base, ...parts, safeName(name));
  await writeAtomic(file, Buffer.from(bytes));
  return file;
});
// Alles andere (Entwurf, Sicherung): Speichern-unter-Dialog
ipcMain.handle('rb:saveAs', async (_e, { name, bytes }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), safeName(name)) });
  if (r.canceled || !r.filePath) return null;
  await writeAtomic(r.filePath, Buffer.from(bytes));
  return r.filePath;
});
ipcMain.handle('rb:show', (_e, p) => { if (p && p.startsWith(base)) shell.showItemInFolder(p); });
ipcMain.handle('rb:openDir', () => shell.openPath(base));
ipcMain.handle('rb:backupNow', () => backup(today() + ' ' + new Date().toTimeString().slice(0, 5).replace(':', '-')));
ipcMain.handle('rb:changeDir', async () => {
  const p = await chooseDir(win, false);
  if (!p) return null;
  const oldBase = base, oldData = loadAll();
  setBase(p);
  if (base === oldBase) return base;
  const hasData = COLLECTIONS.some(n => fs.existsSync(colFile(n)));
  if (!hasData) { // Daten in den neuen Ordner mitnehmen
    for (const n of COLLECTIONS) if (oldData[n] != null) await writeAtomic(colFile(n), JSON.stringify(oldData[n], null, 1));
  }
  const cfg = readCfg(); cfg.dataDir = base; writeCfg(cfg);
  releaseLockAt(oldBase); touchLock();
  return base;
});
function releaseLockAt(b) { const keep = base; base = b; releaseLock(); base = keep; }
ipcMain.handle('rb:installUpdate', async () => {
  await backup('vor Update ' + today());
  releaseLock();
  if (updater) setImmediate(() => updater.quitAndInstall(false, true));
});
ipcMain.handle('rb:openUrl', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

/* ---------- Updates (GitHub Releases) ---------- */
function releasesUrl() {
  try {
    const t = fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const o = /owner:\s*(\S+)/.exec(t), r = /repo:\s*(\S+)/.exec(t);
    return o && r ? 'https://github.com/' + o[1] + '/' + r[1] + '/releases/latest' : null;
  } catch { return null; }
}
function setupUpdates() {
  if (!app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
    const mac = process.platform === 'darwin';
    updater.autoDownload = !mac;            // macOS ohne Apple-Signatur: nur Hinweis + Download-Link
    updater.autoInstallOnAppQuit = false;   // erst nach Sicherung installieren
    const send = m => win && win.webContents.send('rb:update', m);
    updater.on('update-available', i => send({ state: mac ? 'manual' : 'downloading', version: i.version, url: releasesUrl() }));
    updater.on('download-progress', p => send({ state: 'downloading', percent: Math.round(p.percent) }));
    updater.on('update-downloaded', i => send({ state: 'ready', version: i.version }));
    updater.on('error', () => {});
    updater.checkForUpdates().catch(() => {});
    setInterval(() => updater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000);
  } catch {}
}

/* ---------- Start ---------- */
if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    buildMenu();
    const cfg = readCfg();
    let dir = cfg.dataDir && fs.existsSync(cfg.dataDir) ? cfg.dataDir : null;
    if (!dir && cfg.dataDir) {
      await dialog.showMessageBox({ type: 'warning', title: 'Rechnungsblock', message: 'Der bisherige Datenordner wurde nicht gefunden.', detail: cfg.dataDir + '\n\nIst der Cloud-Ordner verbunden? Bitte den Ordner neu auswählen.', buttons: ['Ordner wählen'] });
    }
    if (!dir) dir = await chooseDir(null, true);
    setBase(dir);
    const ver = app.getVersion();
    if (cfg.lastVersion && cfg.lastVersion !== ver) await backup('nach Update auf ' + ver + ' ' + today()).catch(() => {});
    writeCfg({ ...cfg, dataDir: base, lastVersion: ver });
    await dailyBackup().catch(() => {});
    otherHostAtStart = checkLock();
    touchLock(); lockTimer = setInterval(touchLock, 60 * 1000);
    createWindow();
    setupUpdates();
  });
  app.on('before-quit', () => { clearInterval(lockTimer); releaseLock(); });
  app.on('window-all-closed', () => app.quit());
}
