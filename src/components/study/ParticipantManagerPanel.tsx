import React, { useEffect, useState } from 'react';
import { Lock, PlayCircle, ShieldCheck, UserPlus } from 'lucide-react';
import { apiStudyAction } from '../../utils/apiClient';
import { checkParticipantEligibility, computeCohortProgressPct } from '../../utils/studyRules';
import type { ActorRole, RecruitmentProgress, StudyParticipant } from '../../types';

interface Props {
  actorRole: ActorRole;
  onStartExperimentForParticipant: (participantId: string) => void;
}

export function ParticipantManagerPanel({ actorRole, onStartExperimentForParticipant }: Props) {
  const [participants, setParticipants] = useState<StudyParticipant[]>([]);
  const [recruitment, setRecruitment] = useState<RecruitmentProgress | null>(null);
  const [includeSynthetic, setIncludeSynthetic] = useState(true);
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
    try {
      const res = await apiStudyAction<{ participants: StudyParticipant[]; recruitment: RecruitmentProgress }>(
        'participants_list',
        { include_synthetic: includeSynthetic },
        actorRole
      );
      setParticipants(res.participants || []);
      setRecruitment(res.recruitment || null);
    } catch (e: any) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorRole, includeSynthetic]);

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

  const pct = recruitment ? computeCohortProgressPct(recruitment) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">۱۱. مدیریت شرکت‌کنندگان، رضایت اخلاقی و پیشرفت حجم نمونه</h1>
        <p className="text-xs text-slate-500 mt-1">
          ثبت کاملاً ناشناس آزمودنی‌ها (HC در برابر PDD)، کنترل الزامی رضایت‌نامه اخلاقی و جداسازی فیزیکی شناسه‌های محدود.
        </p>
      </div>

      {err && <div className="border border-rose-300 bg-rose-50 text-rose-900 px-4 py-2.5 rounded text-xs">{err}</div>}
      {msg && <div className="border border-emerald-300 bg-emerald-50 text-emerald-900 px-4 py-2.5 rounded text-xs">{msg}</div>}

      {/* Cohort Target Progress */}
      {recruitment && pct && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 tabular-nums">
          <div className="border border-slate-200 bg-white rounded-md p-4 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-teal-900">گروه کنترل سالم (HC)</span>
              <span className="font-mono" dir="ltr">
                {recruitment.enrolled_hc} / {recruitment.target_hc}
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded overflow-hidden">
              <div className="h-full bg-teal-700" style={{ width: `${pct.hcPct}%` }} />
            </div>
            <p className="text-[11px] text-slate-500">پیشرفت هدف فعلی: {pct.hcPct}% (فقط آزمودنی‌های واقعی)</p>
          </div>

          <div className="border border-slate-200 bg-white rounded-md p-4 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-amber-900">گروه بیماران PDD</span>
              <span className="font-mono" dir="ltr">
                {recruitment.enrolled_pdd} / {recruitment.target_pdd}
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded overflow-hidden">
              <div className="h-full bg-amber-600" style={{ width: `${pct.pddPct}%` }} />
            </div>
            <p className="text-[11px] text-slate-500">پیشرفت هدف فعلی: {pct.pddPct}% (فقط بیماران واقعی)</p>
          </div>

          <div className="border border-slate-200 bg-white rounded-md p-4 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-slate-900">کل حجم نمونه مطالعه</span>
              <span className="font-mono" dir="ltr">
                {recruitment.enrolled_total} / {recruitment.target_total}
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded overflow-hidden">
              <div className="h-full bg-blue-700" style={{ width: `${pct.totalPct}%` }} />
            </div>
            <p className="text-[11px] text-slate-500">
              تعداد رکوردهای تست نرم‌افزاری (TEST/SYNTHETIC) مجزا: {recruitment.synthetic_test_count}
            </p>
          </div>
        </div>
      )}

      {/* Registration Form */}
      <form onSubmit={handleRegister} className="border border-slate-200 bg-white rounded-md p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <UserPlus className="w-4 h-4" />
          ثبت شرکت‌کننده جدید (ناشناس)
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 mb-1">گروه بالینی</label>
            <select
              value={form.group_type}
              onChange={(e) => setForm({ ...form, group_type: e.target.value as 'HC' | 'PDD' })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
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
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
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
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">جنسیت / تحصیلات</label>
            <div className="flex gap-1.5">
              <select
                value={form.sex}
                onChange={(e) => setForm({ ...form, sex: e.target.value })}
                className="w-1/2 px-2 py-1.5 border border-slate-300 rounded"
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
                className="w-1/2 px-2 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-600 mb-1">آزمون شناختی و نمره</label>
            <div className="flex gap-1.5">
              <select
                value={form.cognitive_test_name}
                onChange={(e) => setForm({ ...form, cognitive_test_name: e.target.value })}
                className="w-1/2 px-2 py-1.5 border border-slate-300 rounded"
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
                className="w-1/2 px-2 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">مرحله بالینی (H&amp;Y / UPDRS)</label>
            <input
              type="text"
              placeholder="مثال: H&Y Stage 3"
              value={form.disease_stage}
              onChange={(e) => setForm({ ...form, disease_stage: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">وضعیت دارو</label>
            <select
              value={form.medication_state}
              onChange={(e) => setForm({ ...form, medication_state: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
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
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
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
              className="accent-blue-700"
            />
            رضایت آگاهانه کتبی اخذ و تایید شده است
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.clinical_diagnosis_confirmed}
              onChange={(e) => setForm({ ...form, clinical_diagnosis_confirmed: e.target.checked })}
              className="accent-blue-700"
            />
            تشخیص بالینی تاییدشده
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.legal_rep_consent}
              onChange={(e) => setForm({ ...form, legal_rep_consent: e.target.checked })}
              className="accent-blue-700"
            />
            رضایت نماینده قانونی (برای PDD)
          </label>
          <label className="inline-flex items-center gap-2 font-semibold text-amber-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_synthetic_test}
              onChange={(e) => setForm({ ...form, is_synthetic_test: e.target.checked })}
              className="accent-amber-600"
            />
            رکورد تست نرم‌افزاری (TEST/SYNTHETIC — هرگز در آمار واقعی شمرده نمی‌شود)
          </label>
        </div>

        {actorRole === 'principal_investigator' && (
          <div className="border border-slate-200 bg-slate-50 rounded p-3 space-y-2 text-xs">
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
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
              />
              <input
                type="text"
                placeholder="برچسب مرجع داخلی مجاز"
                value={form.restricted_label}
                onChange={(e) => setForm({ ...form, restricted_label: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800"
        >
          ثبت شرکت‌کننده ناشناس
        </button>
      </form>

      {/* Directory */}
      <div className="border border-slate-200 bg-white rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900">فهرست شرکت‌کنندگان ({participants.length})</span>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSynthetic}
              onChange={(e) => setIncludeSynthetic(e.target.checked)}
              className="accent-blue-700"
            />
            نمایش رکوردهای TEST/SYNTHETIC
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs tabular-nums">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="text-right px-3 py-2">شناسه</th>
                <th className="text-right px-3 py-2">گروه</th>
                <th className="text-right px-3 py-2">سن / شناختی</th>
                <th className="text-right px-3 py-2">رضایت / اخلاق</th>
                <th className="text-right px-3 py-2">نشست‌ها</th>
                <th className="text-right px-3 py-2">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {participants.map((p) => {
                const elig = checkParticipantEligibility(p);
                return (
                  <tr key={p.participant_id}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900" dir="ltr">
                      {p.participant_id}
                      {p.is_synthetic_test && (
                        <span className="mr-2 px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-900 font-sans">
                          TEST/SYNTHETIC
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          p.group_type === 'HC' ? 'bg-teal-50 text-teal-800' : 'bg-amber-50 text-amber-900'
                        }`}
                      >
                        {p.group_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {p.age ? `${p.age} سال` : '—'} ·{' '}
                      {p.cognitive_score !== null ? `${p.cognitive_test_name}=${p.cognitive_score}` : 'ثبت‌نشده'}
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleConsent(p)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                          elig.eligible
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-rose-300 bg-rose-50 text-rose-800'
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
                      <button
                        type="button"
                        disabled={!elig.eligible}
                        onClick={() => onStartExperimentForParticipant(p.participant_id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        اجرای آزمایش
                      </button>
                    </td>
                  </tr>
                );
              })}
              {participants.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    هنوز شرکت‌کننده‌ای ثبت نشده است.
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
