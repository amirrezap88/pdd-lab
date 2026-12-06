# راهنمای ساخت نسخه دسکتاپ ویندوز (Windows Installer & Portable Build Guide)

این پروژه دارای معماری کامل دسکتاپ ویندوز مبتنی بر **Electron + electron-builder** و موتور محاسباتی پایتون بسته‌بندی‌شده با **PyInstaller** است. کاربر نهایی برای نصب و اجرای برنامه **نیازی به مرورگر، Node.js، npm یا Python ندارد**.

---

## پیش‌نیازهای ساخت نسخه‌های آینده روی ویندوز ۱۰ / ۱۱ (Build Machine Prerequisites)

1. **Node.js LTS (نسخه ۲۰ یا بالاتر)**
2. **Python 3.11 (معماری ۶۴ بیتی `amd64`)**
3. وابستگی‌های پروژه:
   ```powershell
   npm install
   pip install -r requirements-backend.txt
   ```

---

## مراحل ساخت از صفر (Step-by-Step Build)

### گام ۱: ساخت فایل اجرایی موتور محاسباتی پایتون (`pdd-backend.exe`)

- **روی ویندوز ۱۰ / ۱۱ (PowerShell):**
  ```powershell
  .\scripts\build-win-backend.ps1
  ```
- **روی لینوکس (Cross-compile با Wine):**
  ```bash
  ./scripts/build-win-backend.sh
  ```

خروجی این مرحله در مسیر `dist-backend/pdd-backend/pdd-backend.exe` ایجاد می‌شود.

### گام ۲: کامپایل رابط کاربری React و فرآیندهای Electron + ساخت نصاب ویندوز

```bash
npm run electron:build-win
```

این دستور به‌صورت خودکار مراحل زیر را اجرا می‌کند:
1. بیلد نسخه تولیدی فرانت‌اند (`dist/`) با Vite
2. باندل کدهای امنیتی Electron (`dist-electron/main.cjs` و `dist-electron/preload.cjs`) با `esbuild`
3. بسته‌بندی نهایی با `electron-builder` شامل موتور `pdd-backend.exe`، فونت‌های آفلاین فارسی (`Vazirmatn`)، ویدیوی نمونه (`sample_data`) و آیکون نرم‌افزار

---

## خروجی‌های نهایی در پوشه `release/`

- `release/Parkinson-Research-Setup.exe` — نصاب رسمی ویندوز (NSIS) همراه با میانبر دسکتاپ و منوی Start و امکان انتخاب مسیر نصب
- `release/Parkinson-Research-Portable.exe` — نسخه قابل‌حمل بدون نیاز به نصب
- `release/win-unpacked/` — پوشه بازشده اپلیکیشن برای آزمایش مستقیم

---

## محل ذخیره فایل‌ها و لاگ‌ها در سیستم کاربر نهایی

نرم‌افزار روی ویندوز از مسیر قابل‌نوشتن `app.getPath('userData')` استفاده می‌کند:
- `%APPDATA%\Parkinson Research\workspace\uploads\` — ویدیوها و فایل‌های CSV بارگذاری‌شده توسط کاربر
- `%APPDATA%\Parkinson Research\workspace\web_run\` — خروجی آخرین شبیه‌سازی، فایل‌های PDF فارسی و انگلیسی، CSV و تصاویر PNG
- `%APPDATA%\Parkinson Research\workspace\logs\` — فایل‌های لاگ `electron.log` و `backend.log` برای عیب‌یابی

---

## ارتقای نسخه در آینده (Release Versioning)

برای انتشار نسخه جدید، فیلد `"version"` را در فایل `package.json` به‌روزرسانی کنید (مثلاً `"1.1.0"`) و گام ۱ (در صورت تغییر کد پایتون) و گام ۲ را مجدداً اجرا نمایید.

---

## حالت توسعه وب (Development Workflow)

جریان توسعه وب بدون تغییر باقی مانده است:
```bash
npm run dev
```
سرویس روی `http://localhost:3000` در دسترس خواهد بود.
