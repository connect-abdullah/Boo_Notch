import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ActionName, AppState, SoundName } from '../shared/types';

/** The only bridge between the sandboxed renderer and the main process. */
const api = {
  getState: (): Promise<AppState> => ipcRenderer.invoke('boo:get-state'),
  onState: (cb: (s: AppState) => void) => {
    const h = (_e: unknown, s: AppState) => cb(s);
    ipcRenderer.on('boo:state', h);
    return () => { ipcRenderer.removeListener('boo:state', h); };
  },
  onSound: (cb: (name: SoundName) => void) => {
    const h = (_e: unknown, n: SoundName) => cb(n);
    ipcRenderer.on('boo:sound', h);
    return () => { ipcRenderer.removeListener('boo:sound', h); };
  },
  onSettingsSection: (cb: (section: string) => void) => {
    const h = (_e: unknown, s: string) => cb(s);
    ipcRenderer.on('boo:settings-section', h);
    return () => { ipcRenderer.removeListener('boo:settings-section', h); };
  },
  act: (name: ActionName, ...args: unknown[]) => ipcRenderer.invoke('boo:action', name, args),
  reportCollapsedSize: (w: number, h: number) => ipcRenderer.send('boo:collapsed-size', w, h),
  /** The panel has finished its closing animation. */
  collapsed: () => ipcRenderer.send('boo:collapsed'),
  /** The full path of a file dropped on the page. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  startFileDrag: (path: string) => ipcRenderer.send('boo:drag-file', path),
  pillMenu: () => ipcRenderer.send('boo:pill-menu'),
  /** Keeps the pill from opening while the pointer is on its play/pause control. */
  setHoverBlocked: (on: boolean) => ipcRenderer.send('boo:hover-block', on),
  getArt: (): Promise<string | null> => ipcRenderer.invoke('boo:get-art'),
  onArt: (cb: (data: string | null) => void) => {
    const h = (_e: unknown, d: string | null) => cb(d);
    ipcRenderer.on('boo:art', h);
    return () => { ipcRenderer.removeListener('boo:art', h); };
  },
};

contextBridge.exposeInMainWorld('boo', api);

export type BooAPI = typeof api;
