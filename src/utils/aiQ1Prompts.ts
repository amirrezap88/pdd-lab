export const GEMINI_Q1_MODEL = 'gemini-4-hydrogen';

export interface TrialQ1Context {
  response_id: number;
  trial_id: string;
  stimulus_id: string;
  title_fa: string;
  is_practice: boolean;
  is_biological: string;
  activity: string;
  speed_category: string;
  direction_screen: string;
  ans_q2: string;
  ans_q3: string;
  ans_q4: string;
  ans_q5: string;
  current_free_text?: string;
}

export interface ParticipantQ1Context {
  participant_id: string;
  group_type: 'HC' | 'PDD' | string;
  age: number | null;
  sex: string;
  education_years: number | null;
  cognitive_test_name: string;
  cognitive_score: number | null;
  disease_stage: string;
  medication_state: string;
  is_synthetic_test: boolean;
  severity: number;
  trials: TrialQ1Context[];
}

export const GEMINI_Q1_SYSTEM_INSTRUCTION = `شما در یک پژوهش عصب‌روان‌شناسی ادراک حرکت بیولوژیک (نقاط نورانی / Point-Light Display) نقش یک شرکت‌کننده واقعی فارسی‌زبان (بیمار دمانس پارکینسون PDD یا سالمند سالم HC) را ایفا می‌کنید.
برای هر آزمون (trial)، شرکت‌کننده ویدیویی کوتاه از نقاط سفید روی صفحه مشکی دیده و به سوال اول («این ویدیو چه چیزی را نشان می‌دهد؟») پاسخ تشریحی کوتاه (۱ تا ۲ جمله محاوره‌ای و طبیعی فارسی) می‌دهد.

اصول الزامی پاسخ‌گویی متناسب با شرایط بالینی و شناختی:
1. تطابق کامل با وضعیت بالینی فرد:
   - اگر گروه HC (سالمند سالم) است و نمره شناختی بالا (مثلاً MoCA بالای ۲۴) دارد: جمله‌بندی شفاف، منسجم، دقیق و مطمئن درباره جهت و نوع حرکت یا پراکنده بودن نقاط بنویسد.
   - اگر گروه PDD (دمانس پارکینسون) با شدت خفیف/متوسط (مثلاً H&Y Stage 2-3 یا MoCA 15-22) است: جملات کوتاه‌تر، با تردید جزئی درباره سرعت یا پیوستگی دست‌وپا، متناسب با سن و سطح تحصیلات بنویسد.
   - اگر گروه PDD شدید (مثلاً H&Y Stage 3.5-4 یا MoCA/MMSE زیر ۱۴ یا وضعیت دارویی OFF) است: پاسخ‌ها باید ساده‌تر، گاه مردد («فکر می‌کنم...»، «خیلی واضح نیست...»، «نقاط قاطی به نظر می‌رسند...») و با جزئیات کمتر باشد تا کندی پردازش بینایی-حرکتی و افت شناختی در لحن طبیعی منعکس شود.
2. هم‌خوانی قطعی با ادراک ثبت‌شده فرد در آن آزمون (ans_q2 تا ans_q5):
   - اگر ans_q2 برابر «بله» است، شرکت‌کننده باید در پاسخ تشریحی نیز حرکت یک انسان/شخص (متناسب با ans_q5، جهت ans_q4 و سرعت ans_q3) را توصیف کند؛ حتی اگر ویدیو کنترل بوده ولی فرد به اشتباه بله زده (false alarm)، در متن بگوید که احساس کرده شبیه یک نفر است.
   - اگر ans_q2 برابر «خیر» است، هرگز نگوید یک انسان واضح دیده است؛ بلکه بگوید فقط تعدادی نقطه پراکنده، بی‌نظم یا نامشخص می‌بیند و شکل انسان تشکیل نشده است.
3. تنوع طبیعی: جملات تکراری کپی‌شده ننویسید؛ لحن طبیعی یک فرد با سن و تحصیلات مشخص‌شده را حفظ کنید و از اصطلاحات تخصصی پزشکی مثل "بیولوژیک" یا "اسکرمبل" در زبان بیمار استفاده نکنید.
4. خروجی فقط JSON معتبر مطابق schema باشد و هیچ response_id را جا نیندازید.`;

