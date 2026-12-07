import { contextBridge, ipcRenderer } from 'electron';

export interface SaveArtifactResult {
  saved: boolean;
  canceled?: boolean;
  filePath?: string;
}

const api = {
  isElectron: true as const,
  getDefaults: () => ipcRenderer.invoke('pdd:get-defaults'),
  previewInput: (inputPath: string) => ipcRenderer.invoke('pdd:preview-input', { inputPath }),
  uploadFile: (filename: string, base64: string) => ipcRenderer.invoke('pdd:upload', { filename, base64 }),
  parseObserverParams: (filename: string, content: string) =>
    ipcRenderer.invoke('pdd:parse-observer-params', { filename, content }),
  manipulate: (payload: { inputPath: string; manipulationId: string; params: Record<string, unknown>; seed: number }) =>
    ipcRenderer.invoke('pdd:manipulate', payload),
  runSimulation: (payload: Record<string, unknown>) => ipcRenderer.invoke('pdd:run', payload),
  saveArtifact: (kind: string, filename?: string): Promise<SaveArtifactResult> =>
    ipcRenderer.invoke('pdd:save-artifact', { kind, filename }),
  studyAction: (action: string, payload?: Record<string, unknown>, actorRole?: string) =>
    ipcRenderer.invoke('pdd:study-action', { action, payload, actorRole }),
  studyUploadStimulus: (filename: string, base64: string, metadata: Record<string, unknown>, actorRole?: string) =>
    ipcRenderer.invoke('pdd:study-upload-stimulus', { filename, base64, metadata, actorRole }),
  saveStudyExport: (kind: string, filename?: string): Promise<SaveArtifactResult> =>
    ipcRenderer.invoke('pdd:save-study-export', { kind, filename }),
  openDataFolder: (): Promise<string> => ipcRenderer.invoke('pdd:open-data-folder'),
  getAppInfo: () => ipcRenderer.invoke('pdd:get-app-info'),
};

contextBridge.exposeInMainWorld('electronAPI', api);
