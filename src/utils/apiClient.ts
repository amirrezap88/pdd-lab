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

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('خطا در خواندن فایل انتخابی.'));
    reader.readAsDataURL(file);
  });
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (!res.ok) {
      throw new Error(text || `HTTP ${res.status}`);
    }
    throw new Error('پاسخ نامعتبر از سرور دریافت شد.');
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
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

async function downloadUrlAsBlob(url: string, fallbackName?: string, expectPdf = false): Promise<void> {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let msg = `خطا در دریافت فایل (HTTP ${res.status})`;
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.error) msg = String(parsed.error);
    } catch {
      if (raw && raw.length < 200) msg = raw;
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  if (expectPdf) {
    const headBytes = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
    const headerStr = String.fromCharCode(...headBytes);
    if (!headerStr.startsWith('%PDF')) {
      throw new Error('فایل دریافتی فرمت معتبر PDF ندارد؛ لطفاً خروجی را مجدداً تولید کنید.');
    }
  }
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  if (fallbackName) a.download = fallbackName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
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
  const defaultNames: Record<string, string> = {
    pdf: 'PDD_Biological_Motion_Report.pdf',
    'pdf-fa': 'PDD_Biological_Motion_Report_fa.pdf',
    markdown: 'report.md',
    'markdown-fa': 'report_fa.md',
    'html-fa': 'report_fa.html',
    json: 'report.json',
  };
  const url = urlMap[kind];
  await downloadUrlAsBlob(url, filename || defaultNames[kind], kind === 'pdf' || kind === 'pdf-fa');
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

export type StudyExportKind =
  | 'xlsx'
  | 'raw-csv'
  | 'cleaned-csv'
  | 'stats-csv'
  | 'pdf-fa'
  | 'pdf-en'
  | 'html-fa'
  | 'html-en'
  | 'md-fa'
  | 'md-en'
  | 'figure'
  | 'backup';

export async function triggerStudyExportDownload(
  kind: StudyExportKind,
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
  await downloadUrlAsBlob(url, filename, kind === 'pdf-fa' || kind === 'pdf-en');
  return { saved: true };
}

export interface FontsStatusResponse {
  doran_installed_file: string | null;
  bnazanin_installed_file: string | null;
  vazirmatn_ready: boolean;
}

export async function apiGetFontsStatus(): Promise<FontsStatusResponse> {
  if (isElectronRuntime()) {
    return { doran_installed_file: null, bnazanin_installed_file: null, vazirmatn_ready: true };
  }
  return await fetchJson('/api/fonts-status');
}

export interface AiQ1SampleRow {
  response_id: number;
  participant_id: string;
  group_type: string;
  age: number | null;
  cognitive_test_name: string;
  cognitive_score: number | null;
  disease_stage: string;
  medication_state: string;
  stimulus_id: string;
  is_biological: string;
  free_text_raw: string;
  timing_method: string;
}

export interface AiQ1StatusResponse {
  ok: boolean;
  key_configured: boolean;
  model: string;
  note_fa: string;
}

export async function apiGetAiQ1Status(): Promise<AiQ1StatusResponse> {
  if (isElectronRuntime()) {
    return {
      ok: true,
      key_configured: false,
      model: 'gemini-4-hydrogen',
      note_fa: 'در نسخه دسکتاپ آفلاین از تولید استاندارد بدون نیاز به VPN استفاده می‌شود.',
    };
  }
  return await fetchJson('/api/study/ai-status');
}

export interface AiQ1GenerateResult {
  ok: boolean;
  model?: string;
  participant_count?: number;
  updated_count?: number;
  samples?: AiQ1SampleRow[];
  vpn_required?: boolean;
  code?: string;
  message?: string;
}

export async function apiGenerateAiQ1Responses(
  options: {
    participantId?: string;
    includeSynthetic?: boolean;
    includePractice?: boolean;
  } = {},
  actorRole: string = 'researcher'
): Promise<AiQ1GenerateResult> {
  if (isElectronRuntime()) {
    return {
      ok: false,
      vpn_required: true,
      code: 'ELECTRON_OFFLINE',
      message: 'در نسخه آفلاین دسکتاپ، می‌توانید از تولید آفلاین استاندارد سوال اول استفاده کنید.',
    };
  }
  return await fetchJson('/api/study/ai-generate-q1', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Actor-Role': actorRole,
    },
    body: JSON.stringify({ ...options, actorRole }),
  });
}

