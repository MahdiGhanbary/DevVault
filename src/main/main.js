const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { spawn, execFile } = require('child_process');

let win;
let dbFile;
let state = { projects: [], settings: { theme: 'dark', language: 'fa', scanDepth: 3 }, activity: [] };
const watchers = new Map();
const MAX_PREVIEW = 1024 * 1024;
const TEXT_EXT = new Set(['.txt','.md','.json','.js','.jsx','.ts','.tsx','.php','.py','.html','.htm','.css','.scss','.sql','.xml','.yaml','.yml','.ini','.env.example','.sh','.bat','.ps1','.gitignore','.log','.csv']);
const IMAGE_EXT = new Set(['.png','.jpg','.jpeg','.gif','.webp','.bmp','.svg']);
const VIDEO_EXT = new Set(['.mp4','.webm','.mov','.mkv','.avi','.m4v']);
const AUDIO_EXT = new Set(['.mp3','.wav','.ogg','.m4a','.flac']);

function loadState() {
  dbFile = path.join(app.getPath('userData'), 'devvault-data.json');
  try { state = JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch {}
  if (!state || typeof state !== 'object') state = {};
  state.projects ||= []; state.settings ||= { theme: 'dark', language: 'fa', scanDepth: 3 }; state.activity ||= [];
}
function saveState() {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const tmp = dbFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, dbFile);
}
function logActivity(type, message, projectId = null) {
  state.activity.unshift({ id: crypto.randomUUID(), type, message, projectId, at: new Date().toISOString() });
  state.activity = state.activity.slice(0, 150);
  saveState();
}
function createWindow() {
  win = new BrowserWindow({ width: 1440, height: 920, minWidth: 1050, minHeight: 680, backgroundColor: '#0b1020', title: 'DevVault', webPreferences: { preload: path.join(__dirname, '../preload/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
}
function safeProject(id) { const p = state.projects.find(x => x.id === id); if (!p) throw new Error('پروژه پیدا نشد.'); return p; }
function isInside(root, target) { const rel = path.relative(root, target); return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel)); }
function safePath(project, relative = '') {
  const root = path.resolve(project.path); const target = path.resolve(root, relative || '.');
  if (!isInside(root, target)) throw new Error('مسیر درخواستی خارج از پوشه پروژه است.');
  return target;
}
function folderExists(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function humanSize(bytes) { const units=['B','KB','MB','GB','TB']; let n=bytes, i=0; while(n>=1024 && i<units.length-1){n/=1024;i++;} return `${n.toFixed(i?1:0)} ${units[i]}`; }
function scanFolder(root, maxDepth = 3) {
  const out=[]; let total=0, files=0, dirs=0;
  function walk(dir, depth, relBase='') {
    if (depth > maxDepth) return;
    let entries; try { entries=fs.readdirSync(dir,{withFileTypes:true}); } catch { return; }
    entries.sort((a,b)=>a.isDirectory()===b.isDirectory()?(a.name.localeCompare(b.name)):a.isDirectory()?-1:1);
    for (const e of entries) {
      if (['.git','node_modules','.next','dist','build','vendor'].includes(e.name)) continue;
      const full=path.join(dir,e.name), rel=path.join(relBase,e.name); let st; try{st=fs.statSync(full);}catch{continue;}
      if(e.isDirectory()){ dirs++; out.push({name:e.name,path:rel,type:'directory',size:0,modified:st.mtime.toISOString()}); walk(full,depth+1,rel); }
      else { files++; total+=st.size; out.push({name:e.name,path:rel,type:'file',ext:path.extname(e.name).toLowerCase(),size:st.size,modified:st.mtime.toISOString()}); }
    }
  }
  walk(root,0); return { entries:out, totalSize:total, fileCount:files, folderCount:dirs };
}
function detectStack(root) {
  const checks=[['package.json','Node.js'],['composer.json','PHP'],['requirements.txt','Python'],['pyproject.toml','Python'],['Cargo.toml','Rust'],['go.mod','Go'],['pom.xml','Java'],['build.gradle','Java / Gradle'],['.sln','.NET'],['Gemfile','Ruby'],['index.html','HTML'],['pubspec.yaml','Flutter']];
  const found=[]; for(const [f,label] of checks){ if(fs.existsSync(path.join(root,f))) found.push(label); }
  if(fs.existsSync(path.join(root,'artisan'))) found.push('Laravel');
  if(fs.existsSync(path.join(root,'.git'))) found.push('Git');
  return [...new Set(found)];
}
function watchProject(project) {
  const old=watchers.get(project.id); if(old) old.close();
  if(!folderExists(project.path)) return;
  try { const w=fs.watch(project.path,{persistent:false},(event,filename)=>{ if(win && !win.isDestroyed()) win.webContents.send('project:changed',{id:project.id,event,filename:filename?.toString()||''}); }); watchers.set(project.id,w); } catch {}
}
function run(command,args,options={}) { return new Promise(resolve=>execFile(command,args,{windowsHide:true,timeout:12000,...options},(error,stdout,stderr)=>resolve({ok:!error,stdout:String(stdout||''),stderr:String(stderr||error?.message||'')}))); }

app.whenReady().then(()=>{ loadState(); createWindow(); state.projects.forEach(watchProject); app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();}); });
app.on('before-quit',()=>{for(const w of watchers.values())w.close();});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});

