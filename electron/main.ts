import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  net,
  protocol,
  shell,
} from 'electron';
import { ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Register custom pdd-artifact:// scheme prior to app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pdd-artifact',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let backendProc: ChildProcess | null = null;
let backendPort: number | null = null;
let backendReadyPromise: Promise<number> | null = null;

function getWorkspaceDir(): string {
  return path.join(app.getPath('userData'), 'workspace');
}

function getLogPath(): string {
  return path.join(getWorkspaceDir(), 'logs', 'electron.log');
}

function writeLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
  const line = `${new Date().toISOString()} [${level}] ${message}\n`;
  try {
    const lp = getLogPath();
    fs.mkdirSync(path.dirname(lp), { recursive: true });
    if (fs.existsSync(lp) && fs.statSync(lp).size > 5 * 1024 * 1024) {
      fs.renameSync(lp, `${lp}.1`);
    }
    fs.appendFileSync(lp, line, 'utf-8');
  } catch {
    // Fallback if userData is unavailable before ready
  }
  if (level === 'ERROR') {
    console.error(line.trim());
  } else {
    console.log(line.trim());
  }
}

function getSamplesDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'sample_data');
  }
  return path.join(app.getAppPath(), 'sample_data');
}

function getIconPath(): string {
  if (app.isPackaged) {
    const winIco = path.join(process.resourcesPath, 'build', 'icon.ico');
    if (fs.existsSync(winIco)) return winIco;
    const winPng = path.join(process.resourcesPath, 'build', 'icon.png');
    if (fs.existsSync(winPng)) return winPng;
  }
  const devIco = path.join(app.getAppPath(), 'build', 'icon.ico');
  if (process.platform === 'win32' && fs.existsSync(devIco)) return devIco;
  return path.join(app.getAppPath(), 'build', 'icon.png');
}

function resolveBackendLaunch(): { command: string; args: string[]; cwd: string } {
  const dataDir = getWorkspaceDir();
  const samplesDir = getSamplesDir();
  fs.mkdirSync(dataDir, { recursive: true });

  if (app.isPackaged) {
    const bundledExe = path.join(process.resourcesPath, 'backend', 'pdd-backend', 'pdd-backend.exe');
    if (fs.existsSync(bundledExe)) {
      return {
        command: bundledExe,
        args: ['--port', '0', '--data-dir', dataDir, '--samples-dir', samplesDir],
        cwd: path.dirname(bundledExe),
      };
    }
  }

  // Dev / non-packaged launch
  if (process.platform === 'win32') {
    const winExe = path.join(app.getAppPath(), 'dist-backend', 'pdd-backend', 'pdd-backend.exe');
    if (fs.existsSync(winExe)) {
      return {
        command: winExe,
        args: ['--port', '0', '--data-dir', dataDir, '--samples-dir', samplesDir],
        cwd: path.dirname(winExe),
      };
    }
  }

  const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
  return {
    command: pyCmd,
    args: [
      path.join(app.getAppPath(), 'backend_server.py'),
      '--port',
      '0',
      '--data-dir',
      dataDir,
      '--samples-dir',
      samplesDir,
    ],
    cwd: app.getAppPath(),
  };
}

function stopBackendProcess(): void {
  if (!backendProc || backendProc.killed) {
    backendProc = null;
    backendPort = null;
    backendReadyPromise = null;
    return;
  }
  const pid = backendProc.pid;
  writeLog('INFO', `Stopping backend process (pid=${pid ?? 'unknown'})`);
  if (process.platform === 'win32' && pid) {
    execFile('taskkill', ['/F', '/T', '/PID', String(pid)], () => {
      // Ignore errors if already exited
    });
  } else {
    try {
      backendProc.kill('SIGTERM');
    } catch {
      // Ignore
    }
  }
  backendProc = null;
  backendPort = null;
  backendReadyPromise = null;
}

