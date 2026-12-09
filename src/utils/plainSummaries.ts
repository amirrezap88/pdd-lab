export interface ClusterComparisonMetric {
  question_id: string;
  hc_n_subjects: number;
  pdd_n_subjects: number;
  hc_mean?: number | null;
  pdd_mean?: number | null;
  hc_median?: number | null;
  pdd_median?: number | null;
  p_value?: number | null;
}

export interface PlainLanguageHighlight {
  headline: string;
  bullets: string[];
  significanceNote: string;
}

export function buildBehavioralPlainHighlights(
  questionComparisons: ClusterComparisonMetric[],
  rtComparisons: ClusterComparisonMetric[],
  includeSynthetic: boolean
): PlainLanguageHighlight {
  const q2 = questionComparisons.find((q) => q.question_id === 'q2');
  const rtQ2 = rtComparisons.find((r) => r.question_id === 'q2');

  if (!q2 || (q2.hc_n_subjects === 0 && q2.pdd_n_subjects === 0)) {
    return {
      headline: 'هنوز پاسخی برای مقایسه گروه سالم و بیمار ثبت نشده است.',
      bullets: [
        'از بخش «مدیریت شرکت‌کنندگان و کوهورت پژوهش» می‌توانید تعداد دلخواه بیمار PDD و فرد سالم بسازید یا شرکت‌کننده واقعی ثبت کنید.',
      ],
      significanceNote: 'پس از ثبت حداقل یک آزمون، خلاصه نتایج به زبان ساده در همین بخش نمایش داده می‌شود.',
    };
  }

  const hcAcc = q2.hc_mean !== null && q2.hc_mean !== undefined ? (q2.hc_mean * 100).toFixed(1) : '—';
  const pddAcc = q2.pdd_mean !== null && q2.pdd_mean !== undefined ? (q2.pdd_mean * 100).toFixed(1) : '—';
  const hcOut10 = q2.hc_mean !== null && q2.hc_mean !== undefined ? (q2.hc_mean * 10).toFixed(1) : '—';
  const pddOut10 = q2.pdd_mean !== null && q2.pdd_mean !== undefined ? (q2.pdd_mean * 10).toFixed(1) : '—';

  const bullets: string[] = [
    `در تشخیص حرکت انسان (سوال ۲)، ${q2.hc_n_subjects} فرد سالم به‌طور میانگین ${hcAcc}٪ (${hcOut10} از ۱۰ مورد) و ${q2.pdd_n_subjects} بیمار PDD به‌طور میانگین ${pddAcc}٪ (${pddOut10} از ۱۰ مورد) پاسخ صحیح دادند.`,
  ];

  if (rtQ2 && rtQ2.hc_median !== null && rtQ2.hc_median !== undefined && rtQ2.pdd_median !== null && rtQ2.pdd_median !== undefined) {
    const hcSec = (rtQ2.hc_median / 1000).toFixed(2);
    const pddSec = (rtQ2.pdd_median / 1000).toFixed(2);
    bullets.push(
      `زمان تصمیم‌گیری: گروه سالم به‌طور میانه در ${hcSec} ثانیه و گروه PDD در ${pddSec} ثانیه به پرسش پاسخ دادند.`
    );
  }

  const q5 = questionComparisons.find((q) => q.question_id === 'q5');
  if (q5 && q5.hc_mean !== null && q5.hc_mean !== undefined && q5.pdd_mean !== null && q5.pdd_mean !== undefined) {
    bullets.push(
      `تفکیک راه رفتن از دویدن (سوال ۵): دقت گروه سالم ${(q5.hc_mean * 100).toFixed(1)}٪ در برابر ${(q5.pdd_mean * 100).toFixed(1)}٪ در بیماران PDD بود.`
    );
  }

  let significanceNote = 'برای بررسی قطعیت آماری تفاوت، حداقل ۲ نفر با داده معتبر در هر گروه لازم است.';
  if (q2.p_value !== null && q2.p_value !== undefined) {
    significanceNote =
      q2.p_value < 0.05
        ? `تفاوت تشخیص بین دو گروه از نظر آماری معنادار است (p = ${q2.p_value})؛ یعنی احتمال تصادفی بودن این اختلاف کمتر از ۵٪ است.`
        : `تفاوت عددی مشاهده می‌شود، اما با حجم نمونه فعلی هنوز از نظر آماری قطعی نشده است (p = ${q2.p_value}).`;
  }

  const headline = includeSynthetic
    ? `خلاصه مقایسه کوهورت پژوهش (${q2.pdd_n_subjects} بیمار PDD در برابر ${q2.hc_n_subjects} فرد سالم) به زبان ساده`
    : `خلاصه مقایسه شرکت‌کنندگان واقعی (${q2.pdd_n_subjects} بیمار PDD در برابر ${q2.hc_n_subjects} فرد سالم) به زبان ساده`;

  return { headline, bullets, significanceNote };
}