ipcMain.handle('app:bootstrap',()=>({projects:state.projects,settings:state.settings,activity:state.activity,platform:process.platform,home:os.homedir(),version:app.getVersion()}));
ipcMain.handle('dialog:pick-folder',async()=>{const r=await dialog.showOpenDialog(win,{properties:['openDirectory']});return r.canceled?null:r.filePaths[0];});
ipcMain.handle('dialog:pick-file',async()=>{const r=await dialog.showOpenDialog(win,{properties:['openFile']});return r.canceled?null:r.filePaths[0];});
ipcMain.handle('project:add',async(_,data)=>{
  const root=path.resolve(data.path||''); if(!folderExists(root))throw new Error('پوشه انتخاب‌شده معتبر نیست.');
  if(state.projects.some(p=>path.resolve(p.path).toLowerCase()===root.toLowerCase()))throw new Error('این پوشه قبلاً به فهرست اضافه شده است.');
  const p={id:crypto.randomUUID(),name:String(data.name||path.basename(root)).trim().slice(0,100),description:String(data.description||'').slice(0,1000),types:Array.isArray(data.types)?data.types:[],path:root,tags:Array.isArray(data.tags)?data.tags:[],notes:'',favorite:false,status:'active',createdAt:new Date().toISOString(),lastOpened:null,customApps:{}};
  state.projects.unshift(p); saveState(); watchProject(p); logActivity('add',`پروژه «${p.name}» اضافه شد.`,p.id); return p;
});
ipcMain.handle('project:update',(_,id,patch)=>{const p=safeProject(id); const allowed=['name','description','types','tags','notes','favorite','status','customApps']; for(const k of allowed)if(k in patch)p[k]=patch[k]; saveState(); return p;});
ipcMain.handle('project:remove',(_,id)=>{const p=safeProject(id); const w=watchers.get(id);if(w)w.close();watchers.delete(id);state.projects=state.projects.filter(x=>x.id!==id);saveState();logActivity('remove',`پروژه «${p.name}» از فهرست حذف شد؛ فایل‌های اصلی دست‌نخورده باقی ماندند.`);return true;});
ipcMain.handle('project:open',(_,id)=>{const p=safeProject(id);if(!folderExists(p.path))throw new Error('پوشه پروژه پیدا نشد؛ مسیر را اصلاح کنید.');p.lastOpened=new Date().toISOString();saveState();logActivity('open',`پروژه «${p.name}» باز شد.`,id);return shell.openPath(p.path);});
ipcMain.handle('project:reveal',(_,id)=>{const p=safeProject(id);shell.showItemInFolder(p.path);return true;});
ipcMain.handle('project:change-path',async(_,id)=>{const p=safeProject(id);const r=await dialog.showOpenDialog(win,{properties:['openDirectory']});if(r.canceled)return false;p.path=r.filePaths[0];saveState();watchProject(p);logActivity('path',`مسیر پروژه «${p.name}» تغییر کرد.`,id);return p;});
ipcMain.handle('project:scan',(_,id)=>{const p=safeProject(id);if(!folderExists(p.path))return {missing:true,entries:[],totalSize:0,fileCount:0,folderCount:0,stack:[]};const r=scanFolder(p.path,Number(state.settings.scanDepth)||3);return {...r,stack:detectStack(p.path),missing:false};});
ipcMain.handle('file:preview',(_,id,relative)=>{const p=safeProject(id),full=safePath(p,relative);const st=fs.statSync(full);if(!st.isFile())throw new Error('این مسیر فایل نیست.');const ext=path.extname(full).toLowerCase();if(IMAGE_EXT.has(ext)||VIDEO_EXT.has(ext)||AUDIO_EXT.has(ext)||ext==='.pdf')return {kind:'media',url:pathToFileURL(full).href,name:path.basename(full),mediaType:IMAGE_EXT.has(ext)?'image':VIDEO_EXT.has(ext)?'video':AUDIO_EXT.has(ext)?'audio':'pdf'};if(st.size>MAX_PREVIEW)throw new Error('فایل متنی برای پیش‌نمایش بزرگ است؛ آن را با برنامه اصلی باز کنید.');if(TEXT_EXT.has(ext)||path.basename(full).startsWith('.'))return {kind:'text',content:fs.readFileSync(full,'utf8'),name:path.basename(full)};return {kind:'unsupported',name:path.basename(full)};});
ipcMain.handle('file:open',(_,id,relative)=>{const p=safeProject(id);return shell.openPath(safePath(p,relative));});
ipcMain.handle('file:reveal',(_,id,relative)=>{const p=safeProject(id);shell.showItemInFolder(safePath(p,relative));return true;});
ipcMain.handle('project:open-vscode',async(_,id)=>{const p=safeProject(id);if(process.platform==='win32'){const found=await run('where.exe',['code']);if(!found.ok)throw new Error('VS Code پیدا نشد. مطمئن شوید نصب است و فرمان code در PATH قرار دارد.');const child=spawn('cmd.exe',['/d','/s','/c',`code --reuse-window "${p.path}"`],{detached:true,stdio:'ignore',windowsHide:true});child.unref();return true;}const found=await run('which',['code']);if(!found.ok)throw new Error('VS Code پیدا نشد یا فرمان code در PATH نیست.');const child=spawn('code',['--reuse-window',p.path],{detached:true,stdio:'ignore'});child.unref();return true;});
ipcMain.handle('project:terminal',(_,id)=>{const p=safeProject(id);let child;if(process.platform==='win32')child=spawn('cmd.exe',['/c','start','"DevVault Terminal"','cmd.exe','/K',`cd /d "${p.path}"`],{detached:true,stdio:'ignore',windowsHide:true});else if(process.platform==='darwin')child=spawn('open',['-a','Terminal',p.path],{detached:true,stdio:'ignore'});else child=spawn('x-terminal-emulator',[],{cwd:p.path,detached:true,stdio:'ignore'});child.unref();return true;});
ipcMain.handle('project:git',async(_,id)=>{const p=safeProject(id);const r=await run('git',['-C',p.path,'status','--short','--branch']);if(!r.ok)throw new Error('Git نصب نیست یا این پوشه مخزن Git نیست.');const log=await run('git',['-C',p.path,'log','-5','--pretty=format:%h|%s|%cr']);return {status:r.stdout,commits:log.stdout.split('\n').filter(Boolean).map(x=>{const [hash,message,when]=x.split('|');return{hash,message,when};})};});
ipcMain.handle('project:health',(_,id)=>{const p=safeProject(id),checks=[];for(const f of ['README.md','README.txt'])checks.push({name:f,ok:fs.existsSync(path.join(p.path,f)),detail:'مستندات پروژه'});for(const f of ['.gitignore'])checks.push({name:f,ok:fs.existsSync(path.join(p.path,f)),detail:'قوانین Git'});for(const f of ['.env','.env.local','id_rsa','id_ed25519'])checks.push({name:f,ok:fs.existsSync(path.join(p.path,f)),warning:true,detail:'فایل حساس؛ پیش از انتشار بررسی شود'});checks.push({name:'.git',ok:fs.existsSync(path.join(p.path,'.git')),detail:'مخزن Git'});checks.push({name:'package.json / composer.json / requirements.txt',ok:['package.json','composer.json','requirements.txt'].some(f=>fs.existsSync(path.join(p.path,f))),detail:'فایل مدیریت وابستگی'});return checks;});
ipcMain.handle('project:backup',async(_,id)=>{const p=safeProject(id);const dest=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('downloads'),`${p.name.replace(/[^\w\-آ-ی]/g,'_')}-backup-${new Date().toISOString().slice(0,10)}.zip`),filters:[{name:'ZIP Archive',extensions:['zip']}]});if(dest.canceled)return null;let result;if(process.platform==='win32')result=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`Compress-Archive -LiteralPath '${p.path.replace(/'/g,"''")}\\*' -DestinationPath '${dest.filePath.replace(/'/g,"''")}' -Force`],{timeout:0});else result=await run('zip',['-qr',dest.filePath,'.'],{cwd:p.path,timeout:0});if(!result.ok)throw new Error('ساخت نسخه پشتیبان ناموفق بود: '+result.stderr);logActivity('backup',`از پروژه «${p.name}» نسخه پشتیبان ساخته شد.`,id);return dest.filePath;});
ipcMain.handle('project:search',(_,id,query)=>{const p=safeProject(id),q=String(query||'').toLowerCase();const found=[];function walk(dir,rel='',depth=0){if(depth>8||found.length>500)return;let es;try{es=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}for(const e of es){if(['.git','node_modules','vendor','dist','build'].includes(e.name))continue;const r=path.join(rel,e.name);if(e.name.toLowerCase().includes(q))found.push({name:e.name,path:r,type:e.isDirectory()?'directory':'file'});if(e.isDirectory())walk(path.join(dir,e.name),r,depth+1);}}if(q)walk(p.path);return found;});
ipcMain.handle('storage:analyze',()=>{return state.projects.map(p=>{const r=folderExists(p.path)?scanFolder(p.path,20):{totalSize:0,fileCount:0,folderCount:0};return{id:p.id,name:p.name,path:p.path,...r};}).sort((a,b)=>b.totalSize-a.totalSize);});
ipcMain.handle('duplicates:scan',async()=>{const map=new Map(),dupes=[];for(const p of state.projects){if(!folderExists(p.path))continue;const r=scanFolder(p.path,8);for(const e of r.entries){if(e.type!=='file'||e.size===0)continue;const f=safePath(p,e.path);try{const st=fs.statSync(f);if(st.size>100*1024*1024)continue;const hash=crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');if(map.has(hash))dupes.push({hash,size:st.size,first:map.get(hash),duplicate:{project:p.name,path:e.path,full:f}});else map.set(hash,{project:p.name,path:e.path,full:f});}catch{}}}return dupes;});
ipcMain.handle('settings:update',(_,patch)=>{state.settings={...state.settings,...patch};saveState();return state.settings;});
ipcMain.handle('activity:clear',()=>{state.activity=[];saveState();return true;});
ipcMain.handle('system:apps',async()=>{if(process.platform==='win32'){const r=await run('where.exe',['code']);return{vscode:r.ok,platform:process.platform};}const r=await run('which',['code']);return{vscode:r.ok,platform:process.platform};});
ipcMain.handle('app:open-external',(_,url)=>{if(typeof url!=='string'||!/^https:\/\//.test(url))throw new Error('فقط لینک HTTPS مجاز است.');return shell.openExternal(url);});