function startBackend(): Promise<number> {
  if (backendPort !== null && backendProc && !backendProc.killed) {
    return Promise.resolve(backendPort);
  }
  if (backendReadyPromise) {
    return backendReadyPromise;
  }

  backendReadyPromise = new Promise<number>((resolve, reject) => {
    const launch = resolveBackendLaunch();
    writeLog('INFO', `Launching backend: ${launch.command} ${launch.args.join(' ')}`);

    const pylibsDir = path.join(app.getAppPath(), '.pylibs');
    const pythonPathParts = [app.getAppPath()];
    if (fs.existsSync(pylibsDir)) {
      pythonPathParts.push(pylibsDir);
    }
    if (process.env.PYTHONPATH) {
      pythonPathParts.push(process.env.PYTHONPATH);
    }

    const proc = spawn(launch.command, launch.args, {
      cwd: launch.cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONPATH: pythonPathParts.join(path.delimiter),
      },
    });
    backendProc = proc;

    let stdoutBuffer = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        backendReadyPromise = null;
        reject(new Error('راه‌اندازی موتور محاسباتی پایتون بیش از حد طول کشید (Timeout).'));
      }
    }, 60000);

    proc.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString('utf-8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('PDD_BACKEND_READY:')) {
          try {
            const payload = JSON.parse(line.slice('PDD_BACKEND_READY:'.length));
            backendPort = Number(payload.port);
            if (!settled && Number.isFinite(backendPort) && backendPort > 0) {
              settled = true;
              clearTimeout(timer);
              writeLog('INFO', `Backend ready on 127.0.0.1:${backendPort} (pid=${payload.pid})`);
              resolve(backendPort);
            }
          } catch (err) {
            writeLog('WARN', `Failed parsing PDD_BACKEND_READY: ${String(err)}`);
          }
        } else if (line.trim()) {
          writeLog('INFO', `[backend stdout] ${line.trim()}`);
        }
      }
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      const txt = chunk.toString('utf-8').trim();
      if (txt) {
        writeLog('INFO', `[backend stderr] ${txt}`);
      }
    });

    proc.on('error', (err) => {
      writeLog('ERROR', `Backend spawn error: ${err.message}`);
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        backendReadyPromise = null;
        reject(err);
      }
    });

    proc.on('exit', (code, signal) => {
      writeLog('WARN', `Backend exited (code=${code}, signal=${signal})`);
      backendPort = null;
      backendProc = null;
      backendReadyPromise = null;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`موتور محاسباتی با کد ${code ?? signal} بسته شد.`));
      }
    });
  });

  return backendReadyPromise;
}

function requestBackendJson(
  method: 'GET' | 'POST',
  apiPath: string,
  body?: unknown,
  timeoutMs = 180000
): Promise<any> {
  return startBackend().then(
    (port) =>
      new Promise((resolve, reject) => {
        const bodyStr = body !== undefined ? JSON.stringify(body) : undefined;
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: apiPath,
            method,
            headers:
              bodyStr !== undefined
                ? {
                    'Content-Type': 'application/json; charset=utf-8',
                    'Content-Length': Buffer.byteLength(bodyStr, 'utf-8'),
                  }
                : undefined,
            timeout: timeoutMs,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (d: Buffer) => chunks.push(d));
            res.on('end', () => {
              const raw = Buffer.concat(chunks).toString('utf-8');
              try {
                const parsed = JSON.parse(raw);
                if ((res.statusCode ?? 500) >= 400) {
                  reject(new Error(parsed.error || `Backend HTTP ${res.statusCode}`));
                } else {
                  resolve(parsed);
                }
              } catch (err) {
                reject(new Error(`Invalid JSON from backend: ${String(err)}`));
              }
            });
          }
        );
        req.on('timeout', () => {
          req.destroy(new Error('زمان اجرای تحلیل محاسباتی به پایان رسید.'));
        });
        req.on('error', (err) => reject(err));
        if (bodyStr !== undefined) {
          req.write(bodyStr, 'utf-8');
        }
        req.end();
      })
  );
}

