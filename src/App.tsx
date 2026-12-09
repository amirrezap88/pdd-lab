import React, { useEffect, useState } from 'react';
import { Download, FolderOpen, Play, Upload } from 'lucide-react';
import { AnswersReportView } from './components/AnswersReportView';
import { ObserverConfigPanel } from './components/ObserverConfigPanel';
import { PointLightPlayer } from './components/PointLightPlayer';
import { TopNav } from './components/layout/TopNav';
import { SidebarNav } from './components/layout/SidebarNav';
import { HomeOverviewPanel } from './components/overview/HomeOverviewPanel';
import { UserGuidePanel } from './components/guide/UserGuidePanel';
import { StimulusLibraryPanel } from './components/study/StimulusLibraryPanel';
import { ParticipantManagerPanel } from './components/study/ParticipantManagerPanel';
import { BehavioralExperimentRunner } from './components/study/BehavioralExperimentRunner';
import { BehavioralAnalysisPanel } from './components/study/BehavioralAnalysisPanel';
import { HumanVsModelPanel } from './components/study/HumanVsModelPanel';
import { StudyReportsAndSettingsPanel } from './components/study/StudyReportsAndSettingsPanel';
import { PddRithmPanel } from './components/simulation/PddRithmPanel';
import { AiQ1IsolatedPanel } from './components/study/AiQ1IsolatedPanel';
import {
  apiGetDefaults,
  apiManipulate,
  apiParseObserverParams,
  apiPreviewInput,
  apiRunSimulation,
  apiStudyAction,
  apiUploadFile,
  fileToBase64,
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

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
      void apiStudyAction('virtual_cohort_bootstrap', { n_pdd: 25, n_hc: 5, seed: 42 }, 'researcher').catch(() => {});
    })();
  }, []);

  function navigateTo(nextPage: PageId) {
    setPage(nextPage);
    setMobileMenuOpen(false);
  }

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
      const base64 = await fileToBase64(file);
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
        navigateTo('answers');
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
    <div className="min-h-screen flex flex-col text-slate-900" dir="rtl" lang="fa">
      <TopNav
        page={page}
        runningSim={runningSim}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
        onNavigate={navigateTo}
        onRunSimulation={() => void handleRunSimulation(true)}
      />

      <div className="flex-1 flex flex-col lg:flex-row">
        <SidebarNav
          page={page}
          actorRole={actorRole}
          seed={seed}
          nTrials={nTrials}
          taskMode={taskMode}
          mobileOpen={mobileMenuOpen}
          onSelectPage={navigateTo}
          onChangeActorRole={setActorRole}
          onChangeSeed={setSeed}
          onChangeNTrials={setNTrials}
          onChangeTaskMode={setTaskMode}
        />

        <main className="flex-1 p-5 md:p-8 max-w-6xl w-full mx-auto space-y-6">
          {errorMsg && (
            <div className="glass-card border-rose-300 bg-rose-50/80 text-rose-900 px-4 py-3 rounded-xl text-xs">
              خطا: {errorMsg}
            </div>
          )}

          {/* نمای کلی */}
          {page === 'dashboard' && (
            <HomeOverviewPanel
              actorRole={actorRole}
              sourceLabel={sourceLabel}
              trackingQuality={trackingQuality}
              stimulusProps={stimulusProps}
              previewFrames={previewFrames}
              report={report}
              runningSim={runningSim}
              onNavigate={navigateTo}
              onRunSimulation={() => void handleRunSimulation(true)}
            />
          )}

          {/* راهنمای کامل استفاده */}
          {page === 'guide' && <UserGuidePanel onNavigate={navigateTo} />}

          {/* ورودی ویدیو یا CSV */}
          {page === 'upload' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">ورودی ویدیو یا فایل مختصات (CSV)</h1>
                <p className="text-xs text-slate-500 mt-1">
                  دسته ۱: ویژگی‌های فیزیکی محرک و کیفیت ردیابی بینایی ماشین (هرگز به‌عنوان نقص ادراک انسانی تفسیر نمی‌شود).
                </p>
              </div>

              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 cursor-pointer whitespace-nowrap shadow-sm">
                    <Upload className="w-3.5 h-3.5" />
                    بارگذاری ویدیو (<bdi dir="ltr">MP4/AVI/MOV</bdi>) یا فایل <bdi dir="ltr">CSV</bdi>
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
                    className="px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                  >
                    بارگذاری ویدیو نمونه ۱۳ نقطه‌ای
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadPreview('sample_data/walker_13pt_ground_truth.csv')}
                    className="px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                  >
                    بارگذاری فایل مختصات مرجع <bdi dir="ltr">CSV</bdi>
                  </button>
                </div>

                {loadingInput && <p className="text-xs text-teal-700">در حال استخراج فریم‌ها و ردیابی نقاط...</p>}

                {trackingQuality && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 tabular-nums text-xs">
                    <div className="glass-subtle p-3 rounded-xl">
                      <span className="text-slate-600 block">اعتبار نمایش نقطه‌نورانی</span>
                      <span className="font-semibold text-slate-900">
                        {trackingQuality.is_valid_pld ? 'معتبر' : 'نامعتبر'}
                      </span>
                    </div>
                    <div className="glass-subtle p-3 rounded-xl">
                      <span className="text-slate-600 block">نقاط ردیابی‌شده</span>
                      <span className="font-semibold font-mono text-slate-900" dir="ltr">
                        {trackingQuality.n_points_tracked} (mean det {trackingQuality.n_points_detected_mean.toFixed(2)})
                      </span>
                    </div>
                    <div className="glass-subtle p-3 rounded-xl">
                      <span className="text-slate-600 block">جابه‌جایی هویت نقاط</span>
                      <span className="font-semibold font-mono text-slate-900" dir="ltr">
                        {trackingQuality.identity_switches}
                      </span>
                    </div>
                    <div className="glass-subtle p-3 rounded-xl">
                      <span className="text-slate-600 block">درصد تکمیل مسیرها</span>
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

          {/* تحلیل حرکت و سینماتیک */}
          {page === 'motion' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">تحلیل حرکت و سینماتیک</h1>
                <p className="text-xs text-slate-600 mt-1">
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
                    <div key={lbl} className="glass-card p-4 rounded-2xl">
                      <span className="text-xs text-slate-600 block">{lbl}</span>
                      <span className="text-base font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {val}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {kinSeries && (
                <div className="glass-card rounded-2xl p-5 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    سرعت میانگین نقاط در طول فریم‌ها (<bdi dir="ltr">px/s</bdi>)
                  </h3>
                  <svg viewBox="0 0 640 160" className="w-full h-40 glass-subtle rounded-xl">
                    {(() => {
                      const vals = kinSeries.speed_per_frame;
                      if (!vals.length) return null;
                      const maxV = Math.max(...vals, 1);
                      const pts = vals
                        .map((v, i) => `${(i / Math.max(1, vals.length - 1)) * 620 + 10},${145 - (v / maxV) * 125}`)
                        .join(' ');
                      return <polyline fill="none" stroke="#0f766e" strokeWidth="2" points={pts} />;
                    })()}
                  </svg>
                </div>
              )}
            </div>
          )}

          {/* دست‌کاری محرک */}
          {page === 'manipulations' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">دست‌کاری کنترل‌شده محرک</h1>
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
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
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
                  <div className="glass-card rounded-2xl p-8 flex items-center justify-center min-h-[380px] text-xs text-slate-600">
                    در حال اعمال دست‌کاری «{activeManipLabel}»...
                  </div>
                ) : (
                  <PointLightPlayer
                    frames={manipFrames}
                    fps={manipProps?.fps ?? trackingQuality?.fps ?? 30}
                    title={`محرک دست‌کاری‌شده: ${activeManipLabel}`}
                    accentColor="#b45309"
                  />
                )}
              </div>

              {manipProps && (
                <div className="glass-card rounded-2xl p-4 grid grid-cols-2 md:grid-cols-5 gap-3 tabular-nums text-xs">
                  <div>
                    <span className="text-slate-600 block">فریم‌ها / نقاط</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.n_frames} / {manipProps.n_points}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block">سرعت میانگین</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.mean_speed_px_s.toFixed(1)} px/s</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block">انسجام حرکتی</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.motion_coherence.toFixed(3)}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block">هماهنگی زمانی</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.temporal_coordination_index.toFixed(3)}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block">تناوب گام‌برداری</span>
                    <span className="font-mono font-semibold" dir="ltr">{manipProps.gait_periodicity_strength.toFixed(3)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* منطق ریاضی و کدنویسی شبیه‌سازی (pdd rithm) */}
          {page === 'pdd_rithm' && <PddRithmPanel />}

          {/* پیکربندی مشاهده‌گر */}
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

              <div className="glass-card rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  اختیاری: ثبت داده‌های رفتاری واقعی (کاملاً مجزا از پیش‌بینی‌های مدل)
                </h3>
                <p className="text-xs text-slate-600">
                  اندازه‌گیری‌های واقعی انسانی برگرفته از مقالات یا آزمایشگاه را برای مقایسه جداگانه وارد کنید تا با نتایج شبیه‌سازی مخلوط نشوند.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                  <input
                    type="text"
                    placeholder="نام مطالعه یا منبع"
                    value={realForm.source}
                    onChange={(e) => setRealForm({ ...realForm, source: e.target.value })}
                    className="px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="برچسب گروه"
                    value={realForm.group}
                    onChange={(e) => setRealForm({ ...realForm, group: e.target.value })}
                    className="px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
                  />
                  <input
                    type="number"
                    step="0.01"
                    placeholder="دقت مشاهده‌شده (۰ تا ۱)"
                    value={realForm.acc}
                    onChange={(e) => setRealForm({ ...realForm, acc: e.target.value })}
                    className="px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg tabular-nums"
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
                    className="px-3 py-1.5 bg-slate-900 text-white rounded-lg font-medium hover:bg-slate-800 whitespace-nowrap"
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

          {/* اجرای شبیه‌سازی */}
          {page === 'simulation' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">اجرای شبیه‌سازی محاسباتی</h1>
                <p className="text-xs text-slate-600 mt-1">
                  اجرای {nTrials} آزمایش در هر شرط در پارادایم <bdi dir="ltr">{taskMode.toUpperCase()}</bdi> با بذر تصادفی قطعی #{seed}.
                </p>
              </div>
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <button
                  type="button"
                  disabled={runningSim}
                  onClick={() => void handleRunSimulation(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-60 shadow-sm whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {runningSim ? 'در حال اجرای شبیه‌سازی کامل...' : 'اجرای خط لوله کامل شبیه‌سازی'}
                </button>

                {report && (
                  <div className="space-y-3 pt-2">
                    <p className="text-xs font-semibold text-amber-800">
                      شبیه‌سازی فرضی - داده بالینی بیمار نیست
                    </p>
                    <div className="overflow-x-auto glass-subtle rounded-xl">
                      <table className="min-w-full text-xs tabular-nums">
                        <thead className="bg-slate-100/70 border-b border-slate-200/70">
                          <tr>
                            <th className="text-right px-3 py-2 font-semibold">مشاهده‌گر</th>
                            <th className="text-right px-3 py-2 font-semibold">دقت</th>
                            <th className="text-right px-3 py-2 font-semibold">نرخ اصابت</th>
                            <th className="text-right px-3 py-2 font-semibold">هشدار کاذب</th>
                            <th className="text-right px-3 py-2 font-semibold"><bdi dir="ltr">d-prime</bdi></th>
                            <th className="text-right px-3 py-2 font-semibold">معیار (c)</th>
                            <th className="text-right px-3 py-2 font-semibold">وضعیت علمی</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/50">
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

          {/* نتایج آماری و نمودارها */}
          {page === 'statistics' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-slate-900">مقایسه‌های آماری، روان‌سنجی و تحلیل حساسیت</h1>
                <p className="text-xs text-amber-800 mt-1">
                  دسته ۳: پیش‌بینی‌های مدل · شبیه‌سازی فرضی - داده بالینی بیمار نیست
                </p>
              </div>
              {!report ? (
                <div className="glass-card rounded-2xl p-6 text-sm text-slate-600">
                  برای محاسبه بازه‌های اطمینان بوت‌استرپ، آستانه‌های روان‌سنجی و رتبه‌بندی حساسیت پارامترها، دکمه <strong>اجرای شبیه‌سازی</strong> را در نوار بالا بزنید.
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 tabular-nums">
                    <div className="glass-card p-4 rounded-2xl">
                      <span className="text-xs text-slate-600 block">اختلاف دقت (سالم منهای <bdi dir="ltr">PDD</bdi>)</span>
                      <span className="text-xl font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {report.comparison_stats.accuracy_diff_healthy_minus_pdd >= 0 ? '+' : ''}
                        {report.comparison_stats.accuracy_diff_healthy_minus_pdd.toFixed(3)}
                      </span>
                      <span className="text-xs font-mono text-slate-500" dir="ltr">
                        95% CI [{report.comparison_stats.accuracy_diff_ci95[0].toFixed(3)}, {report.comparison_stats.accuracy_diff_ci95[1].toFixed(3)}]
                      </span>
                    </div>
                    <div className="glass-card p-4 rounded-2xl">
                      <span className="text-xs text-slate-600 block">اختلاف <bdi dir="ltr">d-prime</bdi> (سالم منهای <bdi dir="ltr">PDD</bdi>)</span>
                      <span className="text-xl font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {report.comparison_stats.d_prime_diff_healthy_minus_pdd >= 0 ? '+' : ''}
                        {report.comparison_stats.d_prime_diff_healthy_minus_pdd.toFixed(3)}
                      </span>
                      <span className="text-xs font-mono text-slate-500" dir="ltr">
                        95% CI [{report.comparison_stats.d_prime_diff_ci95[0].toFixed(3)}, {report.comparison_stats.d_prime_diff_ci95[1].toFixed(3)}]
                      </span>
                    </div>
                    <div className="glass-card p-4 rounded-2xl">
                      <span className="text-xs text-slate-600 block">اندازه اثر (<bdi dir="ltr">Cohen&apos;s d</bdi>)</span>
                      <span className="text-xl font-mono font-semibold text-slate-900 mt-1 block" dir="ltr">
                        {report.comparison_stats.cohens_d.toFixed(3)}
                      </span>
                      <span className="text-xs text-slate-500">
                        {report.comparison_stats.n_bootstrap} نمونه‌گیری بوت‌استرپ
                      </span>
                    </div>
                  </div>

                  {['fig3_observer_sdt_comparison.png', 'fig4_stimulus_manipulations.png', 'fig5_psychometric_functions.png', 'fig6_parameter_sensitivity.png'].map((fname) => (
                    <div key={fname} className="glass-card rounded-2xl p-4">
                      <img
                        src={getFigureUrl(fname, `seed=${report.config.seed}`)}
                        alt={fname}
                        referrerPolicy="no-referrer"
                        className="w-full max-w-4xl rounded-xl"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* پاسخ‌ها (Q1–Q9) */}
          {page === 'answers' && (
            !report ? (
              <div className="glass-card rounded-2xl p-6 space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">گزارش پاسخ‌های علمی (سوال‌های ۱ تا ۹)</h2>
                <p className="text-sm text-slate-600">
                  در این نشست هنوز شبیه‌سازی اجرا نشده است. برای اجرای تحلیل روی <bdi dir="ltr">{sourceLabel}</bdi> روی دکمه زیر کلیک کنید.
                </p>
                <button
                  type="button"
                  disabled={runningSim}
                  onClick={() => void handleRunSimulation(false)}
                  className="px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 whitespace-nowrap shadow-sm"
                >
                  {runningSim ? 'در حال تولید گزارش...' : 'اجرای تحلیل و تولید گزارش Q1–Q9'}
                </button>
              </div>
            ) : (
              <AnswersReportView report={report} />
            )
          )}

          {/* خروجی فایل‌های مدل */}
          {page === 'export' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">دریافت خروجی گزارش مدل، جدول‌های <bdi dir="ltr">CSV</bdi> و نمودارها</h1>
                  <p className="text-xs text-slate-600 mt-1">
                    دانلود گزارش <bdi dir="ltr">PDF</bdi> فارسی (<bdi dir="ltr">B Nazanin 12pt</bdi>) و انگلیسی (<bdi dir="ltr">Times New Roman 12pt</bdi>)، فایل‌های <bdi dir="ltr">CSV</bdi>، <bdi dir="ltr">Markdown</bdi>، <bdi dir="ltr">HTML</bdi> و <bdi dir="ltr">JSON</bdi>.
                  </p>
                </div>
                {inElectron && (
                  <button
                    type="button"
                    onClick={() => void window.electronAPI?.openDataFolder()}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    باز کردن پوشه خروجی‌ها
                  </button>
                )}
              </div>

              {exportNotice && (
                <div className="glass-card border-emerald-300 bg-emerald-50/80 text-emerald-900 px-4 py-2.5 rounded-xl text-xs font-mono">
                  {exportNotice}
                </div>
              )}

              {!report ? (
                <div className="glass-card rounded-2xl p-6 text-sm text-slate-600">
                  ابتدا شبیه‌سازی را اجرا کنید تا فایل‌های <bdi dir="ltr">PDF</bdi>، <bdi dir="ltr">CSV</bdi> و <bdi dir="ltr">PNG</bdi> تولید شوند.
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="glass-card rounded-2xl p-5 flex flex-wrap gap-3">
                    {report.artifacts.pdf_report_fa && (
                      <button
                        type="button"
                        onClick={() => void handleDownloadArtifact('pdf-fa')}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 whitespace-nowrap shadow-sm"
                      >
                        <Download className="w-3.5 h-3.5" />
                        دانلود گزارش <bdi dir="ltr">PDF</bdi> (فارسی · <bdi dir="ltr">B Nazanin 12pt</bdi>)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('pdf')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800 whitespace-nowrap shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      دانلود گزارش <bdi dir="ltr">PDF</bdi> (انگلیسی · <bdi dir="ltr">Times New Roman 12pt</bdi>)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('markdown-fa')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      فایل <bdi dir="ltr">Markdown</bdi> فارسی
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('html-fa')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      فایل <bdi dir="ltr">HTML</bdi> فارسی
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('markdown')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <bdi dir="ltr">Markdown</bdi> انگلیسی
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('json')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      فایل کامل <bdi dir="ltr">JSON</bdi>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadArtifact('csv', 'tracked_trajectories.csv')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium glass-subtle text-slate-800 rounded-xl hover:bg-white/90 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <bdi dir="ltr">tracked_trajectories.csv</bdi>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="glass-card rounded-2xl p-5 space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900">جدول‌های <bdi dir="ltr">CSV</bdi></h3>
                      <div className="flex flex-col gap-1.5" dir="ltr">
                        {Object.keys(report.artifacts.csv_tables).map((cname) => (
                          <button
                            key={cname}
                            type="button"
                            onClick={() => void handleDownloadArtifact('csv', cname)}
                            className="text-xs font-mono text-teal-700 hover:underline text-left"
                          >
                            {cname}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="glass-card rounded-2xl p-5 space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900">نمودارهای <bdi dir="ltr">PNG</bdi></h3>
                      <div className="flex flex-col gap-1.5" dir="ltr">
                        {Object.keys(report.artifacts.figures).map((fname) => (
                          <button
                            key={fname}
                            type="button"
                            onClick={() => void handleDownloadArtifact('figure', fname)}
                            className="text-xs font-mono text-teal-700 hover:underline text-left"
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

          {/* سامانه آزمایش رفتاری و پژوهش انسانی PDD */}
          {page === 'study_stimuli' && <StimulusLibraryPanel actorRole={actorRole} />}
          {page === 'study_participants' && (
            <ParticipantManagerPanel
              actorRole={actorRole}
              onStartExperimentForParticipant={(pid) => {
                setActiveExpParticipant(pid);
                navigateTo('study_experiment');
              }}
              onNavigate={navigateTo}
            />
          )}
          {page === 'study_ai_q1' && <AiQ1IsolatedPanel actorRole={actorRole} />}
          {page === 'study_experiment' && (
            <BehavioralExperimentRunner
              actorRole={actorRole}
              preselectedParticipantId={activeExpParticipant}
            />
          )}
          {page === 'study_analysis' && (
            <BehavioralAnalysisPanel actorRole={actorRole} onNavigate={navigateTo} />
          )}
          {page === 'study_comparison' && <HumanVsModelPanel actorRole={actorRole} />}
          {page === 'study_settings' && <StudyReportsAndSettingsPanel actorRole={actorRole} />}
        </main>
      </div>
    </div>
  );
}
