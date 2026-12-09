import React, { useEffect, useState } from 'react';
import { Bot, Lock, PlayCircle, RefreshCw, ShieldCheck, Sliders, Sparkles, UserPlus } from 'lucide-react';
import { apiStudyAction } from '../../utils/apiClient';
import { checkParticipantEligibility, computeCohortProgressPct } from '../../utils/studyRules';
import type { ActorRole, PageId, RecruitmentProgress, StudyParticipant, StudySettings } from '../../types';

interface Props {
  actorRole: ActorRole;
  onStartExperimentForParticipant: (participantId: string) => void;
  onNavigate?: (page: PageId) => void;
}

const COHORT_PRESETS = [
  { labelFa: '۵ سالم / ۲۵ بیمار', hc: 5, pdd: 25 },
  { labelFa: '۱۰ سالم / ۲۰ بیمار', hc: 10, pdd: 20 },
  { labelFa: '۱۵ سالم / ۱۵ بیمار', hc: 15, pdd: 15 },
  { labelFa: '۲۰ سالم / ۳۰ بیمار', hc: 20, pdd: 30 },
];

export function ParticipantManagerPanel({ actorRole, onStartExperimentForParticipant, onNavigate }: Props) {
  const [participants, setParticipants] = useState<StudyParticipant[]>([]);
  const [recruitment, setRecruitment] = useState<RecruitmentProgress | null>(null);
  const [settings, setSettings] = useState<StudySettings | null>(null);
  const [includeSynthetic, setIncludeSynthetic] = useState(true);
  const [autoRunning, setAutoRunning] = useState(false);
  const [savingTargets, setSavingTargets] = useState(false);
  const [loadingList, setLoadingList] = useState(true);

  const [targetHcInput, setTargetHcInput] = useState<number>(5);
  const [targetPddInput, setTargetPddInput] = useState<number>(25);
  const [autoPddCount, setAutoPddCount] = useState<number>(25);
  const [autoHcCount, setAutoHcCount] = useState<number>(5);
  const [autoSeed, setAutoSeed] = useState<number>(42);
  const [syncTargetsOnGen, setSyncTargetsOnGen] = useState<boolean>(true);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    participant_id: '',
    group_type: 'HC' as 'HC' | 'PDD',
    age: '',
    sex: 'مرد',
    education_years: '',
    handedness: 'راست‌دست',
    clinical_diagnosis_confirmed: false,
    cognitive_test_name: 'MoCA',
    cognitive_score: '',
    disease_stage: '',
    medication_state: 'NA',
    consent_confirmed: true,
    consent_version: 'v1.0',
    legal_rep_consent: false,
    ethics_approval_status: 'approved' as 'approved' | 'pending' | 'exempt',
    is_synthetic_test: false,
    notes: '',
    hospital_record_code: '',
    restricted_label: '',
  });

  async function refresh() {
    setErr(null);
    setLoadingList(true);
    try {
      const [pRes, sRes] = await Promise.all([
        apiStudyAction<{ participants: StudyParticipant[]; recruitment: RecruitmentProgress }>(
          'participants_list',
          { include_synthetic: includeSynthetic },
          actorRole
        ),
        apiStudyAction<{ settings: StudySettings }>('settings_get', {}, actorRole).catch(() => null),
      ]);
      setParticipants(pRes.participants || []);
      setRecruitment(pRes.recruitment || null);
      if (pRes.recruitment) {
        setTargetHcInput(pRes.recruitment.target_hc);
        setTargetPddInput(pRes.recruitment.target_pdd);
      }
      if (sRes?.settings) {
        setSettings(sRes.settings);
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorRole, includeSynthetic]);

  async function handleSaveCustomTargets() {
    if (!settings) return;
    setSavingTargets(true);
    setErr(null);
    setMsg(null);
    try {
      const safeHc = Math.max(0, Math.round(targetHcInput));
      const safePdd = Math.max(0, Math.round(targetPddInput));
      if (safeHc + safePdd < 1) {
        throw new Error('مجموع حجم نمونه هدف باید حداقل ۱ نفر باشد.');
      }
      const res = await apiStudyAction<{ settings: StudySettings }>(
        'settings_update',
        { ...settings, target_hc: safeHc, target_pdd: safePdd } as any,
        actorRole
      );
      setSettings(res.settings);
      setAutoHcCount(safeHc);
      setAutoPddCount(safePdd);
      setMsg(`اهداف حجم نمونه پژوهش با موفقیت تغییر کرد: ${safeHc} سالم (HC) و ${safePdd} بیمار (PDD).`);
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSavingTargets(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const payload: Record<string, unknown> = {
        ...form,
        restricted_pii:
          actorRole === 'principal_investigator' && (form.hospital_record_code || form.restricted_label)
            ? {
                hospital_record_code: form.hospital_record_code,
                restricted_label: form.restricted_label,
              }
            : undefined,
      };
      const res = await apiStudyAction<{ participant: StudyParticipant; recruitment: RecruitmentProgress }>(
        'participant_register',
        payload,
        actorRole
      );
      setMsg(`شرکت‌کننده ناشناس ${res.participant.participant_id} ثبت شد.`);
      setRecruitment(res.recruitment);
      setForm({
        ...form,
        participant_id: '',
        age: '',
        cognitive_score: '',
        disease_stage: '',
        notes: '',
        hospital_record_code: '',
        restricted_label: '',
      });
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function handleToggleConsent(p: StudyParticipant) {
    try {
      await apiStudyAction(
        'participant_update',
        { participant_id: p.participant_id, consent_confirmed: !p.consent_confirmed },
        actorRole
      );
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function handleGenerateVirtualCohort() {
    if (autoPddCount + autoHcCount < 1) {
      setErr('حداقل ۱ شرکت‌کننده (سالم یا PDD) باید انتخاب شود.');
      return;
    }
    setAutoRunning(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction<any>(
        'virtual_cohort_generate',
        {
          n_pdd: autoPddCount,
          n_hc: autoHcCount,
          seed: autoSeed,
          overwrite: true,
          include_practice: true,
          sync_targets: syncTargetsOnGen,
        },
        actorRole
      );
      setIncludeSynthetic(true);
      await refresh();
      setMsg(
        `کوهورت آزمایشی سفارشی با موفقیت تولید و آزمون شد (کاملاً آفلاین): ${res.created_pdd} بیمار PDD و ${res.created_hc} سالمند سالم (${res.total_virtual_responses} پاسخ ثبت‌شده در دیتابیس).`
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setAutoRunning(false);
    }
  }

  async function handleAutoCompleteSingle(participantId: string) {
    setAutoRunning(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiStudyAction<any>(
        'participant_auto_complete',
        { participant_id: participantId, include_practice: true },
        actorRole
      );
      setMsg(
        `آزمون شرکت‌کننده ${participantId} به‌صورت آفلاین و بر پایه مدل محاسباتی تکمیل و ذخیره شد (${res.auto_completion?.status || 'completed'}).`
      );
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setAutoRunning(false);
    }
  }

  const pct = recruitment ? computeCohortProgressPct(recruitment) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            مدیریت شرکت‌کنندگان، حجم نمونه سفارشی و کوهورت خودکار
          </h1>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            تنظیم دلخواه تعداد گروه کنترل سالم (<bdi dir="ltr">HC</bdi>) و بیماران (<bdi dir="ltr">PDD</bdi>) متناسب با طرح پژوهش شما — کاملاً آفلاین و بدون نیاز به <bdi dir="ltr">VPN</bdi>.
          </p>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('study_ai_q1')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold glass-tint-amber text-amber-950 rounded-xl hover:brightness-[0.98] transition-all whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-700" />
            <span>
              بخش مجزای سوال اول (<bdi dir="ltr">AI</bdi> نیازمند <bdi dir="ltr">VPN</bdi> / آفلاین)
            </span>
          </button>
        )}
      </div>

      {err && (
        <div className="glass-card border-rose-300/80 bg-rose-50/75 text-rose-900 px-4 py-2.5 rounded-xl text-xs">
          {err}
        </div>
      )}
      {msg && (
        <div className="glass-card border-emerald-300/80 bg-emerald-50/75 text-emerald-900 px-4 py-2.5 rounded-xl text-xs">
          {msg}
        </div>
      )}

      {/* Cohort Target Progress + Customizable Goal Editor */}
      {recruitment && pct && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 tabular-nums">
            <div className="glass-card rounded-2xl p-4 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-teal-950">
                  گروه کنترل سالم (<bdi dir="ltr">HC</bdi>)
                </span>
                <span className="font-mono font-semibold text-teal-800" dir="ltr">
                  {recruitment.enrolled_hc} / {recruitment.target_hc}
                </span>
              </div>
              <div className="h-2 bg-slate-200/70 rounded-md overflow-hidden">
                <div className="h-full bg-teal-700 transition-all duration-300" style={{ width: `${pct.hcPct}%` }} />
              </div>
              <p className="text-[11px] text-slate-600">
                پیشرفت هدف فعلی: {pct.hcPct}% (فقط آزمودنی‌های واقعی)
              </p>
            </div>

            <div className="glass-card rounded-2xl p-4 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-amber-950">
                  گروه بیماران <bdi dir="ltr">PDD</bdi>
                </span>
                <span className="font-mono font-semibold text-amber-800" dir="ltr">
                  {recruitment.enrolled_pdd} / {recruitment.target_pdd}
                </span>
              </div>
              <div className="h-2 bg-slate-200/70 rounded-md overflow-hidden">
                <div className="h-full bg-amber-600 transition-all duration-300" style={{ width: `${pct.pddPct}%` }} />
              </div>
              <p className="text-[11px] text-slate-600">
                پیشرفت هدف فعلی: {pct.pddPct}% (فقط بیماران واقعی)
              </p>
            </div>

            <div className="glass-card rounded-2xl p-4 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-slate-900">کل حجم نمونه هدف پژوهش</span>
                <span className="font-mono font-semibold text-sky-900" dir="ltr">
                  {recruitment.enrolled_total} / {recruitment.target_total}
                </span>
              </div>
              <div className="h-2 bg-slate-200/70 rounded-md overflow-hidden">
                <div className="h-full bg-sky-700 transition-all duration-300" style={{ width: `${pct.totalPct}%` }} />
              </div>
              <p className="text-[11px] text-slate-600">
                رکوردهای مجازی و تست (<bdi dir="ltr">TEST/SYNTHETIC</bdi>): {recruitment.synthetic_test_count} نفر
              </p>
            </div>
          </div>

          <div className="glass-card rounded-2xl p-4 flex flex-wrap items-end justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Sliders className="w-3.5 h-3.5 text-teal-700" />
                <span>تعیین حجم نمونه هدف پژوهش:</span>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-slate-600">
                  هدف <bdi dir="ltr">HC</bdi>:
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  dir="ltr"
                  value={targetHcInput}
                  onChange={(e) => setTargetHcInput(Math.max(0, Number(e.target.value)))}
                  className="w-20 px-2.5 py-1.5 rounded-lg glass-subtle font-mono text-slate-900"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-slate-600">
                  هدف <bdi dir="ltr">PDD</bdi>:
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  dir="ltr"
                  value={targetPddInput}
                  onChange={(e) => setTargetPddInput(Math.max(0, Number(e.target.value)))}
                  className="w-20 px-2.5 py-1.5 rounded-lg glass-subtle font-mono text-slate-900"
                />
              </div>
              <button
                type="button"
                disabled={savingTargets || !settings}
                onClick={() => void handleSaveCustomTargets()}
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                {savingTargets ? 'در حال ذخیره...' : 'ذخیره هدف پژوهش'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 ml-1">الگوهای آماده:</span>
              {COHORT_PRESETS.map((pr) => (
                <button
                  key={pr.labelFa}
                  type="button"
                  onClick={() => {
                    setAutoHcCount(pr.hc);
                    setAutoPddCount(pr.pdd);
                    setTargetHcInput(pr.hc);
                    setTargetPddInput(pr.pdd);
                  }}
                  className="px-2.5 py-1 rounded-md glass-subtle text-[11px] font-medium text-slate-800 hover:bg-white/90 transition-colors"
                >
                  {pr.labelFa}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Automated Virtual Cohort Generator (Customizable Offline Cohort) */}
      <div className="glass-tint-teal rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-teal-950 flex items-center gap-2">
              <Bot className="w-4 h-4 text-teal-700" />
              تولید رندوم و اجرای خودکار کوهورت دلخواه (آفلاین)
            </h2>
            <p className="text-xs text-teal-900/90 mt-1 leading-relaxed">
              تعداد دلخواه <bdi dir="ltr">PDD</bdi> و <bdi dir="ltr">HC</bdi> را وارد کنید تا نرم‌افزار آزمودنی‌های مجازی با سن، نمره شناختی (<bdi dir="ltr">MoCA/MMSE</bdi>)، مرحله بیماری و وضعیت داروی متنوع بسازد و تمام پاسخ‌های <bdi dir="ltr">Q1–Q5</bdi> را بدون حذف بیماران واقعی ثبت کند.
            </p>
          </div>
          <button
            type="button"
            disabled={autoRunning}
            onClick={() => void handleGenerateVirtualCohort()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-60 shadow-sm whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${autoRunning ? 'animate-spin' : ''}`} />
            {autoRunning ? (
              'در حال ساخت کوهورت و ثبت آزمون‌ها...'
            ) : (
              <span>
                ساخت کوهورت سفارشی ({autoPddCount} بیمار <bdi dir="ltr">PDD</bdi> + {autoHcCount} سالمند <bdi dir="ltr">HC</bdi>)
              </span>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1 items-end">
          <div>
            <label className="block text-teal-950 font-medium mb-1">
              تعداد بیمار <bdi dir="ltr">PDD</bdi>
            </label>
            <input
              type="number"
              min={0}
              max={200}
              dir="ltr"
              value={autoPddCount}
              onChange={(e) => setAutoPddCount(Math.max(0, Number(e.target.value)))}
              className="w-full px-3 py-1.5 rounded-lg bg-white/85 border border-teal-200 font-mono text-slate-900"
            />
          </div>
          <div>
            <label className="block text-teal-950 font-medium mb-1">
              تعداد سالمند سالم (<bdi dir="ltr">HC</bdi>)
            </label>
            <input
              type="number"
              min={0}
              max={200}
              dir="ltr"
              value={autoHcCount}
              onChange={(e) => setAutoHcCount(Math.max(0, Number(e.target.value)))}
              className="w-full px-3 py-1.5 rounded-lg bg-white/85 border border-teal-200 font-mono text-slate-900"
            />
          </div>
          <div>
            <label className="block text-teal-950 font-medium mb-1">
              بذر تصادفی (<bdi dir="ltr">Seed</bdi>)
            </label>
            <input
              type="number"
              dir="ltr"
              value={autoSeed}
              onChange={(e) => setAutoSeed(Number(e.target.value))}
              className="w-full px-3 py-1.5 rounded-lg bg-white/85 border border-teal-200 font-mono text-slate-900"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-teal-950 cursor-pointer pb-2">
            <input
              type="checkbox"
              checked={syncTargetsOnGen}
              onChange={(e) => setSyncTargetsOnGen(e.target.checked)}
              className="accent-teal-700"
            />
            همگام‌سازی هدف مطالعه با این تعداد
          </label>
        </div>
      </div>

      {/* Registration Form (Manual Real / Custom Participant) */}
      <form onSubmit={handleRegister} className="glass-card rounded-2xl p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-teal-700" />
          افزودن بیمار یا سالمند به‌صورت دستی (ناشناس)
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 mb-1">گروه بالینی</label>
            <select
              value={form.group_type}
              onChange={(e) => setForm({ ...form, group_type: e.target.value as 'HC' | 'PDD' })}
              className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
            >
              <option value="HC">گروه سالم (HC)</option>
              <option value="PDD">دمانس پارکینسون (PDD)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">شناسه ناشناس (خالی = خودکار)</label>
            <input
              type="text"
              dir="ltr"
              placeholder={form.group_type === 'HC' ? 'HC-001' : 'PDD-001'}
              value={form.participant_id}
              onChange={(e) => setForm({ ...form, participant_id: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">سن (سال)</label>
            <input
              type="number"
              min={18}
              max={110}
              dir="ltr"
              value={form.age}
              onChange={(e) => setForm({ ...form, age: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">جنسیت / تحصیلات</label>
            <div className="flex gap-1.5">
              <select
                value={form.sex}
                onChange={(e) => setForm({ ...form, sex: e.target.value })}
                className="w-1/2 px-2 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
              >
                <option value="مرد">مرد</option>
                <option value="زن">زن</option>
                <option value="سایر">سایر</option>
              </select>
              <input
                type="number"
                placeholder="تحصیل"
                dir="ltr"
                value={form.education_years}
                onChange={(e) => setForm({ ...form, education_years: e.target.value })}
                className="w-1/2 px-2 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-600 mb-1">آزمون شناختی و نمره</label>
            <div className="flex gap-1.5">
              <select
                value={form.cognitive_test_name}
                onChange={(e) => setForm({ ...form, cognitive_test_name: e.target.value })}
                className="w-1/2 px-2 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
              >
                <option value="MoCA">MoCA</option>
                <option value="MMSE">MMSE</option>
                <option value="none">ثبت‌نشده</option>
              </select>
              <input
                type="number"
                step="0.5"
                min={0}
                max={30}
                dir="ltr"
                placeholder="0-30"
                value={form.cognitive_score}
                onChange={(e) => setForm({ ...form, cognitive_score: e.target.value })}
                className="w-1/2 px-2 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">
              مرحله بالینی (<bdi dir="ltr">H&amp;Y / UPDRS</bdi>)
            </label>
            <input
              type="text"
              placeholder="مثال: H&Y Stage 3"
              value={form.disease_stage}
              onChange={(e) => setForm({ ...form, disease_stage: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">وضعیت دارو</label>
            <select
              value={form.medication_state}
              onChange={(e) => setForm({ ...form, medication_state: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
            >
              <option value="NA">غیرقابل اعمال (NA)</option>
              <option value="ON">ON دوپامینرژیک</option>
              <option value="OFF">OFF</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">وضعیت تایید اخلاقی</label>
            <select
              value={form.ethics_approval_status}
              onChange={(e) => setForm({ ...form, ethics_approval_status: e.target.value as any })}
              className="w-full px-2.5 py-1.5 border border-slate-300/80 bg-white/80 rounded-lg"
            >
              <option value="approved">دارای کد اخلاق تاییدشده</option>
              <option value="pending">در انتظار تایید</option>
              <option value="exempt">پایلوت داخلی</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-5 text-xs pt-1">
          <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.consent_confirmed}
              onChange={(e) => setForm({ ...form, consent_confirmed: e.target.checked })}
              className="accent-teal-700"
            />
            رضایت آگاهانه کتبی اخذ و تایید شده است
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.clinical_diagnosis_confirmed}
              onChange={(e) => setForm({ ...form, clinical_diagnosis_confirmed: e.target.checked })}
              className="accent-teal-700"
            />
            تشخیص بالینی تاییدشده
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.legal_rep_consent}
              onChange={(e) => setForm({ ...form, legal_rep_consent: e.target.checked })}
              className="accent-teal-700"
            />
            رضایت نماینده قانونی (برای <bdi dir="ltr">PDD</bdi>)
          </label>
          <label className="inline-flex items-center gap-2 font-semibold text-amber-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_synthetic_test}
              onChange={(e) => setForm({ ...form, is_synthetic_test: e.target.checked })}
              className="accent-amber-600"
            />
            رکورد تست نرم‌افزاری (<bdi dir="ltr">TEST/SYNTHETIC</bdi>)
          </label>
        </div>

        {actorRole === 'principal_investigator' && (
          <div className="glass-subtle rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Lock className="w-3.5 h-3.5" />
              بخش مرجع محدود (فقط قابل رویت برای مجری طرح · جدا شده از تمام خروجی‌های آماری)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="کد پرونده بیمارستانی (در خروجی قرار نمی‌گیرد)"
                value={form.hospital_record_code}
                onChange={(e) => setForm({ ...form, hospital_record_code: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300/80 rounded-lg bg-white/85"
              />
              <input
                type="text"
                placeholder="برچسب مرجع داخلی مجاز"
                value={form.restricted_label}
                onChange={(e) => setForm({ ...form, restricted_label: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300/80 rounded-lg bg-white/85"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800"
        >
          ثبت شرکت‌کننده ناشناس
        </button>
      </form>

      {/* Directory */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900">
            فهرست شرکت‌کنندگان ({loadingList && participants.length === 0 ? 'در حال بارگذاری...' : participants.length})
          </span>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSynthetic}
              onChange={(e) => setIncludeSynthetic(e.target.checked)}
              className="accent-teal-700"
            />
            نمایش رکوردهای <bdi dir="ltr">TEST/SYNTHETIC</bdi>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs tabular-nums">
            <thead className="bg-slate-100/70 border-b border-slate-200/70">
              <tr>
                <th className="text-right px-3 py-2">شناسه</th>
                <th className="text-right px-3 py-2">گروه</th>
                <th className="text-right px-3 py-2">سن / شناختی</th>
                <th className="text-right px-3 py-2">رضایت / اخلاق</th>
                <th className="text-right px-3 py-2">نشست‌ها</th>
                <th className="text-right px-3 py-2">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/50">
              {participants.map((p) => {
                const elig = checkParticipantEligibility(p);
                return (
                  <tr key={p.participant_id} className="hover:bg-white/40 transition-colors">
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900" dir="ltr">
                      {p.participant_id}
                      {p.is_synthetic_test && (
                        <span className="mr-2 px-1.5 py-0.5 text-[10px] rounded-md bg-amber-100/90 text-amber-900 font-sans">
                          SYNTHETIC
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold font-mono ${
                          p.group_type === 'HC' ? 'bg-teal-100/80 text-teal-900' : 'bg-amber-100/80 text-amber-900'
                        }`}
                        dir="ltr"
                      >
                        {p.group_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      <div>
                        {p.age ? `${p.age} سال` : '—'} · {p.sex || '—'} · تحصیل {p.education_years ?? '—'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        <bdi dir="ltr">
                          {p.cognitive_score !== null ? `${p.cognitive_test_name}=${p.cognitive_score}` : 'ثبت‌نشده'}
                        </bdi>
                        {p.disease_stage ? (
                          <>
                            {' · '}
                            <bdi dir="ltr">{p.disease_stage}</bdi>
                          </>
                        ) : null}
                        {p.medication_state && p.medication_state !== 'NA' ? (
                          <>
                            {' · '}
                            <bdi dir="ltr">{p.medication_state}</bdi>
                          </>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleConsent(p)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
                          elig.eligible
                            ? 'border-emerald-300 bg-emerald-50/80 text-emerald-800'
                            : 'border-rose-300 bg-rose-50/80 text-rose-800'
                        }`}
                        title={elig.reasonFa || 'تاییدشده'}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {elig.eligible ? 'مجاز به آزمون' : 'فاقد شرط رضایت'}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-slate-600 font-mono" dir="ltr">
                      {p.sessions.length
                        ? `${p.sessions.length} (${p.sessions[0].status} ${p.sessions[0].current_trial_index}/${p.sessions[0].n_stimuli})`
                        : '0'}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={!elig.eligible}
                          onClick={() => onStartExperimentForParticipant(p.participant_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-40 whitespace-nowrap"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          اجرای آزمایش
                        </button>
                        <button
                          type="button"
                          disabled={!elig.eligible || autoRunning}
                          onClick={() => void handleAutoCompleteSingle(p.participant_id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300/80 bg-white/80 text-slate-800 hover:bg-white disabled:opacity-40 whitespace-nowrap"
                          title="پاسخ‌دهی خودکار آفلاین با مدل محاسباتی"
                        >
                          <Bot className="w-3 h-3" />
                          پاسخ خودکار آفلاین
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {participants.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    {loadingList ? 'در حال دریافت فهرست شرکت‌کنندگان از پایگاه داده...' : 'هنوز شرکت‌کننده‌ای ثبت نشده است.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