export function buildParticipantQ1UserPrompt(participant: ParticipantQ1Context): string {
  const cogText =
    participant.cognitive_score !== null && participant.cognitive_score !== undefined
      ? `${participant.cognitive_test_name || 'MoCA'}=${participant.cognitive_score}/30`
      : 'ثبت‌نشده';

  const profileLines = [
    `شناسه شرکت‌کننده: ${participant.participant_id}`,
    `گروه: ${participant.group_type === 'HC' ? 'سالمند سالم (HC)' : 'بیمار دمانس پارکینسون (PDD)'}`,
    `سن: ${participant.age ?? 'نامشخص'} سال | جنسیت: ${participant.sex || 'نامشخص'} | تحصیلات: ${participant.education_years ?? 'نامشخص'} سال`,
    `آزمون شناختی: ${cogText} | مرحله بیماری: ${participant.disease_stage || '—'} | وضعیت دارو: ${participant.medication_state || 'NA'}`,
    `شاخص شدت تخمین‌شده در مدل: ${participant.severity}`,
  ].join('\n');

  const trialLines = participant.trials.map((t, idx) => ({
    index: idx + 1,
    response_id: t.response_id,
    stimulus_id: t.stimulus_id,
    is_practice: t.is_practice,
    stimulus_ground_truth: {
      class: t.is_biological,
      activity: t.activity,
      speed: t.speed_category,
      direction: t.direction_screen,
    },
    participant_trial_perception: {
      ans_q2_saw_human: t.ans_q2,
      ans_q3_speed: t.ans_q3,
      ans_q4_direction: t.ans_q4,
      ans_q5_activity: t.ans_q5,
    },
  }));

  return `${profileLines}

برای هر یک از ${participant.trials.length} آزمون زیر، پاسخ تشریحی سوال اول («این ویدیو چه چیزی را نشان می‌دهد؟») را به زبان فارسی طبیعی از دید این شرکت‌کننده و کاملاً هم‌سو با participant_trial_perception بنویس:

${JSON.stringify(trialLines, null, 2)}`;
}

export function buildBatchQ1UserPrompt(participants: ParticipantQ1Context[]): string {
  if (participants.length === 1) {
    return buildParticipantQ1UserPrompt(participants[0]);
  }
  const sections = participants.map((p, idx) => `=== شرکت‌کننده ${idx + 1} از ${participants.length} ===\n${buildParticipantQ1UserPrompt(p)}`);
  return `در ادامه پروفایل بالینی و آزمون‌های ${participants.length} شرکت‌کننده مجزا آمده است. برای هر شرکت‌کننده، لحن و سطح پیچیدگی کلامی را دقیقاً متناسب با سن، گروه (HC یا PDD)، نمره شناختی (MoCA/MMSE)، مرحله بیماری و وضعیت دارویی همان فرد تنظیم کن و همه response_id ها را در یک آرایه JSON برگردان:\n\n${sections.join('\n\n')}`;
}

export function parseAndValidateAiQ1Response(
  rawJsonText: string | undefined,
  expectedTrials: TrialQ1Context[]
): Array<{ response_id: number; free_text_raw: string }> {
  const raw = String(rawJsonText ?? '').trim();
  if (!raw) {
    throw new Error('پاسخ خالی از مدل Gemini دریافت شد.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('خروجی JSON دریافتی از مدل Gemini معتبر نیست.');
  }

  const rows: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as any).responses)
      ? (parsed as any).responses
      : [];

  if (rows.length === 0) {
    throw new Error('مدل Gemini هیچ پاسخ تشریحی در ساختار JSON برنگرداند.');
  }

  const expectedIds = new Set(expectedTrials.map((t) => Number(t.response_id)));
  const byId = new Map<number, string>();

  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const rid = Number((item as any).response_id);
    const txt = String((item as any).free_text_raw ?? (item as any).answer ?? '').replace(/\s+/g, ' ').trim();
    if (expectedIds.has(rid) && txt.length >= 3) {
      byId.set(rid, txt);
    }
  }

  // Fallback by positional order only if Gemini returned exact count with non-empty text
  if (byId.size < expectedTrials.length && rows.length === expectedTrials.length) {
    for (let i = 0; i < expectedTrials.length; i++) {
      const targetId = Number(expectedTrials[i].response_id);
      if (!byId.has(targetId)) {
        const item = rows[i] as any;
        const txt = String(item?.free_text_raw ?? item?.answer ?? '').replace(/\s+/g, ' ').trim();
        if (txt.length >= 3) {
          byId.set(targetId, txt);
        }
      }
    }
  }

  const result: Array<{ response_id: number; free_text_raw: string }> = [];
  for (const t of expectedTrials) {
    const rid = Number(t.response_id);
    const txt = byId.get(rid);
    if (txt) {
      result.push({ response_id: rid, free_text_raw: txt });
    }
  }

  if (result.length === 0) {
    throw new Error('هیچ‌یک از پاسخ‌های تولیدشده Gemini با شناسه‌های آزمون مطابقت نداشت.');
  }
  return result;
}

