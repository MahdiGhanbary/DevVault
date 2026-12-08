const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('devvault', {
  bootstrap:()=>ipcRenderer.invoke('app:bootstrap'),
  pickFolder:()=>ipcRenderer.invoke('dialog:pick-folder'), pickFile:()=>ipcRenderer.invoke('dialog:pick-file'),
  addProject:d=>ipcRenderer.invoke('project:add',d), updateProject:(id,p)=>ipcRenderer.invoke('project:update',id,p), removeProject:id=>ipcRenderer.invoke('project:remove',id),
  openProject:id=>ipcRenderer.invoke('project:open',id), revealProject:id=>ipcRenderer.invoke('project:reveal',id), changePath:id=>ipcRenderer.invoke('project:change-path',id), scanProject:id=>ipcRenderer.invoke('project:scan',id),
  previewFile:(id,p)=>ipcRenderer.invoke('file:preview',id,p), openFile:(id,p)=>ipcRenderer.invoke('file:open',id,p), revealFile:(id,p)=>ipcRenderer.invoke('file:reveal',id,p),
  openVSCode:id=>ipcRenderer.invoke('project:open-vscode',id), openTerminal:id=>ipcRenderer.invoke('project:terminal',id), gitStatus:id=>ipcRenderer.invoke('project:git',id), health:id=>ipcRenderer.invoke('project:health',id), backup:id=>ipcRenderer.invoke('project:backup',id), search:(id,q)=>ipcRenderer.invoke('project:search',id,q),
  storage:()=>ipcRenderer.invoke('storage:analyze'), duplicates:()=>ipcRenderer.invoke('duplicates:scan'), updateSettings:p=>ipcRenderer.invoke('settings:update',p), clearActivity:()=>ipcRenderer.invoke('activity:clear'), systemApps:()=>ipcRenderer.invoke('system:apps'),
  onProjectChanged:cb=>{const fn=(_,data)=>cb(data);ipcRenderer.on('project:changed',fn);return()=>ipcRenderer.removeListener('project:changed',fn);}
});
