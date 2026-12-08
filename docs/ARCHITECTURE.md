# Architecture

```text
Electron Main Process
  ├─ Project registry / JSON persistence
  ├─ Folder scanning and file metadata
  ├─ Safe project-relative path resolution
  ├─ VS Code / terminal / Git integration
  ├─ Backup and duplicate scanner
  └─ IPC handlers
        ▲
        │ restricted methods only
        ▼
Preload (contextBridge)
        ▲
        ▼
Renderer (HTML + CSS + Vanilla JS)
  ├─ Dashboard and project cards
  ├─ Category views
  ├─ Project details / file preview
  ├─ Storage and duplicate views
  └─ Settings
```

## Security boundaries

- `nodeIntegration` is disabled.
- `contextIsolation` is enabled.
- Renderer-to-main communication is restricted to explicit IPC methods.
- File paths supplied by the renderer are resolved against a registered project root before file operations.
- External URL opening is restricted to HTTPS.

## Persistence model

`devvault-data.json` stores project metadata, selected folder paths, notes, tags, favorite state, settings, and recent activity. It does not store the contents of project folders.
