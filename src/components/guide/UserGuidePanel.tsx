import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Cpu,
  FileText,
  Globe,
  Info,
  Type,
} from 'lucide-react';
import { apiGetFontsStatus, type FontsStatusResponse } from '../../utils/apiClient';
import type { PageId } from '../../types';

interface UserGuidePanelProps {
  onNavigate: (page: PageId) => void;
}

const WORKFLOW_STEPS: Array<{
  stepNum: string;
  title: string;
  plainDesc: string;
  page: PageId;
  ctaLabel: string;
}> = [
  {
    stepNum: 'گام ۱',
    title: 'تنظیم حجم نمونه دلخواه و ساخت کوهورت',
    plainDesc:
      'شما دیگر محدود به ۲۵ بیمار و ۵ سالمند نیستید! در بخش مدیریت شرکت‌کنندگان می‌توانید هر تعداد بیمار (PDD) و سالمند سالم (HC) متناسب با طرح پژوهش خود انتخاب کنید یا بیماران واقعی جدید را با کد ناشناس ثبت نمایید.',
    page: 'study_participants',
    ctaLabel: 'مدیریت شرکت‌کنندگان و حجم نمونه',
  },
  {
    stepNum: 'گام ۲',
    title: 'بررسی منطق ریاضی و کدنویسی در pdd rithm',
    plainDesc:
      'در صفحه اختصاصی pdd rithm، به‌صورت زنده ببینید که تغییر هر پارامتر (مثل سن، نمره MoCA، مرحله بیماری یا نویز حسی و ظرفیت توجه) دقیقاً چطور فرمول‌ها و خروجی‌های دقت و زمان واکنش را در کد تغییر می‌دهد.',
    page: 'pdd_rithm',
    ctaLabel: 'ورود به صفحه pdd rithm',
  },
  {
    stepNum: 'گام ۳',
    title: 'تحلیل آمار رفتاری و دانلود گزارش‌های همه‌فهم',
    plainDesc:
      'همه گزارش‌های PDF فارسی (B Nazanin 12pt)، PDF انگلیسی (Times New Roman 12pt)، اکسل چندبرگی و HTML به‌طور کامل بدون نیاز به VPN و فیلترشکن در بخش خروجی‌ها ساخته می‌شوند.',
    page: 'study_settings',
    ctaLabel: 'رفتن به صفحه خروجی و گزارش‌ها',
  },
];

const GLOSSARY: Array<{ term: string; plainMeaning: string }> = [
  {
    term: 'محرک نقطه‌نورانی (PLD)',
    plainMeaning:
      'ویدیویی با پس‌زمینه سیاه که در آن فقط ۱۳ نقطه سفید روی مفاصل بدن انسان (سر، شانه‌ها، آرنج، دست‌ها، لگن، زانو و پاها) دیده می‌شود تا بدون ظاهر بدن، فقط الگوی حرکت بررسی شود.',
  },
  {
    term: 'گروه کنترل سالم (HC)',
    plainMeaning:
      'افراد سالمند بدون اختلال عصبی-شناختی (تعداد قابل تنظیم مطابق پژوهش) که عملکرد آن‌ها معیار مقایسه با بیماران است.',
  },
  {
    term: 'گروه بیماران PDD',
    plainMeaning:
      'بیماران مبتلا به دمانس ناشی از بیماری پارکینسون (Parkinson’s Disease Dementia؛ با شدت‌های قابل تنظیم حرکتی و شناختی).',
  },
  {
    term: 'آزمون شناختی (MoCA / MMSE)',
    plainMeaning:
      'نمره‌ای بین ۰ تا ۳۰ که سلامت حافظه، توجه و تفکر فرد را نشان می‌دهد. نمره بالاتر (مثلاً ۲۶ تا ۳۰) یعنی وضعیت شناختی سالم‌تر و نمره پایین‌تر نشان‌دهنده افت شناختی بیشتر است.',
  },
  {
    term: 'صفحه منطق شبیه‌سازی (pdd rithm)',
    plainDescFallback: '',
    plainMeaning:
      'بخش آموزشی و آزمایشگاه زنده برای مشاهده تاثیر مستقیم پارامترهای بالینی و مدل محاسباتی بر شدت بیماری (severity)، شاخص تمایز (d-prime) و زمان واکنش (RT).',
  } as any,
  {
    term: 'زمان واکنش (RT)',
    plainMeaning:
      'مدت زمانی (برحسب میلی‌ثانیه یا ثانیه) که فرد از لحظه دیدن پرسش تا ثبت جواب فکر کرده است. زمان واکنش بیشتر به معنی کندی پردازش یا دشواری تصمیم‌گیری است.',
  },
  {
    term: 'حساسیت تشخیص (d-prime)',
    plainMeaning:
      'عددی علمی که نشان می‌دهد فرد یا مدل چقدر با مهارت واقعی حرکت انسان را از حرکت درهم‌ریخته تشخیص داده است (بدون حدس تصادفی). عدد بالاتر یعنی تشخیص بهتر.',
  },
  {
    term: 'مقدار p (p-value) و اندازه اثر',
    plainMeaning:
      'اگر p-value کمتر از ۰.۰۵ باشد یعنی تفاوت دیده‌شده بین گروه سالم و بیمار احتمالاً واقعی است و حاصل شانس نیست. اندازه اثر نشان می‌دهد این تفاوت چقدر بزرگ و چشم‌گیر است.',
  },
];