export function isGeminiApiKeyConfigured(key: string | undefined): boolean {
  const trimmed = String(key ?? '').trim();
  if (!trimmed || trimmed === 'MY_GEMINI_API_KEY') return false;
  return true;
}

export interface FormattedGeminiStatus {
  status: number;
  code: 'GEMINI_API_KEY_MISSING' | 'VPN_OR_NETWORK_UNREACHABLE' | 'PERMISSION_DENIED' | 'RATE_LIMIT' | 'MODEL_NOT_FOUND' | 'UNKNOWN';
  vpnRequired: boolean;
  message: string;
}

export function formatGeminiApiError(err: unknown): FormattedGeminiStatus {
  const rawMsg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const statusNum = Number((err as any)?.status || (err as any)?.code || 0);
  const upper = rawMsg.toUpperCase();

  if (
    upper.includes('GEMINI_API_KEY_MISSING') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('API_KEY_INVALID') ||
    (statusNum === 400 && upper.includes('KEY'))
  ) {
    return {
      status: 400,
      code: 'GEMINI_API_KEY_MISSING',
      vpnRequired: true,
      message:
        'کلید API جمنای روی سرور تنظیم نشده است. بدون فیلترشکن یا کلید API، تمام بخش‌های دیگر نرم‌افزار و همچنین «تولید آفلاین سوال اول» بدون هیچ محدودیتی کار می‌کنند.',
    };
  }
  if (
    upper.includes('FETCH FAILED') ||
    upper.includes('ENOTFOUND') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('ECONNREFUSED') ||
    upper.includes('ECONNRESET') ||
    upper.includes('TIMEOUT') ||
    upper.includes('ABORT') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('NETWORK')
  ) {
    return {
      status: 503,
      code: 'VPN_OR_NETWORK_UNREACHABLE',
      vpnRequired: true,
      message:
        'ارتباط با سرور Gemini برقرار نشد (احتمالاً به دلیل نیاز به فیلترشکن یا قطع اینترنت بین‌الملل). جای نگرانی نیست: بقیه نرم‌افزار ۱۰۰٪ آفلاین کار می‌کند و می‌توانید از دکمه «تولید آفلاین سوال اول بدون نیاز به VPN» استفاده کنید.',
    };
  }
  if (statusNum === 403 || upper.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      vpnRequired: true,
      message:
        'دسترسی به سرویس Gemini مجاز شناخته نشد (ممکن است کلید API یا آی‌پی منطقه‌ای بدون فیلترشکن محدود شده باشد). می‌توانید از حالت آفلاین استفاده کنید.',
    };
  }
  if (statusNum === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('RATE LIMIT')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      vpnRequired: false,
      message:
        'سهمیه درخواست‌های Gemini API موقتاً پر شده است. چند لحظه بعد دوباره تلاش کنید یا از تولید آفلاین استفاده نمایید.',
    };
  }
  if (statusNum === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      vpnRequired: false,
      message: `مدل درخواستی Gemini (${GEMINI_Q1_MODEL}) در دسترس نبود: ${rawMsg}`,
    };
  }
  return {
    status: statusNum >= 400 && statusNum < 600 ? statusNum : 500,
    code: 'UNKNOWN',
    vpnRequired: true,
    message: `ارتباط آنلاین برقرار نشد (${rawMsg}). بخش‌های اصلی پژوهش بدون اختلال در حالت آفلاین در دسترس هستند.`,
  };
}
