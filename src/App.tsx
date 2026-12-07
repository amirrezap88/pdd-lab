import React, { useEffect, useState } from 'react';
import { Download, FolderOpen, Play, Upload } from 'lucide-react';
import { AnswersReportView } from './components/AnswersReportView';
import { ObserverConfigPanel } from './components/ObserverConfigPanel';
import { PointLightPlayer } from './components/PointLightPlayer';
import { StimulusLibraryPanel } from './components/study/StimulusLibraryPanel';
import { ParticipantManagerPanel } from './components/study/ParticipantManagerPanel';
import { BehavioralExperimentRunner } from './components/study/BehavioralExperimentRunner';
import { BehavioralAnalysisPanel } from './components/study/BehavioralAnalysisPanel';
import { HumanVsModelPanel } from './components/study/HumanVsModelPanel';
import { StudyReportsAndSettingsPanel } from './components/study/StudyReportsAndSettingsPanel';
import {
  apiGetDefaults,
  apiManipulate,
  apiParseObserverParams,
  apiPreviewInput,
  apiRunSimulation,
  apiUploadFile,
  getFigureUrl,
  isElectronRuntime,
  triggerArtifactDownload,
} from './utils/apiClient';
import type {
  ActorRole,
  ObserverParameters,
  PageId,
  RealBehavioralData,
  SimulationReport,
  StimulusProperties,
  TrackingQuality,
} from './types';

const NAV_PAGES: Array<{ id: PageId; label: string }> = [
  { id: 'dashboard', label: '۱. داشبورد' },
  { id: 'upload', label: '۲. بارگذاری ویدیو' },
  { id: 'motion', label: '۳. تحلیل حرکت' },
  { id: 'manipulations', label: '۴. دست‌کاری محرک' },
  { id: 'observers', label: '۵. پیکربندی مشاهده‌گر' },
  { id: 'simulation', label: '۶. اجرای شبیه‌سازی' },
  { id: 'statistics', label: '۷. نتایج آماری' },
  { id: 'answers', label: '۸. پاسخ‌ها (Q1–Q9)' },
  { id: 'export', label: '۹. خروجی فایل‌ها' },
];

const STUDY_NAV_PAGES: Array<{ id: PageId; label: string }> = [
  { id: 'study_stimuli', label: '۱۰. کتابخانه محرک‌ها (PLD)' },
  { id: 'study_participants', label: '۱۱. شرکت‌کنندگان (۵ در برابر ۲۰)' },
  { id: 'study_experiment', label: '۱۲. اجرای آزمایش رفتاری' },
  { id: 'study_analysis', label: '۱۳. تحلیل داده‌های انسانی' },
  { id: 'study_comparison', label: '۱۴. مقایسه انسان و مدل' },
  { id: 'study_settings', label: '۱۵. خروجی و تنظیمات پژوهش' },
];

