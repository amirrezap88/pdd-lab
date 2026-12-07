import type { ObserverParameters, SimulationReport, StimulusProperties, TrackingQuality } from '../types';

export interface PreviewResponse {
  input_path: string;
  source_label: string;
  tracking_quality: TrackingQuality;
  stimulus_properties: StimulusProperties;
  trajectories_preview: number[][][];
  kinematics_series: {
    speed_per_frame: number[];
    accel_per_frame: number[];
    freqs_hz: number[];
    power_spectrum: number[];
  };
}

export interface DefaultsResponse {
  healthy: ObserverParameters;
  pdd_presets: Record<string, ObserverParameters>;
  manipulations: Array<{ id: string; label: string; params: Record<string, unknown> }>;
  defaults: {
    seed: number;
    n_trials: number;
    task_mode: '2afc' | 'yes_no';
  };
}

export function isElectronRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function apiGetDefaults(): Promise<DefaultsResponse> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.getDefaults();
  }
  return await fetchJson<DefaultsResponse>('/api/defaults');
}

export async function apiPreviewInput(inputPath: string): Promise<PreviewResponse> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.previewInput(inputPath);
  }
  return await fetchJson<PreviewResponse>('/api/preview-input', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputPath }),
  });
}

export async function apiUploadFile(filename: string, base64: string): Promise<PreviewResponse> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.uploadFile(filename, base64);
  }
  return await fetchJson<PreviewResponse>('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, base64 }),
  });
}

export async function apiParseObserverParams(filename: string, content: string): Promise<ObserverParameters> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.parseObserverParams(filename, content);
  }
  return await fetchJson<ObserverParameters>('/api/parse-observer-params', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, content }),
  });
}

export async function apiManipulate(payload: {
  inputPath: string;
  manipulationId: string;
  params: Record<string, unknown>;
  seed: number;
}): Promise<{
  manipulation_id: string;
  fps: number;
  stimulus_properties: StimulusProperties;
  trajectories_preview: number[][][];
}> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.manipulate(payload);
  }
  return await fetchJson('/api/manipulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiRunSimulation(payload: Record<string, unknown>): Promise<SimulationReport> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.runSimulation(payload);
  }
  return await fetchJson<SimulationReport>('/api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getFigureUrl(filename: string, query: string): string {
  if (isElectronRuntime()) {
    return `pdd-artifact://figure/${encodeURIComponent(filename)}?${query}`;
  }
  return `/api/artifacts/figure/${encodeURIComponent(filename)}?${query}`;
}

export async function triggerArtifactDownload(
  kind: 'pdf' | 'pdf-fa' | 'markdown' | 'markdown-fa' | 'html-fa' | 'json' | 'csv' | 'figure',
  filename?: string
): Promise<{ saved: boolean; filePath?: string; canceled?: boolean }> {
  if (isElectronRuntime()) {
    return await window.electronAPI!.saveArtifact(kind, filename);
  }
  const urlMap: Record<string, string> = {
    pdf: '/api/artifacts/pdf',
    'pdf-fa': '/api/artifacts/pdf-fa',
    markdown: '/api/artifacts/markdown',
    'markdown-fa': '/api/artifacts/markdown-fa',
    'html-fa': '/api/artifacts/html-fa',
    json: '/api/artifacts/json',
    csv: `/api/artifacts/csv/${encodeURIComponent(filename || '')}`,
    figure: `/api/artifacts/figure/${encodeURIComponent(filename || '')}`,
  };
  const url = urlMap[kind];
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return { saved: true };
}

export async function apiStudyAction<T = any>(
  action: string,
  payload: Record<string, unknown> = {},
  actorRole: string = 'researcher'
): Promise<T> {
  if (isElectronRuntime() && window.electronAPI?.studyAction) {
    return await window.electronAPI.studyAction(action, payload, actorRole);
  }
  return await fetchJson<T>(`/api/study/${encodeURIComponent(action)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Actor-Role': actorRole,
    },
    body: JSON.stringify({ payload, actorRole }),
  });
}

export async function apiStudyUploadStimulus(
  filename: string,
  base64: string,
  metadata: Record<string, unknown>,
  actorRole: string = 'researcher'
): Promise<any> {
  if (isElectronRuntime() && window.electronAPI?.studyUploadStimulus) {
    return await window.electronAPI.studyUploadStimulus(filename, base64, metadata, actorRole);
  }
  return await fetchJson('/api/study/upload-stimulus', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Actor-Role': actorRole,
    },
    body: JSON.stringify({ filename, base64, metadata, actorRole }),
  });
}

export function getStudyVideoUrl(stimulusId: string): string {
  if (isElectronRuntime()) {
    return `pdd-artifact://study-video/${encodeURIComponent(stimulusId)}`;
  }
  return `/api/study/video/${encodeURIComponent(stimulusId)}`;
}

export function getStudyFigureUrl(filename: string, cacheBust: string | number = ''): string {
  if (isElectronRuntime()) {
    return `pdd-artifact://study-figure/${encodeURIComponent(filename)}?t=${cacheBust}`;
  }
  return `/api/study/figure/${encodeURIComponent(filename)}?t=${cacheBust}`;
}

export async function triggerStudyExportDownload(
  kind: 'xlsx' | 'raw-csv' | 'cleaned-csv' | 'stats-csv' | 'pdf-fa' | 'pdf-en' | 'html-fa' | 'figure' | 'backup',
  filename?: string
): Promise<{ saved: boolean; filePath?: string; canceled?: boolean }> {
  if (isElectronRuntime() && window.electronAPI?.saveStudyExport) {
    return await window.electronAPI.saveStudyExport(kind, filename);
  }
  const url =
    kind === 'figure'
      ? `/api/study/figure/${encodeURIComponent(filename || '')}`
      : kind === 'backup'
        ? `/api/study/backup/${encodeURIComponent(filename || '')}`
        : `/api/study/export/${encodeURIComponent(kind)}`;
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return { saved: true };
}

