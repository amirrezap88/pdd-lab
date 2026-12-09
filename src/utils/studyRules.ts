import type { RecruitmentProgress, StudyParticipant } from '../types';

export function checkParticipantEligibility(p: Pick<StudyParticipant, 'group_type' | 'consent_confirmed' | 'legal_rep_consent' | 'clinical_diagnosis_confirmed'>): {
  eligible: boolean;
  reasonFa: string | null;
} {
  if (!p.consent_confirmed) {
    return {
      eligible: false,
      reasonFa: 'رضایت آگاهانه کتبی هنوز برای این شرکت‌کننده تایید نشده است.',
    };
  }
  if (p.group_type === 'PDD' && !p.legal_rep_consent && !p.clinical_diagnosis_confirmed) {
    return {
      eligible: false,
      reasonFa: 'برای گروه PDD تایید تشخیص بالینی یا رضایت نماینده قانونی الزامی است.',
    };
  }
  return { eligible: true, reasonFa: null };
}

export function computeReactionTimeMs(questionShownMs: number, submittedMs: number): number | null {
  if (!Number.isFinite(questionShownMs) || !Number.isFinite(submittedMs)) return null;
  if (questionShownMs <= 0 || submittedMs < questionShownMs) return null;
  return Math.round((submittedMs - questionShownMs) * 100) / 100;
}

export function computeCohortProgressPct(progress: RecruitmentProgress): {
  hcPct: number;
  pddPct: number;
  totalPct: number;
} {
  const hcPct = Math.min(100, Math.round((progress.enrolled_hc / Math.max(1, progress.target_hc)) * 100));
  const pddPct = Math.min(100, Math.round((progress.enrolled_pdd / Math.max(1, progress.target_pdd)) * 100));
  const totalPct = Math.min(100, Math.round((progress.enrolled_total / Math.max(1, progress.target_total)) * 100));
  return { hcPct, pddPct, totalPct };
}

export function formatMsAsSeconds(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  return `${(ms / 1000).toFixed(2)}s`;
}

export function resolveInitialSyntheticScope(
  recruitment: Pick<RecruitmentProgress, 'enrolled_total' | 'synthetic_test_count'> | null | undefined
): boolean {
  if (!recruitment) return false;
  return recruitment.enrolled_total === 0 && recruitment.synthetic_test_count > 0;
}