const MANIP_LABELS_FA: Record<string, string> = {
  original: 'حرکت بیولوژیک سالم',
  spatial_scramble: 'درهم‌ریختگی فضایی',
  temporal_scramble: 'درهم‌ریختگی زمانی',
  spatial_noise: 'نویز فضایی (σ=۱۲ px)',
  temporal_noise: 'نویز زمانی (لرزش ۰.۴۵)',
  point_removal: 'حذف تصادفی نقاط (۴۵٪)',
  speed_change: 'تغییر سرعت (۲.۰ برابر)',
  short_duration: 'مدت کوتاه (۰.۵۰ ثانیه)',
  long_duration: 'مدت طولانی (۲.۵۰ ثانیه)',
};

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [inputPath, setInputPath] = useState<string>('sample_data/walker_13pt.mp4');
  const [sourceLabel, setSourceLabel] = useState<string>('walker_13pt.mp4');
  const [trackingQuality, setTrackingQuality] = useState<TrackingQuality | null>(null);
  const [stimulusProps, setStimulusProps] = useState<StimulusProperties | null>(null);
  const [previewFrames, setPreviewFrames] = useState<number[][][]>([]);
  const [kinSeries, setKinSeries] = useState<{
    speed_per_frame: number[];
    accel_per_frame: number[];
    freqs_hz: number[];
    power_spectrum: number[];
  } | null>(null);

  const [healthyParams, setHealthyParams] = useState<ObserverParameters | null>(null);
  const [pddParams, setPddParams] = useState<ObserverParameters | null>(null);
  const [pddPreset, setPddPreset] = useState<string>('moderate');
  const [presets, setPresets] = useState<Record<string, ObserverParameters>>({});
  const [manipulations, setManipulations] = useState<Array<{ id: string; label: string; params: Record<string, any> }>>([]);

  const [selectedManipId, setSelectedManipId] = useState<string>('spatial_scramble');
  const [manipFrames, setManipFrames] = useState<number[][][]>([]);
  const [manipProps, setManipProps] = useState<StimulusProperties | null>(null);

  const [seed, setSeed] = useState<number>(42);
  const [nTrials, setNTrials] = useState<number>(200);
  const [taskMode, setTaskMode] = useState<'2afc' | 'yes_no'>('2afc');

  const [realBehavioral, setRealBehavioral] = useState<RealBehavioralData[]>([]);
  const [realForm, setRealForm] = useState<{ source: string; group: string; acc: string; dp: string }>({
    source: '',
    group: 'گروه تجربی PDD',
    acc: '',
    dp: '',
  });

  const [report, setReport] = useState<SimulationReport | null>(null);
  const [loadingInput, setLoadingInput] = useState<boolean>(false);
  const [loadingManip, setLoadingManip] = useState<boolean>(false);
  const [runningSim, setRunningSim] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [obsImportError, setObsImportError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [actorRole, setActorRole] = useState<ActorRole>('researcher');
  const [activeExpParticipant, setActiveExpParticipant] = useState<string | null>(null);
  const inElectron = isElectronRuntime();

  useEffect(() => {
    void (async () => {
      try {
        const data = await apiGetDefaults();
        setHealthyParams(data.healthy);
        setPresets(data.pdd_presets);
        setPddParams(data.pdd_presets.moderate);
        setManipulations(data.manipulations || []);
        setSeed(data.defaults?.seed ?? 42);
        setNTrials(data.defaults?.n_trials ?? 200);
        setTaskMode(data.defaults?.task_mode ?? '2afc');
      } catch (err: any) {
        setErrorMsg(`خطا در بارگذاری تنظیمات پیش‌فرض: ${err.message}`);
      }
      await loadPreview('sample_data/walker_13pt.mp4');
    })();
  }, []);

  async function loadPreview(pathToLoad: string) {
    setLoadingInput(true);
    setErrorMsg(null);
    try {
      const data = await apiPreviewInput(pathToLoad);
      setInputPath(data.input_path);
      setSourceLabel(data.source_label);
      setTrackingQuality(data.tracking_quality);
      setStimulusProps(data.stimulus_properties);
      setPreviewFrames(data.trajectories_preview || []);
      setKinSeries(data.kinematics_series || null);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingInput(false);
    }
  }

  async function handleFileUpload(file: File) {
    setLoadingInput(true);
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);
      const data = await apiUploadFile(file.name, base64);
      setInputPath(data.input_path);
      setSourceLabel(data.source_label);
      setTrackingQuality(data.tracking_quality);
      setStimulusProps(data.stimulus_properties);
      setPreviewFrames(data.trajectories_preview || []);
      setKinSeries(data.kinematics_series || null);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingInput(false);
    }
  }

  async function handleRunManipulation(cid: string) {
    setSelectedManipId(cid);
    setLoadingManip(true);
    const spec = manipulations.find((m) => m.id === cid);
    try {
      const data = await apiManipulate({
        inputPath,
        manipulationId: cid,
        params: spec?.params || {},
        seed,
      });
      setManipFrames(data.trajectories_preview || []);
      setManipProps(data.stimulus_properties);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingManip(false);
    }
  }

  useEffect(() => {
    if (page === 'manipulations' && manipulations.length > 0) {
      void handleRunManipulation(selectedManipId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, inputPath, seed]);

  async function handleImportObserverParams(file: File) {
    setObsImportError(null);
    try {
      const content = await file.text();
      const data = await apiParseObserverParams(file.name, content);
      setPddParams(data);
      setPddPreset('custom');
    } catch (err: any) {
      setObsImportError(err.message);
    }
  }

  async function handleRunSimulation(jumpToAnswers = false) {
    setRunningSim(true);
    setErrorMsg(null);
    setExportNotice(null);
    try {
      const data = await apiRunSimulation({
        inputPath,
        healthyParams,
        pddParams,
        pddPreset,
        nTrials,
        taskMode,
        seed,
        realBehavioralData: realBehavioral,
      });
      setReport(data);
      setTrackingQuality(data.tracking_quality);
      setStimulusProps(data.stimulus_properties);
      setPreviewFrames(data.trajectories_preview || []);
      if (jumpToAnswers) {
        setPage('answers');
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setRunningSim(false);
    }
  }

  async function handleDownloadArtifact(
    kind: 'pdf' | 'pdf-fa' | 'markdown' | 'markdown-fa' | 'html-fa' | 'json' | 'csv' | 'figure',
    filename?: string
  ) {
    setExportNotice(null);
    setErrorMsg(null);
    try {
      const res = await triggerArtifactDownload(kind, filename);
      if (res.saved && res.filePath) {
        setExportNotice(`فایل خروجی با موفقیت ذخیره شد: ${res.filePath}`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در ذخیره‌سازی فایل خروجی');
    }
  }

  const activeManipLabel =
    MANIP_LABELS_FA[selectedManipId] ??
    manipulations.find((m) => m.id === selectedManipId)?.label ??
    selectedManipId;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900" dir="rtl" lang="fa">
      {/* نوار بالای سه‌بخشی */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setPage('dashboard')}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 text-right"
        >
          شبیه‌ساز حرکت بیولوژیک PDD
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setPage('upload')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${page === 'upload' ? 'text-slate-950 underline underline-offset-4' : ''}`}
          >
            ورودی
          </button>
          <button
            type="button"
            onClick={() => setPage('motion')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${page === 'motion' ? 'text-slate-950 underline underline-offset-4' : ''}`}
          >
            سینماتیک
          </button>
          <button
            type="button"
            onClick={() => setPage('observers')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${page === 'observers' ? 'text-slate-950 underline underline-offset-4' : ''}`}
          >
            مشاهده‌گرها
          </button>
          <button
            type="button"
            onClick={() => setPage('answers')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${page === 'answers' ? 'text-slate-950 underline underline-offset-4' : ''}`}
          >
            پاسخ‌ها
          </button>
          <button
            type="button"
            onClick={() => setPage('export')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${page === 'export' ? 'text-slate-950 underline underline-offset-4' : ''}`}
          >
            خروجی
          </button>
          <button
            type="button"
            onClick={() => setPage('study_experiment')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${page.startsWith('study_') ? 'text-blue-700 font-semibold underline underline-offset-4' : ''}`}
          >
            آزمایش انسانی PDD
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={runningSim}
            onClick={() => void handleRunSimulation(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            {runningSim ? 'در حال اجرای شبیه‌سازی...' : 'اجرای شبیه‌سازی'}
          </button>
        </div>
      </header>

      {/* کنسول دوتایی: ستون ناوبری و کنترل‌ها + فضای کار اصلی */}
      <div className="flex-1 flex flex-col lg:flex-row">
        <aside className="w-full lg:w-72 border-b lg:border-b-0 lg:border-l border-slate-200 bg-white p-4 space-y-6 shrink-0">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-500 px-2 pb-1">تحلیل محاسباتی (Q1–Q9)</p>
            {NAV_PAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                className={`w-full text-right px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap truncate ${
                  page === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-1">
            <p className="text-xs font-semibold text-blue-800 px-2 pb-1">سامانه پژوهش و آزمایش انسانی</p>
            {STUDY_NAV_PAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                className={`w-full text-right px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap truncate ${
                  page === item.id
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-700 hover:bg-blue-50'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-2 px-1">
              <label htmlFor="actor-role-select" className="block text-[11px] text-slate-500 mb-1">
                نقش فعال پژوهشگر
              </label>
              <select
                id="actor-role-select"
                value={actorRole}
                onChange={(e) => setActorRole(e.target.value as ActorRole)}
                className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="researcher">پژوهشگر (Researcher)</option>
                <option value="experimenter">مجری آزمون (Experimenter)</option>
                <option value="analyst">تحلیل‌گر (Analyst)</option>
                <option value="principal_investigator">مجری طرح (PI - دسترسی مرجع محدود)</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-3">
            <p className="text-xs font-semibold text-slate-500">تنظیمات سراسری شبیه‌سازی</p>
            <div className="space-y-1">
              <label htmlFor="global-seed" className="block text-xs text-slate-700">
                بذر تصادفی قطعی (Seed)
              </label>
              <input
                id="global-seed"
                type="number"
                dir="ltr"
                value={seed}
                onChange={(e) => setSeed(Math.max(0, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded bg-white"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-700">
                <label htmlFor="global-trials">تعداد آزمایش در هر شرط</label>
                <span className="font-mono tabular-nums" dir="ltr">{nTrials}</span>
              </div>
              <input
                id="global-trials"
                type="range"
                min={40}
                max={400}
                step={20}
                value={nTrials}
                onChange={(e) => setNTrials(Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="global-task" className="block text-xs text-slate-700">
                پارادایم تکلیف ادراکی
              </label>
              <select
                id="global-task"
                value={taskMode}
                onChange={(e) => setTaskMode(e.target.value as '2afc' | 'yes_no')}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="2afc">2AFC (سالم در برابر درهم‌ریخته)</option>
                <option value="yes_no">بله / خیر (تشخیص حرکت)</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 text-[11px] leading-relaxed text-slate-500 space-y-1">
            <p className="font-semibold text-slate-700">تفکیک سطوح علمی</p>
            <p>۱. ویژگی‌های محرک (بینایی ماشین و سینماتیک)</p>
            <p>۲. پارامترهای مشاهده‌گر (پیش‌فرض‌های مفروض)</p>
            <p>۳. پیش‌بینی‌های مدل (شبیه‌سازی فرضی - داده بالینی بیمار نیست)</p>
            <p>۴. داده‌های رفتاری واقعی (ورود مجزا)</p>
          </div>
        </aside>

        <main className="flex-1 p-6 lg:p-8 max-w-6xl space-y-6">
          {errorMsg && (
            <div className="border border-rose-300 bg-rose-50 text-rose-900 px-4 py-3 rounded text-xs">
              خطا: {errorMsg}
            </div>
          )}

          {/* ۱. داشبورد */}
          {page === 'dashboard' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h1 className="text-2xl font-bold text-slate-900 text-balance">
                  میز کار محاسباتی ادراک حرکت بیولوژیک نقطه‌نورانی
                </h1>
                <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
                  استخراج مسیر نقاط از ویدیو یا فایل مختصات CSV، محاسبه سنجه‌های عینی سینماتیک، شبیه‌سازی مشاهده‌گرهای سالم و فرضی PDD تحت دست‌کاری‌های کنترل‌شده محرک، و تولید گزارش تحلیلی پرسش‌های ۱ تا ۹.
                </p>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="border border-slate-200 bg-white rounded-md p-4">
                  <p className="text-xs text-slate-500">محرک فعال</p>
                  <p className="text-sm font-semibold font-mono text-slate-900 mt-1 truncate" dir="ltr">
                    {sourceLabel}
                  </p>
                </div>
                <div className="border border-slate-200 bg-white rounded-md p-4">
                  <p className="text-xs text-slate-500">نقاط ردیابی‌شده</p>
                  <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                    {trackingQuality ? trackingQuality.n_points_tracked : '—'}
                  </p>
                </div>
                <div className="border border-slate-200 bg-white rounded-md p-4">
                  <p className="text-xs text-slate-500">بسامد گام‌برداری</p>
                  <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                    {stimulusProps ? `${stimulusProps.gait_frequency_hz.toFixed(2)} Hz` : '—'}
                  </p>
                </div>
                <div className="border border-slate-200 bg-white rounded-md p-4">
                  <p className="text-xs text-slate-500">تکلیف و بذر</p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                    {taskMode.toUpperCase()} · {nTrials} trials · #{seed}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <PointLightPlayer
                  frames={previewFrames}
                  fps={trackingQuality?.fps ?? 30}
                  title={`پیش‌نمایش محرک (${sourceLabel})`}
                />

                <div className="border border-slate-200 bg-white rounded-md p-5 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900">اجرا و آخرین نتایج</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    با اجرای خط لوله کامل، ارزیابی کیفیت بینایی ماشین (Q1)، تحلیل سینماتیک (Q2)، شبیه‌سازی دو مشاهده‌گر سالم و فرضی PDD در ۲۰۰ آزمایش (Q3–Q5)، بررسی ۹ شرط دست‌کاری محرک (Q6)، برازش ۳ منحنی روان‌سنجی (Q7)، تحلیل حساسیت ۶ پارامتر (Q8) و جمع‌بندی علمی محدودیت‌ها (Q9) انجام می‌شود.
                  </p>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={runningSim}
                      onClick={() => void handleRunSimulation(true)}
                      className="px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      {runningSim ? 'در حال اجرای تحلیل کامل...' : 'اجرا و نمایش گزارش Q1–Q9'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPage('observers')}
                      className="px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      تنظیم پارامتر مشاهده‌گرها
                    </button>
                  </div>

                  {report && (
                    <div className="border-t border-slate-200 pt-4 space-y-2">
                      <p className="text-xs font-semibold text-amber-800">
                        پیش‌بینی‌های مدل · شبیه‌سازی فرضی - داده بالینی بیمار نیست
                      </p>
                      <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                        <div className="bg-slate-50 p-2.5 rounded border border-slate-200">
                          <span className="text-slate-500 block">دقت / d-prime سالم</span>
                          <span className="text-sm font-mono font-semibold text-teal-800" dir="ltr">
                            {(report.healthy_baseline_sdt.accuracy * 100).toFixed(1)}% · {report.healthy_baseline_sdt.d_prime.toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded border border-slate-200">
                          <span className="text-slate-500 block">دقت / d-prime PDD (فرضی)</span>
                          <span className="text-sm font-mono font-semibold text-amber-800" dir="ltr">
                            {(report.pdd_baseline_sdt.accuracy * 100).toFixed(1)}% · {report.pdd_baseline_sdt.d_prime.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ۲. بارگذاری ویدیو یا CSV */}
          {page === 'upload' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">۲. ورودی ویدیو یا فایل مختصات (CSV)</h1>
                <p className="text-xs text-slate-500 mt-1">
                  دسته ۱: ویژگی‌های محرک و کیفیت ردیابی بینایی ماشین (هرگز به‌عنوان نقص ادراک انسانی تفسیر نمی‌شود).
                </p>
              </div>

              <div className="border border-slate-200 bg-white rounded-md p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    بارگذاری ویدیو (MP4/AVI/MOV) یا فایل CSV
                    <input
                      type="file"
                      accept=".mp4,.avi,.mov,.mkv,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleFileUpload(f);
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => void loadPreview('sample_data/walker_13pt.mp4')}
                    className="px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                  >
                    بارگذاری ویدیو نمونه ۱۳ نقطه‌ای
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadPreview('sample_data/walker_13pt_ground_truth.csv')}
                    className="px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                  >
                    بارگذاری فایل مختصات مرجع CSV
                  </button>
                </div>

                {loadingInput && <p className="text-xs text-blue-700">در حال استخراج فریم‌ها و ردیابی نقاط...</p>}

                {trackingQuality && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 tabular-nums text-xs">
                    <div className="border border-slate-200 p-3 rounded bg-slate-50">
                      <span className="text-slate-500 block">اعتبار نمایش نقطه‌نورانی</span>
                      <span className="font-semibold text-slate-900">
                        {trackingQuality.is_valid_pld ? 'معتبر' : 'نامعتبر'}
                      </span>
                    </div>
                    <div className="border border-slate-200 p-3 rounded bg-slate-50">
                      <span className="text-slate-500 block">نقاط ردیابی‌شده</span>
                      <span className="font-semibold font-mono text-slate-900" dir="ltr">
                        {trackingQuality.n_points_tracked} (mean det {trackingQuality.n_points_detected_mean.toFixed(2)})
                      </span>
                    </div>
                    <div className="border border-slate-200 p-3 rounded bg-slate-50">
                      <span className="text-slate-500 block">جابه‌جایی هویت نقاط</span>
                      <span className="font-semibold font-mono text-slate-900" dir="ltr">
                        {trackingQuality.identity_switches}
                      </span>
                    </div>
                    <div className="border border-slate-200 p-3 rounded bg-slate-50">
                      <span className="text-slate-500 block">درصد تکمیل مسیرها</span>
                      <span className="font-semibold font-mono text-slate-900" dir="ltr">
                        {(trackingQuality.mean_track_completeness * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <PointLightPlayer
                frames={previewFrames}
                fps={trackingQuality?.fps ?? 30}
                title={`مسیرهای ردیابی‌شده (${sourceLabel})`}
              />
            </div>
          )}

          {/* ۳. تحلیل حرکت و سینماتیک */}
          {page === 'motion' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">۳. تحلیل حرکت و سینماتیک</h1>
                <p className="text-xs text-slate-500 mt-1">
                  دسته ۱: ویژگی‌های محرک · سنجه‌های عینی سرعت، شتاب، پایداری فاصله مفاصل، همبستگی متقاطع، انسجام و تناوب گام‌برداری.
                </p>
              </div>

              {stimulusProps && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
                  {[
                    ['میانگین سرعت', `${stimulusProps.mean_speed_px_s.toFixed(2)} px/s`],
                    ['میانگین شتاب', `${stimulusProps.mean_accel_px_s2.toFixed(1)} px/s²`],
                    ['میانگین فاصله مفاصل', `${stimulusProps.mean_joint_distance_px.toFixed(2)} px`],
                    ['ضریب تغییرات فاصله مفاصل', stimulusProps.joint_distance_cv.toFixed(3)],
                    ['میانگین همبستگی متقاطع', stimulusProps.mean_cross_correlation.toFixed(3)],
                    ['شاخص هماهنگی زمانی', stimulusProps.temporal_coordination_index.toFixed(3)],
                    ['انسجام حرکتی', stimulusProps.motion_coherence.toFixed(3)],
                    ['تناوب گام‌برداری', `${stimulusProps.gait_frequency_hz.toFixed(2)} Hz (${stimulusProps.gait_periodicity_strength.toFixed(2)})`],
                  ].map(([lbl, val]) => (
                    <div key={lbl} className="border border-slate-200 bg-white p-4 rounded-md">
                      <span className="text-xs text-slate-500 block">{lbl}</span>
                      <span className="text-base font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {val}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {kinSeries && (
                <div className="border border-slate-200 bg-white rounded-md p-5 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">سرعت میانگین نقاط در طول فریم‌ها (px/s)</h3>
                  <svg viewBox="0 0 640 160" className="w-full h-40 border border-slate-100 bg-slate-50 rounded">
                    {(() => {
                      const vals = kinSeries.speed_per_frame;
                      if (!vals.length) return null;
                      const maxV = Math.max(...vals, 1);
                      const pts = vals
                        .map((v, i) => `${(i / Math.max(1, vals.length - 1)) * 620 + 10},${145 - (v / maxV) * 125}`)
                        .join(' ');
                      return <polyline fill="none" stroke="#1d4ed8" strokeWidth="2" points={pts} />;
                    })()}
                  </svg>
                </div>
              )}
            </div>
          )}

          {/* ۴. دست‌کاری محرک */}
          {page === 'manipulations' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">۴. دست‌کاری کنترل‌شده محرک</h1>
                <p className="text-xs text-slate-500 mt-1">
                  دسته ۱: ویژگی‌های محرک · نسخه اصلی هرگز بازنویسی نمی‌شود؛ تمام تبدیل‌ها با بذر #{seed} به‌صورت تکرارپذیر ساخته می‌شوند.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {manipulations.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void handleRunManipulation(m.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded border whitespace-nowrap ${
                      selectedManipId === m.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {MANIP_LABELS_FA[m.id] ?? m.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <PointLightPlayer
                  frames={previewFrames}
                  fps={trackingQuality?.fps ?? 30}
                  title="محرک سالم اصلی"
                  accentColor="#0f766e"
                />
                {loadingManip ? (
                  <div className="border border-slate-200 bg-white rounded-md p-8 flex items-center justify-center min-h-[380px] text-xs text-slate-600">
                    در حال اعمال دست‌کاری «{activeManipLabel}»...
                  </div>
                ) : (
                  <PointLightPlayer
                    frames={manipFrames}
                    fps={manipProps?.fps ?? trackingQuality?.fps ?? 30}
                    title={`محرک دست‌کاری‌شده: ${activeManipLabel}`}
                    accentColor="#d97706"
                  />
                )}
              </div>

              {manipProps && (
                <div className="border border-slate-200 bg-white rounded-md p-4 grid grid-cols-2 md:grid-cols-5 gap-3 tabular-nums text-xs">
                  <div>
                    <span className="text-slate-500 block">فریم‌ها / نقاط</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.n_frames} / {manipProps.n_points}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">سرعت میانگین</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.mean_speed_px_s.toFixed(1)} px/s</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">انسجام حرکتی</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.motion_coherence.toFixed(3)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">هماهنگی زمانی</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.temporal_coordination_index.toFixed(3)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">تناوب گام‌برداری</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.gait_periodicity_strength.toFixed(3)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ۵. پیکربندی مشاهده‌گر */}
          {page === 'observers' && healthyParams && pddParams && (
            <div className="space-y-6">
              <ObserverConfigPanel
                healthyParams={healthyParams}
                pddParams={pddParams}
                pddPreset={pddPreset}
                presets={presets}
                onChangeHealthy={setHealthyParams}
                onChangePdd={(p, pr) => {
                  setPddParams(p);
                  setPddPreset(pr);
                }}
                onImportParamsFile={handleImportObserverParams}
                importError={obsImportError}
              />

              <div className="border border-slate-200 bg-white rounded-md p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  اختیاری: ثبت داده‌های رفتاری واقعی (کاملاً مجزا از پیش‌بینی‌های مدل)
                </h3>
                <p className="text-xs text-slate-500">
                  اندازه‌گیری‌های واقعی انسانی برگرفته از مقالات یا آزمایشگاه را برای مقایسه جداگانه وارد کنید تا با نتایج شبیه‌سازی مخلوط نشوند.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                  <input
                    type="text"
                    placeholder="نام مطالعه یا منبع"
                    value={realForm.source}
                    onChange={(e) => setRealForm({ ...realForm, source: e.target.value })}
                    className="px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                  <input
                    type="text"
                    placeholder="برچسب گروه"
                    value={realForm.group}
                    onChange={(e) => setRealForm({ ...realForm, group: e.target.value })}
                    className="px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                  <input
                    type="number"
                    step="0.01"
                    placeholder="دقت مشاهده‌شده (۰ تا ۱)"
                    value={realForm.acc}
                    onChange={(e) => setRealForm({ ...realForm, acc: e.target.value })}
                    className="px-2.5 py-1.5 border border-slate-300 rounded tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!realForm.source.trim()) return;
                      setRealBehavioral((prev) => [
                        ...prev,
                        {
                          source_name: realForm.source.trim(),
                          group_label: realForm.group.trim() || 'گروه تجربی',
                          condition_id: 'original',
                          accuracy: realForm.acc ? Number(realForm.acc) : null,
                          d_prime: realForm.dp ? Number(realForm.dp) : null,
                          notes: 'داده تجربی ثبت‌شده توسط کاربر',
                        },
                      ]);
                      setRealForm({ source: '', group: 'گروه تجربی PDD', acc: '', dp: '' });
                    }}
                    className="px-3 py-1.5 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 whitespace-nowrap"
                  >
                    افزودن رکورد تجربی
                  </button>
                </div>
                {realBehavioral.length > 0 && (
                  <ul className="text-xs font-mono text-slate-700 space-y-1 pt-2">
                    {realBehavioral.map((r, i) => (
                      <li key={i}>
                        {r.source_name} · {r.group_label} · acc={r.accuracy ?? 'n/a'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* ۶. اجرای شبیه‌سازی */}
          {page === 'simulation' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">۶. اجرای شبیه‌سازی محاسباتی</h1>
                <p className="text-xs text-slate-500 mt-1">
                  اجرای {nTrials} آزمایش در هر شرط در پارادایم {taskMode.toUpperCase()} با بذر تصادفی قطعی #{seed}.
                </p>
              </div>
              <div className="border border-slate-200 bg-white rounded-md p-6 space-y-4">
                <button
                  type="button"
                  disabled={runningSim}
                  onClick={() => void handleRunSimulation(false)}
                  className="px-5 py-2.5 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {runningSim ? 'در حال اجرای شبیه‌سازی کامل...' : 'اجرای خط لوله کامل شبیه‌سازی'}
                </button>

                {report && (
                  <div className="space-y-3 pt-2">
                    <p className="text-xs font-semibold text-amber-800">
                      شبیه‌سازی فرضی - داده بالینی بیمار نیست
                    </p>
                    <div className="overflow-x-auto border border-slate-200 rounded">
                      <table className="min-w-full text-xs tabular-nums">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr>
                            <th className="text-right px-3 py-2 font-semibold">مشاهده‌گر</th>
                            <th className="text-right px-3 py-2 font-semibold">دقت</th>
                            <th className="text-right px-3 py-2 font-semibold">نرخ اصابت</th>
                            <th className="text-right px-3 py-2 font-semibold">هشدار کاذب</th>
                            <th className="text-right px-3 py-2 font-semibold">d-prime</th>
                            <th className="text-right px-3 py-2 font-semibold">معیار (c)</th>
                            <th className="text-right px-3 py-2 font-semibold">وضعیت علمی</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {[report.healthy_baseline_sdt, report.pdd_baseline_sdt].map((row) => (
                            <tr key={row.observer_name}>
                              <td className="px-3 py-2 font-medium">{row.observer_name}</td>
                              <td className="px-3 py-2 font-mono" dir="ltr">{(row.accuracy * 100).toFixed(1)}%</td>
                              <td className="px-3 py-2 font-mono" dir="ltr">{(row.hit_rate * 100).toFixed(1)}%</td>
                              <td className="px-3 py-2 font-mono" dir="ltr">{(row.false_alarm_rate * 100).toFixed(1)}%</td>
                              <td className="px-3 py-2 font-mono" dir="ltr">{row.d_prime.toFixed(3)}</td>
                              <td className="px-3 py-2 font-mono" dir="ltr">{row.criterion.toFixed(3)}</td>
                              <td className="px-3 py-2 text-slate-600">
                                {row.is_hypothetical ? 'شبیه‌سازی فرضی - داده بالینی بیمار نیست' : 'مدل مرجع سالم'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ۷. نتایج آماری */}
          {page === 'statistics' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">۷. مقایسه‌های آماری، روان‌سنجی و تحلیل حساسیت</h1>
                <p className="text-xs text-amber-800 mt-1">
                  دسته ۳: پیش‌بینی‌های مدل · شبیه‌سازی فرضی - داده بالینی بیمار نیست
                </p>
              </div>
              {!report ? (
                <div className="border border-slate-200 bg-white rounded-md p-6 text-sm text-slate-600">
                  برای محاسبه بازه‌های اطمینان بوت‌استرپ، آستانه‌های روان‌سنجی و رتبه‌بندی حساسیت پارامترها، دکمه <strong>اجرای شبیه‌سازی</strong> را در نوار بالا بزنید.
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 tabular-nums">
                    <div className="border border-slate-200 bg-white p-4 rounded-md">
                      <span className="text-xs text-slate-500 block">اختلاف دقت (سالم منهای PDD)</span>
                      <span className="text-xl font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {report.comparison_stats.accuracy_diff_healthy_minus_pdd >= 0 ? '+' : ''}
                        {report.comparison_stats.accuracy_diff_healthy_minus_pdd.toFixed(3)}
                      </span>
                      <span className="text-xs font-mono text-slate-500" dir="ltr">
                        95% CI [{report.comparison_stats.accuracy_diff_ci95[0].toFixed(3)}, {report.comparison_stats.accuracy_diff_ci95[1].toFixed(3)}]
                      </span>
                    </div>
                    <div className="border border-slate-200 bg-white p-4 rounded-md">
                      <span className="text-xs text-slate-500 block">اختلاف d-prime (سالم منهای PDD)</span>
                      <span className="text-xl font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {report.comparison_stats.d_prime_diff_healthy_minus_pdd >= 0 ? '+' : ''}
                        {report.comparison_stats.d_prime_diff_healthy_minus_pdd.toFixed(3)}
                      </span>
                      <span className="text-xs font-mono text-slate-500" dir="ltr">
                        95% CI [{report.comparison_stats.d_prime_diff_ci95[0].toFixed(3)}, {report.comparison_stats.d_prime_diff_ci95[1].toFixed(3)}]
                      </span>
                    </div>
                    <div className="border border-slate-200 bg-white p-4 rounded-md">
                      <span className="text-xs text-slate-500 block">اندازه اثر (Cohen&apos;s d)</span>
                      <span className="text-xl font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {report.comparison_stats.cohens_d.toFixed(3)}
                      </span>
                      <span className="text-xs text-slate-500">
                        {report.comparison_stats.n_bootstrap} نمونه‌گیری بوت‌استرپ
                      </span>
                    </div>
                  </div>

                  {['fig3_observer_sdt_comparison.png', 'fig4_stimulus_manipulations.png', 'fig5_psychometric_functions.png', 'fig6_parameter_sensitivity.png'].map((fname) => (
                    <div key={fname} className="border border-slate-200 bg-white rounded-md p-4">
                      <img
                        src={getFigureUrl(fname, `seed=${report.config.seed}`)}
                        alt={fname}
                        referrerPolicy="no-referrer"
                        className="w-full max-w-4xl"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ۸. گزارش پاسخ‌ها (Q1–Q9) */}
          {page === 'answers' && (
            !report ? (
              <div className="border border-slate-200 bg-white rounded-md p-6 space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">۸. گزارش پاسخ‌ها (سوال‌های ۱ تا ۹)</h2>
                <p className="text-sm text-slate-600">
                  در این نشست هنوز شبیه‌سازی اجرا نشده است. برای اجرای تحلیل روی {sourceLabel} روی دکمه زیر کلیک کنید.
                </p>
                <button
                  type="button"
                  disabled={runningSim}
                  onClick={() => void handleRunSimulation(false)}
                  className="px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 whitespace-nowrap"
                >
                  {runningSim ? 'در حال تولید گزارش...' : 'اجرای تحلیل و تولید گزارش Q1–Q9'}
                </button>
              </div>
            ) : (
              <AnswersReportView report={report} />
            )
          )}

          {/* ۹. خروجی فایل‌ها */}
          {page === 'export' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">۹. دریافت خروجی گزارش، جدول‌های CSV و نمودارها</h1>
                  <p className="text-xs text-slate-500 mt-1">
                    دانلود گزارش PDF فارسی و انگلیسی، فایل‌های ساخت‌یافته CSV، Markdown، HTML، JSON و شکل‌های ۲۰۰ DPI.
                  </p>
                </div>
                {inElectron && (
                  <button
                    type="button"
                    onClick={() => void window.electronAPI?.openDataFolder()}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    باز کردن پوشه خروجی‌ها
                  </button>
                )}
              </div>

              {exportNotice && (
                <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 px-4 py-2.5 rounded text-xs font-mono">
                  {exportNotice}
                </div>
              )}

              {!report ? (
                <div className="border border-slate-200 bg-white rounded-md p-6 text-sm text-slate-600">
                  ابتدا شبیه‌سازی را اجرا کنید تا فایل‌های PDF، CSV و PNG تولید شوند.
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="border border-slate-200 bg-white rounded-md p-5 flex flex-wrap gap-3">
                    {report.artifacts.pdf_report_fa && (
                      <button
                        type="button"
                        onClick={() => void handleDownloadArtifact('pdf-fa')}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        دانلود گزارش PDF (فارسی)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('pdf')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      دانلود گزارش PDF (انگلیسی)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('markdown-fa')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      فایل Markdown فارسی
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('html-fa')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      فایل HTML فارسی
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('markdown')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Markdown انگلیسی
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('json')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      فایل کامل JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('csv', 'tracked_trajectories.csv')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      tracked_trajectories.csv
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="border border-slate-200 bg-white rounded-md p-5 space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900">جدول‌های CSV</h3>
                      <div className="flex flex-col gap-1.5" dir="ltr">
                        {Object.keys(report.artifacts.csv_tables).map((cname) => (
                          <button
                            key={cname}
                            type="button"
                            onClick={() => void handleDownloadArtifact('csv', cname)}
                            className="text-xs font-mono text-blue-700 hover:underline text-left"
                          >
                            {cname}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="border border-slate-200 bg-white rounded-md p-5 space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900">نمودارهای PNG</h3>
                      <div className="flex flex-col gap-1.5" dir="ltr">
                        {Object.keys(report.artifacts.figures).map((fname) => (
                          <button
                            key={fname}
                            type="button"
                            onClick={() => void handleDownloadArtifact('figure', fname)}
                            className="text-xs font-mono text-blue-700 hover:underline text-left"
                          >
                            {fname}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ۱۰ تا ۱۵: سامانه آزمایش رفتاری و پژوهش انسانی PDD */}
          {page === 'study_stimuli' && <StimulusLibraryPanel actorRole={actorRole} />}
          {page === 'study_participants' && (
            <ParticipantManagerPanel
              actorRole={actorRole}
              onStartExperimentForParticipant={(pid) => {
                setActiveExpParticipant(pid);
                setPage('study_experiment');
              }}
            />
          )}
          {page === 'study_experiment' && (
            <BehavioralExperimentRunner
              actorRole={actorRole}
              preselectedParticipantId={activeExpParticipant}
            />
          )}
          {page === 'study_analysis' && <BehavioralAnalysisPanel actorRole={actorRole} />}
          {page === 'study_comparison' && <HumanVsModelPanel actorRole={actorRole} />}
          {page === 'study_settings' && <StudyReportsAndSettingsPanel actorRole={actorRole} />}
        </main>
      </div>
    </div>
  );
}