async function ensurePersianPdfRendered(report: any): Promise<void> {
  try {
    const htmlFaPath = report?.artifacts?.html_report_fa;
    if (!htmlFaPath || !fs.existsSync(htmlFaPath)) return;

    const existingPdf = report?.artifacts?.pdf_report_fa;
    if (existingPdf && fs.existsSync(existingPdf) && fs.statSync(existingPdf).size > 2000) {
      return;
    }

    const targetPdfPath = path.join(path.dirname(htmlFaPath), 'PDD_Biological_Motion_Report_fa.pdf');
    writeLog('INFO', `Rendering Persian PDF offline via Electron printToPDF -> ${targetPdfPath}`);

    const pdfWin = new BrowserWindow({
      show: false,
      width: 960,
      height: 1200,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    try {
      await pdfWin.loadFile(htmlFaPath);
      const pdfBuf = await pdfWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
      });
      fs.writeFileSync(targetPdfPath, pdfBuf);
      report.artifacts.pdf_report_fa = targetPdfPath;
      writeLog('INFO', `Persian PDF generated (${pdfBuf.length} bytes)`);
    } finally {
      if (!pdfWin.isDestroyed()) {
        pdfWin.destroy();
      }
    }
  } catch (err) {
    writeLog('ERROR', `Electron Persian PDF generation failed: ${String(err)}`);
  }
}

