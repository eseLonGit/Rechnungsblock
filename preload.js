// Sichere Brücke zwischen Oberfläche und Hauptprozess: nur diese Funktionen sind erreichbar.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rbDesktop', {
  load: () => ipcRenderer.invoke('rb:load'),
  save: (name, json) => ipcRenderer.invoke('rb:save', name, json),
  fileDoc: (folder, name, bytes) => ipcRenderer.invoke('rb:fileDoc', { folder, name, bytes }),
  saveAs: (name, bytes) => ipcRenderer.invoke('rb:saveAs', { name, bytes }),
  show: p => ipcRenderer.invoke('rb:show', p),
  openDir: () => ipcRenderer.invoke('rb:openDir'),
  backupNow: () => ipcRenderer.invoke('rb:backupNow'),
  changeDir: () => ipcRenderer.invoke('rb:changeDir'),
  installUpdate: () => ipcRenderer.invoke('rb:installUpdate'),
  openUrl: u => ipcRenderer.invoke('rb:openUrl', u),
  onUpdate: cb => ipcRenderer.on('rb:update', (_e, m) => cb(m))
});
