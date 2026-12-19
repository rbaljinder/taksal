import { useEffect, useRef, useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { isTauriDesktop, pickNativeLocalFolder } from './desktopBridge.ts';

interface Directory {
  path: string;
  parent: string;
  folders: readonly string[];
  truncated: boolean;
}

export interface FolderSessionActions {
  browse: (path: string) => Promise<Directory>;
  start: (path: string) => Promise<void>;
}

export function FolderIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ flexShrink: 0, display: 'block' }}>
    <path d="M2 5a1.5 1.5 0 0 1 1.5-1.5H8l2 2h6.5A1.5 1.5 0 0 1 18 7v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 15Z"/>
  </svg>;
}

export function LocalFolderPicker({ path, onChange, browse, busy, onBusy, error, onError }: {
  path: string;
  onChange: (path: string) => void;
  browse: FolderSessionActions['browse'];
  busy: boolean;
  onBusy: (busy: boolean) => void;
  error: string;
  onError: (message: string) => void;
}) {
  const [directory, setDirectory] = useState<Directory>();
  const [loadingHome, setLoadingHome] = useState(!path);
  const field = useRef<HTMLDivElement>(null);
  const edited = useRef(false);
  const desktopNative = isTauriDesktop();
  useEffect(() => {
    field.current?.querySelector('input')?.focus();
    if (path) return;
    // Show places to go without selecting the user's home as the task directory.
    let active = true;
    void browse('~').then(home => {
      if (active && !edited.current) setDirectory(home);
    }).catch(() => {
      if (active && !edited.current) onError('Enter a full path to browse a folder.');
    }).finally(() => { if (active) setLoadingHome(false); });
    return () => { active = false; };
  }, []);
  const open = async (target: string) => {
    if (busy) return;
    edited.current = true;
    onBusy(true);
    onError('');
    try {
      const next = await browse(target);
      setDirectory(next);
      onChange(next.path);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not read this folder.');
    } finally {
      onBusy(false);
    }
  };
  const openNativeDialog = async () => {
    if (busy) return;
    const chosen = await pickNativeLocalFolder();
    if (chosen) {
      await open(chosen);
    }
  };
  return <div className="tk-folder-picker">
    <div className="tk-folder-input">
      <div ref={field} onKeyDown={e => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void open(path || '~'); }
      }}>
        <TextField label="Folder path" placeholder="~/Projects/my-app" value={path} disabled={busy}
          onValueChange={value => { edited.current = true; onChange(value); onError(''); setDirectory(undefined); }}/>
      </div>
      {desktopNative && (
        <button type="button" className="tk-btn-secondary" disabled={busy} onClick={() => void openNativeDialog()}>
          Choose…
        </button>
      )}
      <button type="button" className="tk-btn-secondary" disabled={busy} onClick={() => void open(path || '~')}>
        Browse
      </button>
    </div>
    {error && <div role="alert">{error}</div>}
    {loadingHome && !edited.current && <p className="tk-session-hint" role="status">Loading folders…</p>}
    {directory && !path && <span className="tk-start-label">Home</span>}
    {directory && <div className="tk-folder-list" key={directory.path} aria-label="Folders" role="group">
      {directory.parent !== directory.path && <button type="button" disabled={busy} onClick={() => void open(directory.parent)}>
        ↑ Up one level
      </button>}
      {directory.folders.map(name => <button type="button" key={name} disabled={busy}
        onClick={() => void open(directory.path + (/[\\/]$/.test(directory.path) ? '' : '/') + name)}>
        <FolderIcon/><span>{name}</span>
      </button>)}
      {!directory.folders.length && <p>No visible subfolders</p>}
      {directory.truncated && <p>Showing the first 200 folders. Paste a full path to open another.</p>}
    </div>}
    <p className="tk-session-hint">Choose a folder or paste its path. This task opens separately from your current session.</p>
  </div>;
}