function registerArtifactProtocol(): void {
  protocol.handle('pdd-artifact', async (request) => {
    try {
      const u = new URL(request.url);
      const workspaceDir = getWorkspaceDir();
      const webOutDir = path.join(workspaceDir, 'web_run');
      const studyDir = path.join(workspaceDir, 'research_study');
      // URL format: pdd-artifact://figure/<name> or pdd-artifact://study-video/<sid>
      const kind = u.hostname;
      const safeName = path.basename(decodeURIComponent(u.pathname.replace(/^\/+/, '')));
      let filePath = '';
      if (kind === 'figure') {
        filePath = path.join(webOutDir, 'figures', safeName);
      } else if (kind === 'csv') {
        filePath = safeName === 'tracked_trajectories.csv' ? path.join(webOutDir, safeName) : path.join(webOutDir, 'csv', safeName);
      } else if (kind === 'study-video') {
        const sid = safeName.replace(/[^a-zA-Z0-9_-]/g, '_');
        filePath = path.join(studyDir, 'stimuli_library', sid, `${sid}.mp4`);
      } else if (kind === 'study-figure') {
        filePath = path.join(studyDir, 'exports', 'figures', safeName);
      } else {
        return new Response('Forbidden', { status: 403 });
      }
      const allowedBase = kind.startsWith('study-') ? studyDir : webOutDir;
      if (!filePath.startsWith(allowedBase) || !fs.existsSync(filePath)) {
        return new Response('Not Found', { status: 404 });
      }
      return await net.fetch(pathToFileURL(filePath).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('pdd:get-defaults', async () => {
    return await requestBackendJson('GET', '/api/defaults');
  });

  ipcMain.handle('pdd:preview-input', async (_evt, payload: { inputPath?: string }) => {
    return await requestBackendJson('POST', '/api/preview-input', {
      inputPath: String(payload?.inputPath || 'sample_data/walker_13pt.mp4'),
    });
  });

  ipcMain.handle('pdd:upload', async (_evt, payload: { filename?: string; base64?: string }) => {
    if (!payload?.filename || !payload?.base64) {
      throw new Error('نام فایل یا محتوای آن خالی است.');
    }
    return await requestBackendJson('POST', '/api/upload', {
      filename: String(payload.filename),
      base64: String(payload.base64),
    });
  });

  ipcMain.handle('pdd:parse-observer-params', async (_evt, payload: { filename?: string; content?: string }) => {
    if (!payload?.filename || !payload?.content) {
      throw new Error('فایل پارامتر معتبر نیست.');
    }
    return await requestBackendJson('POST', '/api/parse-observer-params', {
      filename: String(payload.filename),
      content: String(payload.content),
    });
  });

  ipcMain.handle(
    'pdd:manipulate',
    async (
      _evt,
      payload: { inputPath?: string; manipulationId?: string; params?: Record<string, unknown>; seed?: number }
    ) => {
      return await requestBackendJson('POST', '/api/manipulate', {
        inputPath: String(payload?.inputPath || 'sample_data/walker_13pt.mp4'),
        manipulationId: String(payload?.manipulationId || 'original'),
        params: payload?.params || {},
        seed: Number(payload?.seed ?? 42),
      });
    }
  );

  ipcMain.handle('pdd:run', async (_evt, payload: Record<string, unknown>) => {
    const report = await requestBackendJson('POST', '/api/run', payload || {}, 300000);
    await ensurePersianPdfRendered(report);
    return report;
  });

  ipcMain.handle('pdd:open-data-folder', async () => {
    const target = path.join(getWorkspaceDir(), 'web_run');
    fs.mkdirSync(target, { recursive: true });
    await shell.openPath(target);
    return target;
  });

  ipcMain.handle('pdd:get-app-info', async () => {
    return {
      version: app.getVersion(),
      userData: getWorkspaceDir(),
      logPath: getLogPath(),
      isPackaged: app.isPackaged,
    };
  });

  ipcMain.handle(
    'pdd:save-artifact',
    async (_evt, payload: { kind: string; filename?: string }) => {
      const webOutDir = path.join(getWorkspaceDir(), 'web_run');
      const kind = String(payload?.kind || '');
      const safeName = payload?.filename ? path.basename(String(payload.filename)) : '';

      let sourcePath = '';
      let defaultName = 'export';
      if (kind === 'pdf') {
        sourcePath = path.join(webOutDir, 'PDD_Biological_Motion_Report.pdf');
        defaultName = 'PDD_Biological_Motion_Report.pdf';
      } else if (kind === 'pdf-fa') {
        sourcePath = path.join(webOutDir, 'PDD_Biological_Motion_Report_fa.pdf');
        defaultName = 'PDD_Biological_Motion_Report_fa.pdf';
      } else if (kind === 'markdown') {
        sourcePath = path.join(webOutDir, 'report.md');
        defaultName = 'report.md';
      } else if (kind === 'markdown-fa') {
        sourcePath = path.join(webOutDir, 'report_fa.md');
        defaultName = 'report_fa.md';
      } else if (kind === 'html-fa') {
        sourcePath = path.join(webOutDir, 'report_fa.html');
        defaultName = 'report_fa.html';
      } else if (kind === 'json') {
        sourcePath = path.join(webOutDir, 'report.json');
        defaultName = 'report.json';
      } else if (kind === 'csv' && safeName) {
        sourcePath =
          safeName === 'tracked_trajectories.csv'
            ? path.join(webOutDir, safeName)
            : path.join(webOutDir, 'csv', safeName);
        defaultName = safeName;
      } else if (kind === 'figure' && safeName) {
        sourcePath = path.join(webOutDir, 'figures', safeName);
        defaultName = safeName;
      }

      if (!sourcePath || !sourcePath.startsWith(webOutDir) || !fs.existsSync(sourcePath)) {
        throw new Error('فایل خروجی موردنظر هنوز تولید نشده است.');
      }

      const defaultSaveDir = app.getPath('documents') || app.getPath('desktop');
      const saveOpts = {
        title: 'ذخیره فایل گزارش',
        defaultPath: path.join(defaultSaveDir, defaultName),
      };
      const res = mainWindow
        ? await dialog.showSaveDialog(mainWindow, saveOpts)
        : await dialog.showSaveDialog(saveOpts);

      if (res.canceled || !res.filePath) {
        return { saved: false, canceled: true };
      }

      fs.copyFileSync(sourcePath, res.filePath);
      writeLog('INFO', `Saved artifact ${defaultName} -> ${res.filePath}`);
      return { saved: true, filePath: res.filePath };
    }
  );

  ipcMain.handle(
    'pdd:study-action',
    async (_evt, payload: { action: string; payload?: Record<string, unknown>; actorRole?: string }) => {
      const action = String(payload?.action || '').trim();
      if (!/^[a-z0-9_]+$/.test(action)) {
        throw new Error('عملیات درخواستی معتبر نیست.');
      }
      const res = await requestBackendJson('POST', `/api/study/${action}`, {
        payload: payload?.payload || {},
        actorRole: payload?.actorRole || 'researcher',
      });
      // Offline Persian PDF fallback via Electron printToPDF if Chromium shell wasn't bundled
      if (action === 'export_bundle' && res?.files?.html_fa && fs.existsSync(res.files.html_fa)) {
        const fakeReport = { artifacts: { html_report_fa: res.files.html_fa, pdf_report_fa: res.files.pdf_fa } };
        if (!res.files.pdf_fa || !fs.existsSync(res.files.pdf_fa)) {
          await ensurePersianPdfRendered(fakeReport);
          const expected = path.join(path.dirname(res.files.html_fa), 'PDD_Behavioral_Study_Report_fa.pdf');
          const rendered = path.join(path.dirname(res.files.html_fa), 'PDD_Biological_Motion_Report_fa.pdf');
          if (fs.existsSync(rendered) && !fs.existsSync(expected)) {
            fs.renameSync(rendered, expected);
          }
          if (fs.existsSync(expected)) {
            res.files.pdf_fa = expected;
          }
        }
      }
      return res;
    }
  );

  ipcMain.handle(
    'pdd:study-upload-stimulus',
    async (_evt, payload: { filename: string; base64: string; metadata: Record<string, unknown>; actorRole?: string }) => {
      return await requestBackendJson('POST', '/api/study/upload-stimulus', payload || {});
    }
  );

  ipcMain.handle(
    'pdd:save-study-export',
    async (_evt, payload: { kind: string; filename?: string }) => {
      const studyDir = path.join(getWorkspaceDir(), 'research_study');
      const expDir = path.join(studyDir, 'exports');
      const bkpDir = path.join(studyDir, 'db_backups');
      const kind = String(payload?.kind || '');
      const safeName = payload?.filename ? path.basename(String(payload.filename)) : '';

      const map: Record<string, [string, string]> = {
        xlsx: [path.join(expDir, 'PDD_Human_Behavioral_Study_Export.xlsx'), 'PDD_Human_Behavioral_Study_Export.xlsx'],
        'raw-csv': [path.join(expDir, 'study_raw_responses.csv'), 'study_raw_responses.csv'],
        'cleaned-csv': [path.join(expDir, 'study_cleaned_participant_summary.csv'), 'study_cleaned_participant_summary.csv'],
        'stats-csv': [path.join(expDir, 'study_question_statistics.csv'), 'study_question_statistics.csv'],
        'pdf-fa': [path.join(expDir, 'PDD_Behavioral_Study_Report_fa.pdf'), 'PDD_Behavioral_Study_Report_fa.pdf'],
        'pdf-en': [path.join(expDir, 'PDD_Behavioral_Study_Report_en.pdf'), 'PDD_Behavioral_Study_Report_en.pdf'],
        'html-fa': [path.join(expDir, 'PDD_Behavioral_Study_Report_fa.html'), 'PDD_Behavioral_Study_Report_fa.html'],
        'html-en': [path.join(expDir, 'PDD_Behavioral_Study_Report_en.html'), 'PDD_Behavioral_Study_Report_en.html'],
        'md-fa': [path.join(expDir, 'PDD_Behavioral_Study_Report_fa.md'), 'PDD_Behavioral_Study_Report_fa.md'],
        'md-en': [path.join(expDir, 'PDD_Behavioral_Study_Report_en.md'), 'PDD_Behavioral_Study_Report_en.md'],
      };

      let sourcePath = '';
      let defaultName = 'study_export';
      if (kind in map) {
        [sourcePath, defaultName] = map[kind];
      } else if (kind === 'figure' && safeName) {
        sourcePath = path.join(expDir, 'figures', safeName);
        defaultName = safeName;
      } else if (kind === 'backup' && safeName) {
        sourcePath = path.join(bkpDir, safeName);
        defaultName = safeName;
      }

      if (!sourcePath || !sourcePath.startsWith(studyDir) || !fs.existsSync(sourcePath)) {
        throw new Error('فایل خروجی مطالعه هنوز تولید نشده است.');
      }

      const defaultSaveDir = app.getPath('documents') || app.getPath('desktop');
      const saveOpts = {
        title: 'ذخیره خروجی پژوهش رفتاری',
        defaultPath: path.join(defaultSaveDir, defaultName),
      };
      const res = mainWindow
        ? await dialog.showSaveDialog(mainWindow, saveOpts)
        : await dialog.showSaveDialog(saveOpts);

      if (res.canceled || !res.filePath) {
        return { saved: false, canceled: true };
      }
      fs.copyFileSync(sourcePath, res.filePath);
      return { saved: true, filePath: res.filePath };
    }
  );
}

function buildAppMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'فایل',
      submenu: [
        {
          label: 'باز کردن پوشه خروجی‌ها و گزارش‌ها',
          click: () => {
            const target = path.join(getWorkspaceDir(), 'web_run');
            fs.mkdirSync(target, { recursive: true });
            void shell.openPath(target);
          },
        },
        {
          label: 'باز کردن پوشه گزارش رخدادها (Logs)',
          click: () => {
            const target = path.join(getWorkspaceDir(), 'logs');
            fs.mkdirSync(target, { recursive: true });
            void shell.openPath(target);
          },
        },
        { type: 'separator' },
        { label: 'خروج', role: 'quit' },
      ],
    },
    {
      label: 'ویرایش',
      submenu: [
        { label: 'کپی', role: 'copy' },
        { label: 'چسباندن', role: 'paste' },
        { label: 'انتخاب همه', role: 'selectAll' },
      ],
    },
    {
      label: 'نمایش',
      submenu: [
        { label: 'بازنشانی بزرگ‌نمایی', role: 'resetZoom' },
        { label: 'بزرگ‌نمایی', role: 'zoomIn' },
        { label: 'کوچک‌نمایی', role: 'zoomOut' },
        { type: 'separator' },
        { label: 'تمام‌صفحه', role: 'togglefullscreen' },
      ],
    },
    {
      label: 'راهنما',
      submenu: [
        {
          label: 'درباره نرم‌افزار',
          click: () => {
            const msgOpts: Electron.MessageBoxOptions = {
              type: 'info',
              title: 'درباره نرم‌افزار پژوهش پارکینسون',
              message: 'شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD',
              detail:
                'نسخه دسکتاپ ویندوز\nتحلیل سینماتیک نقطه‌نورانی، شبیه‌سازی مشاهده‌گرهای سالم و فرضی PDD و تولید گزارش فارسی و انگلیسی.\n\nتوجه علمی: نتایج شبیه‌سازی فرضی هستند و جایگزین داده‌های بالینی بیمار نیستند.',
            };
            void (mainWindow ? dialog.showMessageBox(mainWindow, msgOpts) : dialog.showMessageBox(msgOpts));
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow(): Promise<void> {
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const distIndexPath = app.isPackaged
    ? path.join(app.getAppPath(), 'dist', 'index.html')
    : path.join(app.getAppPath(), 'dist', 'index.html');

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'شبیه‌ساز محاسباتی حرکت بیولوژیک در PDD',
    icon: getIconPath(),
    autoHideMenuBar: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Security: prevent external navigation or popups
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedPrefix = pathToFileURL(path.dirname(distIndexPath)).toString();
    if (!targetUrl.startsWith(allowedPrefix)) {
      event.preventDefault();
      writeLog('WARN', `Blocked navigation attempt to ${targetUrl}`);
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadFile(distIndexPath);
}

process.on('uncaughtException', (err) => {
  writeLog('ERROR', `Uncaught exception: ${err.stack || err.message}`);
});

process.on('unhandledRejection', (reason) => {
  writeLog('ERROR', `Unhandled rejection: ${String(reason)}`);
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  writeLog('INFO', `Application starting (version=${app.getVersion()}, packaged=${app.isPackaged})`);
  registerArtifactProtocol();
  registerIpcHandlers();
  buildAppMenu();

  try {
    await startBackend();
  } catch (err: any) {
    writeLog('ERROR', `Backend startup failed: ${err?.message || String(err)}`);
    await dialog.showMessageBox({
      type: 'error',
      title: 'خطا در راه‌اندازی موتور محاسباتی',
      message: 'موتور پردازش علمی پایتون با خطا مواجه شد.',
      detail: `${err?.message || String(err)}\n\nفایل گزارش خطا: ${getLogPath()}`,
    });
  }

  await createMainWindow();
});

app.on('before-quit', () => {
  stopBackendProcess();
});

app.on('window-all-closed', () => {
  stopBackendProcess();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