export function UserGuidePanel({ onNavigate }: UserGuidePanelProps) {
  const [fontStatus, setFontStatus] = useState<FontsStatusResponse | null>(null);

  useEffect(() => {
    let active = true;
    void apiGetFontsStatus()
      .then((res) => {
        if (active) setFontStatus(res);
      })
      .catch(() => {
        // Silent fail if preview offline
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-8">
      {/* Guide Intro */}
      <section className="glass-card rounded-2xl p-6 lg:p-8 space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800">
          <BookOpen className="w-4 h-4" />
          راهنمای کامل و کاربردی نرم‌افزار (به زبان ساده)
        </div>
        <h1 className="text-2xl font-bold text-slate-900 text-balance">
          چطور از این نرم‌افزار بدون پیش‌زمینه علوم اعصاب استفاده کنیم؟
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
          هدف اصلی این برنامه، مقایسه توانایی درک حرکت انسان در دو گروه (تعداد قابل تنظیم بیماران{' '}
          <bdi dir="ltr">PDD</bdi> و افراد سالم <bdi dir="ltr">HC</bdi>) و تولید گزارش‌های روشن به زبان فارسی و انگلیسی است. بخش نیازمند{' '}
          <bdi dir="ltr">VPN</bdi> (هوش مصنوعی سوال اول) کاملاً از بدنه اصلی پژوهش جدا شده تا در تمام شرایط بدون خطا و به‌صورت آفلاین کار کنید.
        </p>
      </section>

      {/* 3-Step Workflow */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">مسیر ۳ مرحله‌ای از داده تا گزارش نهایی</h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {WORKFLOW_STEPS.map((st) => (
            <div
              key={st.stepNum}
              className="glass-card rounded-2xl p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <span className="text-xs font-bold text-teal-700 block">{st.stepNum}</span>
                <h3 className="text-base font-bold text-slate-900">{st.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{st.plainDesc}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(st.page)}
                className="inline-flex items-center justify-between px-4 py-2 text-xs font-semibold text-teal-950 glass-tint-teal rounded-xl hover:brightness-95 transition-all"
              >
                <span>{st.ctaLabel}</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Font Installation Guide + Live Status */}
      <section className="glass-card rounded-2xl p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Type className="w-4 h-4 text-teal-700" />
            تنظیم فونت «دوران» (رابط برنامه) و «<bdi dir="ltr">B Nazanin</bdi>» (گزارش‌های <bdi dir="ltr">PDF</bdi>)
          </h2>
          <p className="text-xs text-slate-600">
            سامانه طوری پیکربندی شده که به‌محض قرار دادن فایل‌های فونت در پوشه‌های مشخص، بدون نیاز به تغییر کد به‌صورت خودکار فعال شوند.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="glass-subtle rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">۱. فونت رابط کاربری: دوران (<bdi dir="ltr">Doran</bdi>)</span>
              <span className={`font-semibold ${fontStatus?.doran_installed_file ? 'text-emerald-700' : 'text-amber-800'}`}>
                {fontStatus?.doran_installed_file ? 'نصب و فعال است' : 'وزیرمتن (آماده برای دوران)'}
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              فایل‌های فونت دوران خود را (<bdi dir="ltr" className="font-mono">.woff2</bdi> یا <bdi dir="ltr" className="font-mono">.ttf</bdi> مانند{' '}
              <bdi dir="ltr" className="font-mono">Doran-Regular.woff2</bdi> و <bdi dir="ltr" className="font-mono">Doran-Bold.woff2</bdi>) در مسیر زیر قرار دهید:
            </p>
            <div className="font-mono text-[11px] bg-white/85 border border-slate-200/80 rounded-lg px-3 py-1.5 text-slate-800" dir="ltr">
              public/fonts/
            </div>
            {fontStatus?.doran_installed_file && (
              <p className="text-[11px] text-emerald-800 font-mono" dir="ltr">
                Detected: {fontStatus.doran_installed_file}
              </p>
            )}
          </div>

          <div className="glass-subtle rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">۲. فونت گزارش‌های فارسی: <bdi dir="ltr">B Nazanin 12pt</bdi></span>
              <span className={`font-semibold ${fontStatus?.bnazanin_installed_file ? 'text-emerald-700' : 'text-amber-800'}`}>
                {fontStatus?.bnazanin_installed_file ? 'فایل TTF شناسایی شد' : 'استفاده از فونت جایگزین فارسی'}
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              گزارش‌های فارسی با اندازه قلم <strong className="text-slate-900">۱۲ پوینت</strong> و اولویت <bdi dir="ltr" className="font-mono">B Nazanin</bdi> و گزارش‌های انگلیسی با{' '}
              <bdi dir="ltr" className="font-mono">Times New Roman 12pt</bdi> ساخته می‌شوند:
            </p>
            <div className="font-mono text-[11px] bg-white/85 border border-slate-200/80 rounded-lg px-3 py-1.5 text-slate-800" dir="ltr">
              resources/fonts/BNazanin.ttf
            </div>
            {fontStatus?.bnazanin_installed_file && (
              <p className="text-[11px] text-emerald-800 font-mono" dir="ltr">
                Detected: {fontStatus.bnazanin_installed_file}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* AI Isolation + Iran/VPN Nuance & Reports Overview */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Globe className="w-4 h-4 text-teal-700" />
            جداسازی بخش نیازمند <bdi dir="ltr">VPN</bdi> (اجرای ۱۰۰٪ آفلاین هسته پژوهش)
          </h2>
          <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pr-5">
            <li>
              <strong>هسته اصلی پژوهش (بدون <bdi dir="ltr">VPN</bdi>):</strong> تعریف تعداد دلخواه بیمار و سالم، کوهورت مجازی، آزمون ویدیویی، صفحه{' '}
              <bdi dir="ltr">pdd rithm</bdi>، آمارهای مقایسه‌ای و تمام خروجی‌های <bdi dir="ltr">PDF / Excel / HTML</bdi> کاملاً روی سیستم شما و بدون اینترنت خارجی اجرا می‌شوند.
            </li>
            <li>
              <strong>بخش مجزای <bdi dir="ltr">AI Q1</bdi>:</strong> تولید پاسخ تشریحی با <bdi dir="ltr">Gemini API</bdi> فقط در صفحه مستقل خودش قرار دارد؛ اگر داخل ایران بدون فیلترشکن باشید، هیچ خطای آزاردهنده‌ای در بخش‌های دیگر نمایش داده نمی‌شود و همان‌جا گزینه ساخت آفلاین نیز فعال است.
            </li>
          </ul>
          <div className="pt-1 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('study_ai_q1')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold glass-tint-amber text-amber-950"
            >
              باز کردن بخش مجزای <bdi dir="ltr">AI Q1</bdi>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pdd_rithm')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold glass-tint-sky text-sky-950"
            >
              <Cpu className="w-3.5 h-3.5" />
              مشاهده صفحه <bdi dir="ltr">pdd rithm</bdi>
            </button>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-teal-700" />
            انواع خروجی‌هایی که می‌توانید بگیرید
          </h2>
          <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>
                <strong>گزارش <bdi dir="ltr">PDF</bdi> فارسی (<bdi dir="ltr">B Nazanin 12pt</bdi>):</strong> دارای مقدمه ساده، خلاصه یافته‌های دو گروه (با تعداد واقعی یا سفارشی کوهورت)، توضیح زیر هر نمودار و واژه‌نامه انتهایی.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>
                <strong>گزارش <bdi dir="ltr">PDF</bdi> انگلیسی (<bdi dir="ltr">Times New Roman 12pt</bdi>):</strong> مناسب ارائه به مجلات و اساتید بین‌المللی با ساختار علمی و بخش خلاصه غیرتخصصی.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>
                <strong>فایل اکسل چندبرگی (<bdi dir="ltr">XLSX</bdi>) + <bdi dir="ltr">Markdown</bdi> + <bdi dir="ltr">HTML</bdi> + <bdi dir="ltr">CSV</bdi>:</strong> شامل برگه اختصاصی خلاصه همه‌فهم، جدول خام پاسخ‌ها و دیکشنری متغیرها.
              </span>
            </li>
          </ul>
        </div>
      </section>

      {/* Plain-Language Glossary */}
      <section className="glass-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-teal-700" />
          <h2 className="text-base font-bold text-slate-900">واژه‌نامه اصطلاحات پژوهش به زبان کاملاً ساده</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {GLOSSARY.map((item) => (
            <div key={item.term} className="glass-subtle rounded-xl p-4 space-y-1">
              <h3 className="text-xs font-bold text-slate-900">{item.term}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{item.plainMeaning}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
