import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Sparkles, Upload } from 'lucide-react';
import { PointLightPlayer } from '../PointLightPlayer';
import { apiStudyAction, apiStudyUploadStimulus } from '../../utils/apiClient';
import type { ActorRole, DesignBalanceReport, LibraryStimulus } from '../../types';

interface Props {
  actorRole: ActorRole;
}

export function StimulusLibraryPanel({ actorRole }: Props) {
  const [stimuli, setStimuli] = useState<LibraryStimulus[]>([]);
  const [balance, setBalance] = useState<DesignBalanceReport | null>(null);
  const [selected, setSelected] = useState<LibraryStimulus | null>(null);
  const [selectedFrames, setSelectedFrames] = useState<number[][][]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [genForm, setGenForm] = useState({
    stimulus_id: '',
    title_fa: '',
    is_biological: 'biological' as 'biological' | 'scrambled' | 'non_bio_control',
    activity: 'walking' as 'walking' | 'running',
    direction_screen: 'right' as 'right' | 'left',
    speed_category: 'slow' as 'slow' | 'fast',
    gait_freq_hz: 0.8,
    duration_sec: 3.0,
    seed: 512,
  });

  const [uploadMeta, setUploadMeta] = useState({
    title_fa: '',
    is_biological: 'biological' as 'biological' | 'scrambled' | 'non_bio_control',
    activity: 'walking',
    direction_screen: 'right',
    speed_category: 'slow',
    license_source: 'External Research Video / Custom Import',
  });

  async function refreshLibrary() {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiStudyAction<{ stimuli: LibraryStimulus[]; balance: DesignBalanceReport }>(
        'stimuli_list',
        { include_answers: true },
        actorRole
      );
      setStimuli(res.stimuli || []);
      setBalance(res.balance || null);
      if (res.stimuli?.length && !selected) {
        void loadDetail(res.stimuli[0].stimulus_id);
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(stimulusId: string) {
    try {
      const res = await apiStudyAction<{ stimulus: LibraryStimulus }>(
        'stimulus_get',
        { stimulus_id: stimulusId, include_answers: true, include_trajectories: true },
        actorRole
      );
      setSelected(res.stimulus);
      setSelectedFrames(res.stimulus.trajectories_preview || []);
    } catch (e: any) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    void refreshLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSeedStandard() {
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction('stimuli_seed', { overwrite: false }, actorRole);
      setMsg(
        `کتابخانه استاندارد بررسی شد: ${res.created_count} محرک جدید ایجاد و ${res.skipped_count} محرک موجود حفظ شدند.`
      );
      await refreshLibrary();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGenerateCustom(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction<{ stimulus: LibraryStimulus }>('stimulus_generate', genForm, actorRole);
      setMsg(`محرک جدید ${res.stimulus.stimulus_id} با موفقیت تولید و ثبت شد.`);
      await refreshLibrary();
      await loadDetail(res.stimulus.stimulus_id);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadFile(file: File) {
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const base64 = btoa(bin);
      const res = await apiStudyUploadStimulus(
        file.name,
        base64,
        { ...uploadMeta, title_fa: uploadMeta.title_fa || file.name },
        actorRole
      );
      setMsg(`محرک خارجی ${res.stimulus.stimulus_id} وارد کتابخانه شد و تحلیل سینماتیک آن انجام گردید.`);
      await refreshLibrary();
      await loadDetail(res.stimulus.stimulus_id);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTogglePilotOrStatus(st: LibraryStimulus, patch: Record<string, unknown>) {
    try {
      const res = await apiStudyAction<{ stimulus: LibraryStimulus; balance: DesignBalanceReport }>(
        'stimulus_update',
        { stimulus_id: st.stimulus_id, ...patch },
        actorRole
      );
      setSelected(res.stimulus);
      setBalance(res.balance);
      setStimuli((prev) => prev.map((x) => (x.stimulus_id === st.stimulus_id ? res.stimulus : x)));
      setMsg(`به‌روزرسانی متادیتای ${st.stimulus_id} ثبت شد.`);
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">۱۰. مولد و کتابخانه محرک‌های آزمایش انسانی (PLD)</h1>
          <p className="text-xs text-slate-500 mt-1">
            مدیریت محرک‌های استاندارد بیومکانیکی ۱۳-نقطه‌ای (راه رفتن و دویدن، چپ/راست صفحه، آهسته/سریع) همراه با محرک‌های کنترل غیربیولوژیک و کلید پاسخ‌های صحیح پژوهشگر.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSeedStandard()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          ایجاد کتابخانه استاندارد متوازن (۱۲ محرک + ۲ تمرینی)
        </button>
      </div>

      {err && <div className="border border-rose-300 bg-rose-50 text-rose-900 px-4 py-2.5 rounded text-xs">{err}</div>}
      {msg && <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 px-4 py-2.5 rounded text-xs">{msg}</div>}

      {/* Design Balance Checker */}
      {balance && (
        <div className="border border-slate-200 bg-white rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">ماتریس تعادل طراحی آزمایش (Design Balance Check)</h2>
            <div className="flex flex-wrap gap-3 text-xs tabular-nums">
              <span className="px-2.5 py-1 rounded bg-slate-100 text-slate-800">
                معتبر کل: <strong className="font-mono">{balance.total_validated_stimuli}</strong> (حداقل هدف: ۱۰)
              </span>
              <span className="px-2.5 py-1 rounded bg-teal-50 text-teal-900">
                بیولوژیک: <strong className="font-mono">{balance.biological_count}</strong>
              </span>
              <span className="px-2.5 py-1 rounded bg-amber-50 text-amber-900">
                کنترل/غیربیولوژیک: <strong className="font-mono">{balance.control_non_biological_count}</strong>
              </span>
              <span
                className={`px-2.5 py-1 rounded font-semibold ${
                  balance.is_factorial_balanced && balance.has_controls
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-rose-50 text-rose-800'
                }`}
              >
                {balance.is_factorial_balanced && balance.has_controls ? 'طراحی ۲×۲×۲ + کنترل متوازن است' : 'نیاز به تکمیل سلول‌ها'}
              </span>
            </div>
          </div>

          {balance.warnings.length > 0 && (
            <ul className="border border-amber-300 bg-amber-50 rounded p-3 text-xs text-amber-900 list-disc pr-5 space-y-1">
              {balance.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs tabular-nums">
            {balance.cells.map((c) => (
              <div
                key={`${c.activity}-${c.speed_category}-${c.direction_screen}`}
                className={`p-2.5 rounded border ${
                  c.count === 0 ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="font-medium text-slate-800">
                  {c.activity === 'walking' ? 'راه رفتن' : 'دویدن'} · {c.speed_category === 'slow' ? 'آهسته' : 'سریع'} ·{' '}
                  {c.direction_screen === 'right' ? 'راست' : 'چپ'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">
                  count={c.count} {c.stimulus_ids.length ? `(${c.stimulus_ids[0]})` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Generator & External Importer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleGenerateCustom} className="border border-slate-200 bg-white rounded-md p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Plus className="w-4 h-4" />
            تولید محرک سفارشی ۱۳ نقطه‌ای
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">شناسه محرک (اختیاری)</label>
              <input
                type="text"
                dir="ltr"
                placeholder="STIM_CUSTOM_01"
                value={genForm.stimulus_id}
                onChange={(e) => setGenForm({ ...genForm, stimulus_id: e.target.value })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">عنوان فارسی</label>
              <input
                type="text"
                placeholder="راه رفتن سفارشی"
                value={genForm.title_fa}
                onChange={(e) => setGenForm({ ...genForm, title_fa: e.target.value })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">ماهیت</label>
              <select
                value={genForm.is_biological}
                onChange={(e) => setGenForm({ ...genForm, is_biological: e.target.value as any })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
              >
                <option value="biological">حرکت بیولوژیک انسان</option>
                <option value="scrambled">کنترل درهم‌ریخته (Scrambled)</option>
                <option value="non_bio_control">کنترل غیربیولوژیک (Non-Bio)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">نوع حرکت</label>
              <select
                value={genForm.activity}
                onChange={(e) => setGenForm({ ...genForm, activity: e.target.value as any })}
                disabled={genForm.is_biological !== 'biological'}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded disabled:bg-slate-100"
              >
                <option value="walking">راه رفتن (Walking)</option>
                <option value="running">دویدن (Running)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">جهت حرکت در صفحه</label>
              <select
                value={genForm.direction_screen}
                onChange={(e) => setGenForm({ ...genForm, direction_screen: e.target.value as any })}
                disabled={genForm.is_biological !== 'biological'}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded disabled:bg-slate-100"
              >
                <option value="right">به سمت راست (+X)</option>
                <option value="left">به سمت چپ (-X)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">برچسب سرعت / بسامد (Hz)</label>
              <div className="flex gap-1.5">
                <select
                  value={genForm.speed_category}
                  onChange={(e) => {
                    const sc = e.target.value as 'slow' | 'fast';
                    setGenForm({ ...genForm, speed_category: sc, gait_freq_hz: sc === 'slow' ? 0.8 : 1.65 });
                  }}
                  disabled={genForm.is_biological !== 'biological'}
                  className="w-1/2 px-2 py-1.5 border border-slate-300 rounded"
                >
                  <option value="slow">آهسته</option>
                  <option value="fast">سریع</option>
                </select>
                <input
                  type="number"
                  step="0.05"
                  min={0.4}
                  max={3.0}
                  dir="ltr"
                  value={genForm.gait_freq_hz}
                  onChange={(e) => setGenForm({ ...genForm, gait_freq_hz: Number(e.target.value) })}
                  className="w-1/2 px-2 py-1.5 border border-slate-300 rounded font-mono"
                />
              </div>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-60"
          >
            تولید و افزودن به کتابخانه
          </button>
        </form>

        <div className="border border-slate-200 bg-white rounded-md p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Upload className="w-4 h-4" />
            وارد کردن محرک خارجی (ویدیو MP4/AVI/MOV یا مختصات CSV)
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <input
              type="text"
              placeholder="عنوان فارسی محرک"
              value={uploadMeta.title_fa}
              onChange={(e) => setUploadMeta({ ...uploadMeta, title_fa: e.target.value })}
              className="px-2.5 py-1.5 border border-slate-300 rounded"
            />
            <select
              value={uploadMeta.is_biological}
              onChange={(e) => setUploadMeta({ ...uploadMeta, is_biological: e.target.value as any })}
              className="px-2.5 py-1.5 border border-slate-300 rounded"
            >
              <option value="biological">انسان (بیولوژیک)</option>
              <option value="scrambled">درهم‌ریخته (کنترل)</option>
              <option value="non_bio_control">غیربیولوژیک (کنترل)</option>
            </select>
            <input
              type="text"
              placeholder="منبع / لایسنس علمی (مانند BioMotionLab / Lab)"
              value={uploadMeta.license_source}
              onChange={(e) => setUploadMeta({ ...uploadMeta, license_source: e.target.value })}
              className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            انتخاب و استخراج خودکار سینماتیک محرک
            <input
              type="file"
              accept=".mp4,.avi,.mov,.mkv,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
              }}
            />
          </label>
        </div>
      </div>

      {/* Library Table + Preview/Answers Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        <div className="lg:col-span-3 border border-slate-200 bg-white rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">فهرست محرک‌های ثبت‌شده ({stimuli.length})</span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs tabular-nums">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-right px-3 py-2">شناسه</th>
                  <th className="text-right px-3 py-2">نوع / حرکت</th>
                  <th className="text-right px-3 py-2">بسامد / سرعت</th>
                  <th className="text-right px-3 py-2">جهت</th>
                  <th className="text-right px-3 py-2">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stimuli.map((st) => (
                  <tr
                    key={st.stimulus_id}
                    onClick={() => void loadDetail(st.stimulus_id)}
                    className={`cursor-pointer hover:bg-slate-50 ${
                      selected?.stimulus_id === st.stimulus_id ? 'bg-blue-50/70' : ''
                    }`}
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900" dir="ltr">
                      {st.stimulus_id}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {st.is_biological === 'biological'
                        ? st.activity === 'running'
                          ? 'انسان (دویدن)'
                          : 'انسان (راه رفتن)'
                        : st.is_biological === 'scrambled'
                          ? 'کنترل درهم‌ریخته'
                          : 'کنترل غیربیولوژیک'}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600" dir="ltr">
                      {st.gait_freq_hz.toFixed(2)} Hz ({st.speed_category})
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {st.direction_screen === 'right' ? 'راست' : st.direction_screen === 'left' ? 'چپ' : 'نامنطبق'}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          st.validation_status === 'validated'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {st.validation_status === 'validated' ? 'معتبر آزمایش' : st.validation_status === 'pilot_only' ? 'تمرینی/پایلوت' : 'پیش‌نویس'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {selected && (
            <>
              <PointLightPlayer
                frames={selectedFrames}
                fps={selected.fps || 30}
                title={`پیش‌نمایش پژوهشگر: ${selected.stimulus_id}`}
              />
              <div className="border border-slate-200 bg-white rounded-md p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">پاسخ‌های صحیح مرجع (مخفی از شرکت‌کننده)</span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleTogglePilotOrStatus(selected, {
                        is_pilot_tested: !selected.is_pilot_tested,
                      })
                    }
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                      selected.is_pilot_tested
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {selected.is_pilot_tested ? 'پایلوت تاییدشده' : 'علامت‌گذاری پایلوت'}
                  </button>
                </div>

                {selected.correct_answers && (
                  <div className="space-y-1.5">
                    {['q1', 'q2', 'q3', 'q4', 'q5'].map((qid) => {
                      const ans = selected.correct_answers?.[qid];
                      return (
                        <div key={qid} className="flex justify-between items-center border-b border-slate-100 pb-1">
                          <span className="font-mono font-semibold text-slate-700" dir="ltr">
                            {qid.toUpperCase()}
                          </span>
                          <span className="font-medium text-slate-900">
                            {ans?.is_applicable ? ans.correct_value : 'غیرقابل اعمال (not_applicable)'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-1 text-[11px] text-slate-500">
                  مشخصات CV: {selected.n_frames} فریم · {selected.fps} FPS · {selected.n_points} نقطه · سرعت میانگین{' '}
                  <span className="font-mono" dir="ltr">
                    {selected.mean_speed_px_s.toFixed(1)} px/s
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
