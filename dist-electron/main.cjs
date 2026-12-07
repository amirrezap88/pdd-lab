var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// electron/main.ts
var import_electron = require("electron");
var import_node_child_process = require("node:child_process");
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_http = __toESM(require("node:http"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_node_url = require("node:url");
import_electron.protocol.registerSchemesAsPrivileged([
  {
    scheme: "pdd-artifact",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);
var gotLock = import_electron.app.requestSingleInstanceLock();
if (!gotLock) {
  import_electron.app.quit();
}
var mainWindow = null;
var backendProc = null;
var backendPort = null;
var backendReadyPromise = null;
function getWorkspaceDir() {
  return import_node_path.default.join(import_electron.app.getPath("userData"), "workspace");
}
function getLogPath() {
  return import_node_path.default.join(getWorkspaceDir(), "logs", "electron.log");
}
function writeLog(level, message) {
  const line = `${(/* @__PURE__ */ new Date()).toISOString()} [${level}] ${message}
`;
  try {
    const lp = getLogPath();
    import_node_fs.default.mkdirSync(import_node_path.default.dirname(lp), { recursive: true });
    if (import_node_fs.default.existsSync(lp) && import_node_fs.default.statSync(lp).size > 5 * 1024 * 1024) {
      import_node_fs.default.renameSync(lp, `${lp}.1`);
    }
    import_node_fs.default.appendFileSync(lp, line, "utf-8");
  } catch {
  }
  if (level === "ERROR") {
    console.error(line.trim());
  } else {
    console.log(line.trim());
  }
}
function getSamplesDir() {
  if (import_electron.app.isPackaged) {
    return import_node_path.default.join(process.resourcesPath, "sample_data");
  }
  return import_node_path.default.join(import_electron.app.getAppPath(), "sample_data");
}
function getIconPath() {
  if (import_electron.app.isPackaged) {
    const winIco = import_node_path.default.join(process.resourcesPath, "build", "icon.ico");
    if (import_node_fs.default.existsSync(winIco)) return winIco;
    const winPng = import_node_path.default.join(process.resourcesPath, "build", "icon.png");
    if (import_node_fs.default.existsSync(winPng)) return winPng;
  }
  const devIco = import_node_path.default.join(import_electron.app.getAppPath(), "build", "icon.ico");
  if (process.platform === "win32" && import_node_fs.default.existsSync(devIco)) return devIco;
  return import_node_path.default.join(import_electron.app.getAppPath(), "build", "icon.png");
}
function resolveBackendLaunch() {
  const dataDir = getWorkspaceDir();
  const samplesDir = getSamplesDir();
  import_node_fs.default.mkdirSync(dataDir, { recursive: true });
  if (import_electron.app.isPackaged) {
    const bundledExe = import_node_path.default.join(process.resourcesPath, "backend", "pdd-backend", "pdd-backend.exe");
    if (import_node_fs.default.existsSync(bundledExe)) {
      return {
        command: bundledExe,
        args: ["--port", "0", "--data-dir", dataDir, "--samples-dir", samplesDir],
        cwd: import_node_path.default.dirname(bundledExe)
      };
    }
  }
  if (process.platform === "win32") {
    const winExe = import_node_path.default.join(import_electron.app.getAppPath(), "dist-backend", "pdd-backend", "pdd-backend.exe");
    if (import_node_fs.default.existsSync(winExe)) {
      return {
        command: winExe,
        args: ["--port", "0", "--data-dir", dataDir, "--samples-dir", samplesDir],
        cwd: import_node_path.default.dirname(winExe)
      };
    }
  }
  const pyCmd = process.platform === "win32" ? "python" : "python3";
  return {
    command: pyCmd,
    args: [
      import_node_path.default.join(import_electron.app.getAppPath(), "backend_server.py"),
      "--port",
      "0",
      "--data-dir",
      dataDir,
      "--samples-dir",
      samplesDir
    ],
    cwd: import_electron.app.getAppPath()
  };
}
function stopBackendProcess() {
  if (!backendProc || backendProc.killed) {
    backendProc = null;
    backendPort = null;
    backendReadyPromise = null;
    return;
  }
  const pid = backendProc.pid;
  writeLog("INFO", `Stopping backend process (pid=${pid ?? "unknown"})`);
  if (process.platform === "win32" && pid) {
    (0, import_node_child_process.execFile)("taskkill", ["/F", "/T", "/PID", String(pid)], () => {
    });
  } else {
    try {
      backendProc.kill("SIGTERM");
    } catch {
    }
  }
  backendProc = null;
  backendPort = null;
  backendReadyPromise = null;
}
function startBackend() {
  if (backendPort !== null && backendProc && !backendProc.killed) {
    return Promise.resolve(backendPort);
  }
  if (backendReadyPromise) {
    return backendReadyPromise;
  }
  backendReadyPromise = new Promise((resolve, reject) => {
    const launch = resolveBackendLaunch();
    writeLog("INFO", `Launching backend: ${launch.command} ${launch.args.join(" ")}`);
    const proc = (0, import_node_child_process.spawn)(launch.command, launch.args, {
      cwd: launch.cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8"
      }
    });
    backendProc = proc;
    let stdoutBuffer = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        backendReadyPromise = null;
        reject(new Error("\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u0648\u062A\u0648\u0631 \u0645\u062D\u0627\u0633\u0628\u0627\u062A\u06CC \u067E\u0627\u06CC\u062A\u0648\u0646 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0637\u0648\u0644 \u06A9\u0634\u06CC\u062F (Timeout)."));
      }
    }, 6e4);
    proc.stdout?.on("data", (chunk) => {
      stdoutBuffer += chunk.toString("utf-8");
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("PDD_BACKEND_READY:")) {
          try {
            const payload = JSON.parse(line.slice("PDD_BACKEND_READY:".length));
            backendPort = Number(payload.port);
            if (!settled && Number.isFinite(backendPort) && backendPort > 0) {
              settled = true;
              clearTimeout(timer);
              writeLog("INFO", `Backend ready on 127.0.0.1:${backendPort} (pid=${payload.pid})`);
              resolve(backendPort);
            }
          } catch (err) {
            writeLog("WARN", `Failed parsing PDD_BACKEND_READY: ${String(err)}`);
          }
        } else if (line.trim()) {
          writeLog("INFO", `[backend stdout] ${line.trim()}`);
        }
      }
    });
    proc.stderr?.on("data", (chunk) => {
      const txt = chunk.toString("utf-8").trim();
      if (txt) {
        writeLog("INFO", `[backend stderr] ${txt}`);
      }
    });
    proc.on("error", (err) => {
      writeLog("ERROR", `Backend spawn error: ${err.message}`);
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        backendReadyPromise = null;
        reject(err);
      }
    });
    proc.on("exit", (code, signal) => {
      writeLog("WARN", `Backend exited (code=${code}, signal=${signal})`);
      backendPort = null;
      backendProc = null;
      backendReadyPromise = null;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`\u0645\u0648\u062A\u0648\u0631 \u0645\u062D\u0627\u0633\u0628\u0627\u062A\u06CC \u0628\u0627 \u06A9\u062F ${code ?? signal} \u0628\u0633\u062A\u0647 \u0634\u062F.`));
      }
    });
  });
  return backendReadyPromise;
}
function requestBackendJson(method, apiPath, body, timeoutMs = 18e4) {
  return startBackend().then(
    (port) => new Promise((resolve, reject) => {
      const bodyStr = body !== void 0 ? JSON.stringify(body) : void 0;
      const req = import_node_http.default.request(
        {
          hostname: "127.0.0.1",
          port,
          path: apiPath,
          method,
          headers: bodyStr !== void 0 ? {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Length": Buffer.byteLength(bodyStr, "utf-8")
          } : void 0,
          timeout: timeoutMs
        },
        (res) => {
          const chunks = [];
          res.on("data", (d) => chunks.push(d));
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf-8");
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
      req.on("timeout", () => {
        req.destroy(new Error("\u0632\u0645\u0627\u0646 \u0627\u062C\u0631\u0627\u06CC \u062A\u062D\u0644\u06CC\u0644 \u0645\u062D\u0627\u0633\u0628\u0627\u062A\u06CC \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F."));
      });
      req.on("error", (err) => reject(err));
      if (bodyStr !== void 0) {
        req.write(bodyStr, "utf-8");
      }
      req.end();
    })
  );
}
async function ensurePersianPdfRendered(report) {
  try {
    const htmlFaPath = report?.artifacts?.html_report_fa;
    if (!htmlFaPath || !import_node_fs.default.existsSync(htmlFaPath)) return;
    const existingPdf = report?.artifacts?.pdf_report_fa;
    if (existingPdf && import_node_fs.default.existsSync(existingPdf) && import_node_fs.default.statSync(existingPdf).size > 2e3) {
      return;
    }
    const targetPdfPath = import_node_path.default.join(import_node_path.default.dirname(htmlFaPath), "PDD_Biological_Motion_Report_fa.pdf");
    writeLog("INFO", `Rendering Persian PDF offline via Electron printToPDF -> ${targetPdfPath}`);
    const pdfWin = new import_electron.BrowserWindow({
      show: false,
      width: 960,
      height: 1200,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    try {
      await pdfWin.loadFile(htmlFaPath);
      const pdfBuf = await pdfWin.webContents.printToPDF({
        printBackground: true,
        pageSize: "A4",
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
      });
      import_node_fs.default.writeFileSync(targetPdfPath, pdfBuf);
      report.artifacts.pdf_report_fa = targetPdfPath;
      writeLog("INFO", `Persian PDF generated (${pdfBuf.length} bytes)`);
    } finally {
      if (!pdfWin.isDestroyed()) {
        pdfWin.destroy();
      }
    }
  } catch (err) {
    writeLog("ERROR", `Electron Persian PDF generation failed: ${String(err)}`);
  }
}
function registerArtifactProtocol() {
  import_electron.protocol.handle("pdd-artifact", async (request) => {
    try {
      const u = new URL(request.url);
      const workspaceDir = getWorkspaceDir();
      const webOutDir = import_node_path.default.join(workspaceDir, "web_run");
      const studyDir = import_node_path.default.join(workspaceDir, "research_study");
      const kind = u.hostname;
      const safeName = import_node_path.default.basename(decodeURIComponent(u.pathname.replace(/^\/+/, "")));
      let filePath = "";
      if (kind === "figure") {
        filePath = import_node_path.default.join(webOutDir, "figures", safeName);
      } else if (kind === "csv") {
        filePath = safeName === "tracked_trajectories.csv" ? import_node_path.default.join(webOutDir, safeName) : import_node_path.default.join(webOutDir, "csv", safeName);
      } else if (kind === "study-video") {
        const sid = safeName.replace(/[^a-zA-Z0-9_-]/g, "_");
        filePath = import_node_path.default.join(studyDir, "stimuli_library", sid, `${sid}.mp4`);
      } else if (kind === "study-figure") {
        filePath = import_node_path.default.join(studyDir, "exports", "figures", safeName);
      } else {
        return new Response("Forbidden", { status: 403 });
      }
      const allowedBase = kind.startsWith("study-") ? studyDir : webOutDir;
      if (!filePath.startsWith(allowedBase) || !import_node_fs.default.existsSync(filePath)) {
        return new Response("Not Found", { status: 404 });
      }
      return await import_electron.net.fetch((0, import_node_url.pathToFileURL)(filePath).toString());
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
  });
}
function registerIpcHandlers() {
  import_electron.ipcMain.handle("pdd:get-defaults", async () => {
    return await requestBackendJson("GET", "/api/defaults");
  });
  import_electron.ipcMain.handle("pdd:preview-input", async (_evt, payload) => {
    return await requestBackendJson("POST", "/api/preview-input", {
      inputPath: String(payload?.inputPath || "sample_data/walker_13pt.mp4")
    });
  });
  import_electron.ipcMain.handle("pdd:upload", async (_evt, payload) => {
    if (!payload?.filename || !payload?.base64) {
      throw new Error("\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u06CC\u0627 \u0645\u062D\u062A\u0648\u0627\u06CC \u0622\u0646 \u062E\u0627\u0644\u06CC \u0627\u0633\u062A.");
    }
    return await requestBackendJson("POST", "/api/upload", {
      filename: String(payload.filename),
      base64: String(payload.base64)
    });
  });
  import_electron.ipcMain.handle("pdd:parse-observer-params", async (_evt, payload) => {
    if (!payload?.filename || !payload?.content) {
      throw new Error("\u0641\u0627\u06CC\u0644 \u067E\u0627\u0631\u0627\u0645\u062A\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    }
    return await requestBackendJson("POST", "/api/parse-observer-params", {
      filename: String(payload.filename),
      content: String(payload.content)
    });
  });
  import_electron.ipcMain.handle(
    "pdd:manipulate",
    async (_evt, payload) => {
      return await requestBackendJson("POST", "/api/manipulate", {
        inputPath: String(payload?.inputPath || "sample_data/walker_13pt.mp4"),
        manipulationId: String(payload?.manipulationId || "original"),
        params: payload?.params || {},
        seed: Number(payload?.seed ?? 42)
      });
    }
  );
  import_electron.ipcMain.handle("pdd:run", async (_evt, payload) => {
    const report = await requestBackendJson("POST", "/api/run", payload || {}, 3e5);
    await ensurePersianPdfRendered(report);
    return report;
  });
  import_electron.ipcMain.handle("pdd:open-data-folder", async () => {
    const target = import_node_path.default.join(getWorkspaceDir(), "web_run");
    import_node_fs.default.mkdirSync(target, { recursive: true });
    await import_electron.shell.openPath(target);
    return target;
  });
  import_electron.ipcMain.handle("pdd:get-app-info", async () => {
    return {
      version: import_electron.app.getVersion(),
      userData: getWorkspaceDir(),
      logPath: getLogPath(),
      isPackaged: import_electron.app.isPackaged
    };
  });
  import_electron.ipcMain.handle(
    "pdd:save-artifact",
    async (_evt, payload) => {
      const webOutDir = import_node_path.default.join(getWorkspaceDir(), "web_run");
      const kind = String(payload?.kind || "");
      const safeName = payload?.filename ? import_node_path.default.basename(String(payload.filename)) : "";
      let sourcePath = "";
      let defaultName = "export";
      if (kind === "pdf") {
        sourcePath = import_node_path.default.join(webOutDir, "PDD_Biological_Motion_Report.pdf");
        defaultName = "PDD_Biological_Motion_Report.pdf";
      } else if (kind === "pdf-fa") {
        sourcePath = import_node_path.default.join(webOutDir, "PDD_Biological_Motion_Report_fa.pdf");
        defaultName = "PDD_Biological_Motion_Report_fa.pdf";
      } else if (kind === "markdown") {
        sourcePath = import_node_path.default.join(webOutDir, "report.md");
        defaultName = "report.md";
      } else if (kind === "markdown-fa") {
        sourcePath = import_node_path.default.join(webOutDir, "report_fa.md");
        defaultName = "report_fa.md";
      } else if (kind === "html-fa") {
        sourcePath = import_node_path.default.join(webOutDir, "report_fa.html");
        defaultName = "report_fa.html";
      } else if (kind === "json") {
        sourcePath = import_node_path.default.join(webOutDir, "report.json");
        defaultName = "report.json";
      } else if (kind === "csv" && safeName) {
        sourcePath = safeName === "tracked_trajectories.csv" ? import_node_path.default.join(webOutDir, safeName) : import_node_path.default.join(webOutDir, "csv", safeName);
        defaultName = safeName;
      } else if (kind === "figure" && safeName) {
        sourcePath = import_node_path.default.join(webOutDir, "figures", safeName);
        defaultName = safeName;
      }
      if (!sourcePath || !sourcePath.startsWith(webOutDir) || !import_node_fs.default.existsSync(sourcePath)) {
        throw new Error("\u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC \u0645\u0648\u0631\u062F\u0646\u0638\u0631 \u0647\u0646\u0648\u0632 \u062A\u0648\u0644\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
      }
      const defaultSaveDir = import_electron.app.getPath("documents") || import_electron.app.getPath("desktop");
      const saveOpts = {
        title: "\u0630\u062E\u06CC\u0631\u0647 \u0641\u0627\u06CC\u0644 \u06AF\u0632\u0627\u0631\u0634",
        defaultPath: import_node_path.default.join(defaultSaveDir, defaultName)
      };
      const res = mainWindow ? await import_electron.dialog.showSaveDialog(mainWindow, saveOpts) : await import_electron.dialog.showSaveDialog(saveOpts);
      if (res.canceled || !res.filePath) {
        return { saved: false, canceled: true };
      }
      import_node_fs.default.copyFileSync(sourcePath, res.filePath);
      writeLog("INFO", `Saved artifact ${defaultName} -> ${res.filePath}`);
      return { saved: true, filePath: res.filePath };
    }
  );
  import_electron.ipcMain.handle(
    "pdd:study-action",
    async (_evt, payload) => {
      const action = String(payload?.action || "").trim();
      if (!/^[a-z0-9_]+$/.test(action)) {
        throw new Error("\u0639\u0645\u0644\u06CC\u0627\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      }
      const res = await requestBackendJson("POST", `/api/study/${action}`, {
        payload: payload?.payload || {},
        actorRole: payload?.actorRole || "researcher"
      });
      if (action === "export_bundle" && res?.files?.html_fa && import_node_fs.default.existsSync(res.files.html_fa)) {
        const fakeReport = { artifacts: { html_report_fa: res.files.html_fa, pdf_report_fa: res.files.pdf_fa } };
        if (!res.files.pdf_fa || !import_node_fs.default.existsSync(res.files.pdf_fa)) {
          await ensurePersianPdfRendered(fakeReport);
          const expected = import_node_path.default.join(import_node_path.default.dirname(res.files.html_fa), "PDD_Behavioral_Study_Report_fa.pdf");
          const rendered = import_node_path.default.join(import_node_path.default.dirname(res.files.html_fa), "PDD_Biological_Motion_Report_fa.pdf");
          if (import_node_fs.default.existsSync(rendered) && !import_node_fs.default.existsSync(expected)) {
            import_node_fs.default.renameSync(rendered, expected);
          }
          if (import_node_fs.default.existsSync(expected)) {
            res.files.pdf_fa = expected;
          }
        }
      }
      return res;
    }
  );
  import_electron.ipcMain.handle(
    "pdd:study-upload-stimulus",
    async (_evt, payload) => {
      return await requestBackendJson("POST", "/api/study/upload-stimulus", payload || {});
    }
  );
  import_electron.ipcMain.handle(
    "pdd:save-study-export",
    async (_evt, payload) => {
      const studyDir = import_node_path.default.join(getWorkspaceDir(), "research_study");
      const expDir = import_node_path.default.join(studyDir, "exports");
      const bkpDir = import_node_path.default.join(studyDir, "db_backups");
      const kind = String(payload?.kind || "");
      const safeName = payload?.filename ? import_node_path.default.basename(String(payload.filename)) : "";
      const map = {
        xlsx: [import_node_path.default.join(expDir, "PDD_Human_Behavioral_Study_Export.xlsx"), "PDD_Human_Behavioral_Study_Export.xlsx"],
        "raw-csv": [import_node_path.default.join(expDir, "study_raw_responses.csv"), "study_raw_responses.csv"],
        "cleaned-csv": [import_node_path.default.join(expDir, "study_cleaned_participant_summary.csv"), "study_cleaned_participant_summary.csv"],
        "stats-csv": [import_node_path.default.join(expDir, "study_question_statistics.csv"), "study_question_statistics.csv"],
        "pdf-fa": [import_node_path.default.join(expDir, "PDD_Behavioral_Study_Report_fa.pdf"), "PDD_Behavioral_Study_Report_fa.pdf"],
        "pdf-en": [import_node_path.default.join(expDir, "PDD_Behavioral_Study_Report_en.pdf"), "PDD_Behavioral_Study_Report_en.pdf"],
        "html-fa": [import_node_path.default.join(expDir, "PDD_Behavioral_Study_Report_fa.html"), "PDD_Behavioral_Study_Report_fa.html"]
      };
      let sourcePath = "";
      let defaultName = "study_export";
      if (kind in map) {
        [sourcePath, defaultName] = map[kind];
      } else if (kind === "figure" && safeName) {
        sourcePath = import_node_path.default.join(expDir, "figures", safeName);
        defaultName = safeName;
      } else if (kind === "backup" && safeName) {
        sourcePath = import_node_path.default.join(bkpDir, safeName);
        defaultName = safeName;
      }
      if (!sourcePath || !sourcePath.startsWith(studyDir) || !import_node_fs.default.existsSync(sourcePath)) {
        throw new Error("\u0641\u0627\u06CC\u0644 \u062E\u0631\u0648\u062C\u06CC \u0645\u0637\u0627\u0644\u0639\u0647 \u0647\u0646\u0648\u0632 \u062A\u0648\u0644\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
      }
      const defaultSaveDir = import_electron.app.getPath("documents") || import_electron.app.getPath("desktop");
      const saveOpts = {
        title: "\u0630\u062E\u06CC\u0631\u0647 \u062E\u0631\u0648\u062C\u06CC \u067E\u0698\u0648\u0647\u0634 \u0631\u0641\u062A\u0627\u0631\u06CC",
        defaultPath: import_node_path.default.join(defaultSaveDir, defaultName)
      };
      const res = mainWindow ? await import_electron.dialog.showSaveDialog(mainWindow, saveOpts) : await import_electron.dialog.showSaveDialog(saveOpts);
      if (res.canceled || !res.filePath) {
        return { saved: false, canceled: true };
      }
      import_node_fs.default.copyFileSync(sourcePath, res.filePath);
      return { saved: true, filePath: res.filePath };
    }
  );
}
function buildAppMenu() {
  const template = [
    {
      label: "\u0641\u0627\u06CC\u0644",
      submenu: [
        {
          label: "\u0628\u0627\u0632 \u06A9\u0631\u062F\u0646 \u067E\u0648\u0634\u0647 \u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627 \u0648 \u06AF\u0632\u0627\u0631\u0634\u200C\u0647\u0627",
          click: () => {
            const target = import_node_path.default.join(getWorkspaceDir(), "web_run");
            import_node_fs.default.mkdirSync(target, { recursive: true });
            void import_electron.shell.openPath(target);
          }
        },
        {
          label: "\u0628\u0627\u0632 \u06A9\u0631\u062F\u0646 \u067E\u0648\u0634\u0647 \u06AF\u0632\u0627\u0631\u0634 \u0631\u062E\u062F\u0627\u062F\u0647\u0627 (Logs)",
          click: () => {
            const target = import_node_path.default.join(getWorkspaceDir(), "logs");
            import_node_fs.default.mkdirSync(target, { recursive: true });
            void import_electron.shell.openPath(target);
          }
        },
        { type: "separator" },
        { label: "\u062E\u0631\u0648\u062C", role: "quit" }
      ]
    },
    {
      label: "\u0648\u06CC\u0631\u0627\u06CC\u0634",
      submenu: [
        { label: "\u06A9\u067E\u06CC", role: "copy" },
        { label: "\u0686\u0633\u0628\u0627\u0646\u062F\u0646", role: "paste" },
        { label: "\u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0645\u0647", role: "selectAll" }
      ]
    },
    {
      label: "\u0646\u0645\u0627\u06CC\u0634",
      submenu: [
        { label: "\u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0628\u0632\u0631\u06AF\u200C\u0646\u0645\u0627\u06CC\u06CC", role: "resetZoom" },
        { label: "\u0628\u0632\u0631\u06AF\u200C\u0646\u0645\u0627\u06CC\u06CC", role: "zoomIn" },
        { label: "\u06A9\u0648\u0686\u06A9\u200C\u0646\u0645\u0627\u06CC\u06CC", role: "zoomOut" },
        { type: "separator" },
        { label: "\u062A\u0645\u0627\u0645\u200C\u0635\u0641\u062D\u0647", role: "togglefullscreen" }
      ]
    },
    {
      label: "\u0631\u0627\u0647\u0646\u0645\u0627",
      submenu: [
        {
          label: "\u062F\u0631\u0628\u0627\u0631\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631",
          click: () => {
            const msgOpts = {
              type: "info",
              title: "\u062F\u0631\u0628\u0627\u0631\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631 \u067E\u0698\u0648\u0647\u0634 \u067E\u0627\u0631\u06A9\u06CC\u0646\u0633\u0648\u0646",
              message: "\u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632 \u0645\u062D\u0627\u0633\u0628\u0627\u062A\u06CC \u062D\u0631\u06A9\u062A \u0628\u06CC\u0648\u0644\u0648\u0698\u06CC\u06A9 \u062F\u0631 PDD",
              detail: "\u0646\u0633\u062E\u0647 \u062F\u0633\u06A9\u062A\u0627\u067E \u0648\u06CC\u0646\u062F\u0648\u0632\n\u062A\u062D\u0644\u06CC\u0644 \u0633\u06CC\u0646\u0645\u0627\u062A\u06CC\u06A9 \u0646\u0642\u0637\u0647\u200C\u0646\u0648\u0631\u0627\u0646\u06CC\u060C \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0645\u0634\u0627\u0647\u062F\u0647\u200C\u06AF\u0631\u0647\u0627\u06CC \u0633\u0627\u0644\u0645 \u0648 \u0641\u0631\u0636\u06CC PDD \u0648 \u062A\u0648\u0644\u06CC\u062F \u06AF\u0632\u0627\u0631\u0634 \u0641\u0627\u0631\u0633\u06CC \u0648 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC.\n\n\u062A\u0648\u062C\u0647 \u0639\u0644\u0645\u06CC: \u0646\u062A\u0627\u06CC\u062C \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0641\u0631\u0636\u06CC \u0647\u0633\u062A\u0646\u062F \u0648 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC \u0628\u0627\u0644\u06CC\u0646\u06CC \u0628\u06CC\u0645\u0627\u0631 \u0646\u06CC\u0633\u062A\u0646\u062F."
            };
            void (mainWindow ? import_electron.dialog.showMessageBox(mainWindow, msgOpts) : import_electron.dialog.showMessageBox(msgOpts));
          }
        }
      ]
    }
  ];
  import_electron.Menu.setApplicationMenu(import_electron.Menu.buildFromTemplate(template));
}
async function createMainWindow() {
  const preloadPath = import_node_path.default.join(__dirname, "preload.cjs");
  const distIndexPath = import_electron.app.isPackaged ? import_node_path.default.join(import_electron.app.getAppPath(), "dist", "index.html") : import_node_path.default.join(import_electron.app.getAppPath(), "dist", "index.html");
  mainWindow = new import_electron.BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: "\u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632 \u0645\u062D\u0627\u0633\u0628\u0627\u062A\u06CC \u062D\u0631\u06A9\u062A \u0628\u06CC\u0648\u0644\u0648\u0698\u06CC\u06A9 \u062F\u0631 PDD",
    icon: getIconPath(),
    autoHideMenuBar: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    const allowedPrefix = (0, import_node_url.pathToFileURL)(import_node_path.default.dirname(distIndexPath)).toString();
    if (!targetUrl.startsWith(allowedPrefix)) {
      event.preventDefault();
      writeLog("WARN", `Blocked navigation attempt to ${targetUrl}`);
    }
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  await mainWindow.loadFile(distIndexPath);
}
process.on("uncaughtException", (err) => {
  writeLog("ERROR", `Uncaught exception: ${err.stack || err.message}`);
});
process.on("unhandledRejection", (reason) => {
  writeLog("ERROR", `Unhandled rejection: ${String(reason)}`);
});
import_electron.app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});
import_electron.app.whenReady().then(async () => {
  writeLog("INFO", `Application starting (version=${import_electron.app.getVersion()}, packaged=${import_electron.app.isPackaged})`);
  registerArtifactProtocol();
  registerIpcHandlers();
  buildAppMenu();
  try {
    await startBackend();
  } catch (err) {
    writeLog("ERROR", `Backend startup failed: ${err?.message || String(err)}`);
    await import_electron.dialog.showMessageBox({
      type: "error",
      title: "\u062E\u0637\u0627 \u062F\u0631 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u0648\u062A\u0648\u0631 \u0645\u062D\u0627\u0633\u0628\u0627\u062A\u06CC",
      message: "\u0645\u0648\u062A\u0648\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u0639\u0644\u0645\u06CC \u067E\u0627\u06CC\u062A\u0648\u0646 \u0628\u0627 \u062E\u0637\u0627 \u0645\u0648\u0627\u062C\u0647 \u0634\u062F.",
      detail: `${err?.message || String(err)}

\u0641\u0627\u06CC\u0644 \u06AF\u0632\u0627\u0631\u0634 \u062E\u0637\u0627: ${getLogPath()}`
    });
  }
  await createMainWindow();
});
import_electron.app.on("before-quit", () => {
  stopBackendProcess();
});
import_electron.app.on("window-all-closed", () => {
  stopBackendProcess();
  if (process.platform !== "darwin") {
    import_electron.app.quit();
  }
});
