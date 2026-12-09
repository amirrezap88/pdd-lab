import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertGeminiKeyConfigured,
  formatGeminiApiError,
  generateQ1ResponsesViaGemini,
  getGeminiConfigurationSummary,
} from './serverGemini';

const PORT = 3000;
const WORKDIR = process.cwd();
const WEB_OUT_DIR = path.join(WORKDIR, 'outputs', 'web_run');
const UPLOAD_DIR = path.join(WORKDIR, 'outputs', 'uploads');
const PYLIBS_DIR = path.join(WORKDIR, '.pylibs');

fs.mkdirSync(WEB_OUT_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function resolvePythonBin(): string {
  const candidates = [
    path.join(WORKDIR, '.venv', 'bin', 'python3'),
    path.join(WORKDIR, '.venv', 'Scripts', 'python.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function buildPythonPath(): string {
  const parts = [WORKDIR];
  if (fs.existsSync(PYLIBS_DIR)) {
    parts.push(PYLIBS_DIR);
  }
  if (process.env.PYTHONPATH) {
    parts.push(process.env.PYTHONPATH);
  }
  return parts.join(path.delimiter);
}

function extractPythonErrorMessage(stderr: string, code: number | null): string {
  const trimmed = stderr.trim();
  if (!trimmed) return `Python exited with code ${code}`;
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lastLine = lines[lines.length - 1] || trimmed;
  // Strip common Python exception prefixes so user-facing alerts stay clean & readable
  return lastLine.replace(/^(?:[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception)):\s*/, '') || lastLine;
}

function runPythonJson(script: string, payload: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const pyBin = resolvePythonBin();
    const proc = spawn(pyBin, ['-c', script], {
      cwd: WORKDIR,
      env: { ...process.env, PYTHONPATH: buildPythonPath(), MPLBACKEND: 'Agg' },
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code !== 0) {
        if (stderr.trim()) {
          console.error('[python stderr]', stderr.trim());
        }
        return reject(new Error(extractPythonErrorMessage(stderr, code)));
      }
      try {
        const lines = stdout.trim().split('\n');
        const lastLine = lines[lines.length - 1];
        resolve(JSON.parse(lastLine));
      } catch (err) {
        reject(new Error(`Failed to parse Python output: ${String(err)}\n${stdout}\n${stderr}`));
      }
    });

    proc.stdin.write(JSON.stringify(payload ?? {}));
    proc.stdin.end();
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  const findDropInFont = (prefixes: string[], exts: string[]) => {
    const dirs = [path.join(WORKDIR, 'public', 'fonts'), path.join(WORKDIR, 'resources', 'fonts')];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      const files = fs.readdirSync(dir);
      for (const f of files) {
        const lower = f.toLowerCase();
        if (prefixes.some((p) => lower.startsWith(p)) && exts.some((e) => lower.endsWith(e))) {
          return { dir, filename: f, ext: path.extname(f).toLowerCase() };
        }
      }
    }
    return null;
  };

  app.get('/fonts/doran.css', (_req, res) => {
    res.setHeader('Content-Type', 'text/css; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const dirs = [path.join(WORKDIR, 'public', 'fonts'), path.join(WORKDIR, 'resources', 'fonts')];
    const rules: string[] = [];
    const seen = new Set<string>();
    const weightMap: Array<[RegExp, number]> = [
      [/extrabold|black|heavy/i, 800],
      [/bold/i, 700],
      [/semibold|demibold/i, 600],
      [/medium/i, 500],
      [/light/i, 300],
      [/regular|normal/i, 400],
    ];
    const fmtMap: Record<string, string> = {
      '.woff2': 'woff2',
      '.woff': 'woff',
      '.ttf': 'truetype',
      '.otf': 'opentype',
    };
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const fname of fs.readdirSync(dir)) {
        const lower = fname.toLowerCase();
        const ext = path.extname(lower);
        if (!lower.includes('doran') || !(ext in fmtMap)) continue;
        let weight = 400;
        for (const [rx, w] of weightMap) {
          if (rx.test(lower)) {
            weight = w;
            break;
          }
        }
        const key = `${weight}:${ext}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const urlBase = dir.includes(`${path.sep}resources${path.sep}`) ? '/resources-fonts' : '/fonts';
        rules.push(
          `@font-face { font-family: 'Doran'; font-weight: ${weight}; font-style: normal; font-display: swap; src: url('${urlBase}/${encodeURIComponent(fname)}') format('${fmtMap[ext]}'); }`
        );
      }
    }
    res.send(
      rules.length > 0
        ? rules.join('\n')
        : '/* No local Doran font files found yet; system Doran (if installed) or Vazirmatn fallback active. */'
    );
  });

  app.use('/resources-fonts', express.static(path.join(WORKDIR, 'resources', 'fonts')));

  app.get('/api/fonts-status', (_req, res) => {
    const doranHit = findDropInFont(['doran'], ['.woff2', '.woff', '.ttf', '.otf']);
    const bnazHit = findDropInFont(['bnazanin', 'b-nazanin', 'b_nazanin', 'nazanin'], ['.ttf', '.otf']);
    res.json({
      doran_installed_file: doranHit ? doranHit.filename : null,
      bnazanin_installed_file: bnazHit ? bnazHit.filename : null,
      vazirmatn_ready: fs.existsSync(path.join(WORKDIR, 'resources', 'fonts', 'Vazirmatn-Regular.ttf')),
    });
  });

  app.get('/api/health', async (_req, res) => {
    try {
      const check = await runPythonJson(
        `import json, numpy, cv2; print(json.dumps({"ok": True, "numpy": numpy.__version__, "cv2": cv2.__version__}))`,
        {}
      );
      res.json({
        ...check,
        python: resolvePythonBin(),
        pylibs_active: fs.existsSync(PYLIBS_DIR),
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/defaults', async (_req, res) => {
    try {
      const data = await runPythonJson(
        `
import json
from config.defaults import presets_as_dict, MANIPULATION_CONDITIONS, DEFAULT_SEED, DEFAULT_N_TRIALS, DEFAULT_TASK_MODE
out = presets_as_dict()
out["manipulations"] = MANIPULATION_CONDITIONS
out["defaults"] = {"seed": DEFAULT_SEED, "n_trials": DEFAULT_N_TRIALS, "task_mode": DEFAULT_TASK_MODE}
print(json.dumps(out))
`,
        {}
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/preview-input', async (req, res) => {
    try {
      const inputPath = String(req.body?.inputPath || 'sample_data/walker_13pt.mp4');
      const resolved = path.resolve(WORKDIR, inputPath);
      if (!resolved.startsWith(WORKDIR) || !fs.existsSync(resolved)) {
        return res.status(400).json({ error: 'Input file not found inside workspace.' });
      }
      const data = await runPythonJson(
        `
import json, sys
from analysis.pipeline import load_input_trajectories
from analysis.kinematics import compute_kinematics
req = json.load(sys.stdin)
traj, qual, label = load_input_trajectories(req["inputPath"])
props, details = compute_kinematics(traj, fps=qual.fps)
print(json.dumps({
  "input_path": req["inputPath"],
  "source_label": label,
  "tracking_quality": qual.to_dict(),
  "stimulus_properties": props.to_dict(),
  "trajectories_preview": details["clean_trajectories"].round(2).tolist(),
  "kinematics_series": {
    "speed_per_frame": details["speed_per_frame"].round(2).tolist(),
    "accel_per_frame": details["accel_per_frame"].round(2).tolist(),
    "freqs_hz": details["freqs_hz"][details["freqs_hz"] <= 6.0].round(3).tolist(),
    "power_spectrum": details["power_spectrum"][details["freqs_hz"] <= 6.0].round(3).tolist(),
  }
}))
`,
        { inputPath: path.relative(WORKDIR, resolved) }
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/upload', async (req, res) => {
    try {
      const { filename, base64 } = req.body || {};
      if (!filename || !base64) {
        return res.status(400).json({ error: 'Missing filename or file content.' });
      }
      const safeName = path.basename(String(filename)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const ext = path.extname(safeName).toLowerCase();
      if (!['.mp4', '.avi', '.mov', '.mkv', '.csv'].includes(ext)) {
        return res.status(400).json({ error: `Unsupported file type: ${ext}` });
      }
      const dest = path.join(UPLOAD_DIR, `${Date.now()}_${safeName}`);
      fs.writeFileSync(dest, Buffer.from(String(base64), 'base64'));
      const relPath = path.relative(WORKDIR, dest);

      const data = await runPythonJson(
        `
import json, sys
from analysis.pipeline import load_input_trajectories
from analysis.kinematics import compute_kinematics
req = json.load(sys.stdin)
traj, qual, label = load_input_trajectories(req["inputPath"])
props, details = compute_kinematics(traj, fps=qual.fps)
print(json.dumps({
  "input_path": req["inputPath"],
  "source_label": label,
  "tracking_quality": qual.to_dict(),
  "stimulus_properties": props.to_dict(),
  "trajectories_preview": details["clean_trajectories"].round(2).tolist(),
  "kinematics_series": {
    "speed_per_frame": details["speed_per_frame"].round(2).tolist(),
    "accel_per_frame": details["accel_per_frame"].round(2).tolist(),
    "freqs_hz": details["freqs_hz"][details["freqs_hz"] <= 6.0].round(3).tolist(),
    "power_spectrum": details["power_spectrum"][details["freqs_hz"] <= 6.0].round(3).tolist(),
  }
}))
`,
        { inputPath: relPath }
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/parse-observer-params', async (req, res) => {
    try {
      const { filename, content } = req.body || {};
      if (!filename || !content) {
        return res.status(400).json({ error: 'Missing filename or content.' });
      }
      const safeName = path.basename(String(filename)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const dest = path.join(UPLOAD_DIR, `obs_${Date.now()}_${safeName}`);
      fs.writeFileSync(dest, String(content), 'utf-8');
      const data = await runPythonJson(
        `
import json, sys
from models.observer import load_observer_params_from_file
req = json.load(sys.stdin)
p = load_observer_params_from_file(req["path"])
print(json.dumps(p.to_dict()))
`,
        { path: path.relative(WORKDIR, dest) }
      );
      res.json(data);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/manipulate', async (req, res) => {
    try {
      const { inputPath, manipulationId, params, seed } = req.body || {};
      const rel = String(inputPath || 'sample_data/walker_13pt.mp4');
      const resolved = path.resolve(WORKDIR, rel);
      if (!resolved.startsWith(WORKDIR) || !fs.existsSync(resolved)) {
        return res.status(400).json({ error: 'Invalid inputPath.' });
      }
      const data = await runPythonJson(
        `
import json, sys
from analysis.pipeline import load_input_trajectories
from analysis.kinematics import compute_kinematics
from stimuli.manipulations import apply_manipulation
req = json.load(sys.stdin)
traj, qual, _ = load_input_trajectories(req["inputPath"])
cid = req.get("manipulationId", "original")
manip_id = "duration_manipulation" if cid in ("short_duration", "long_duration") else cid
m_traj, m_fps = apply_manipulation(traj, manip_id, req.get("params") or {}, fps=qual.fps, seed=int(req.get("seed", 42)))
m_props, m_details = compute_kinematics(m_traj, fps=m_fps)
print(json.dumps({
  "manipulation_id": cid,
  "fps": m_fps,
  "stimulus_properties": m_props.to_dict(),
  "trajectories_preview": m_details["clean_trajectories"].round(2).tolist(),
}))
`,
        { inputPath: path.relative(WORKDIR, resolved), manipulationId, params, seed: seed ?? 42 }
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/run', async (req, res) => {
    try {
      const body = req.body || {};
      const inputPath = String(body.inputPath || 'sample_data/walker_13pt.mp4');
      const resolved = path.resolve(WORKDIR, inputPath);
      if (!resolved.startsWith(WORKDIR) || !fs.existsSync(resolved)) {
        return res.status(400).json({ error: 'Input file not found inside workspace.' });
      }
      const data = await runPythonJson(
        `
import json, sys
from analysis.pipeline import run_full_pipeline
from data.schemas import ObserverParameters, RealBehavioralData
req = json.load(sys.stdin)
h_raw = req.get("healthyParams")
p_raw = req.get("pddParams")
h_obj = ObserverParameters(**h_raw) if h_raw else None
p_obj = ObserverParameters(**p_raw) if p_raw else None
real_list = [RealBehavioralData(**r) for r in (req.get("realBehavioralData") or [])]
report = run_full_pipeline(
  input_path=req["inputPath"],
  output_dir=req["outputDir"],
  healthy_params=h_obj,
  pdd_params=p_obj,
  pdd_preset=req.get("pddPreset", "moderate"),
  n_trials=int(req.get("nTrials", 200)),
  task_mode=str(req.get("taskMode", "2afc")),
  seed=int(req.get("seed", 42)),
  real_behavioral_data=real_list,
)
print(json.dumps(report, default=str))
`,
        {
          inputPath: path.relative(WORKDIR, resolved),
          outputDir: path.relative(WORKDIR, WEB_OUT_DIR),
          healthyParams: body.healthyParams || null,
          pddParams: body.pddParams || null,
          pddPreset: body.pddPreset || 'moderate',
          nTrials: body.nTrials ?? 200,
          taskMode: body.taskMode ?? '2afc',
          seed: body.seed ?? 42,
          realBehavioralData: body.realBehavioralData || [],
        }
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/artifacts/figure/:name', (req, res) => {
    const safe = path.basename(req.params.name);
    const p = path.join(WEB_OUT_DIR, 'figures', safe);
    if (!fs.existsSync(p)) return res.status(404).send('Figure not found');
    res.sendFile(p);
  });

  app.get('/api/artifacts/csv/:name', (req, res) => {
    const safe = path.basename(req.params.name);
    const p = safe === 'tracked_trajectories.csv' ? path.join(WEB_OUT_DIR, safe) : path.join(WEB_OUT_DIR, 'csv', safe);
    if (!fs.existsSync(p)) return res.status(404).send('CSV not found');
    res.download(p, safe);
  });

  app.get('/api/artifacts/pdf', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'PDD_Biological_Motion_Report.pdf');
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'گزارش PDF انگلیسی هنوز تولید نشده است.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.download(p, 'PDD_Biological_Motion_Report.pdf');
  });

  app.get('/api/artifacts/pdf-fa', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'PDD_Biological_Motion_Report_fa.pdf');
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'گزارش PDF فارسی هنوز تولید نشده است.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.download(p, 'PDD_Biological_Motion_Report_fa.pdf');
  });

  app.get('/api/artifacts/markdown', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report.md');
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'فایل Markdown هنوز تولید نشده است.' });
    res.setHeader('Cache-Control', 'no-store');
    res.download(p, 'report.md');
  });

  app.get('/api/artifacts/markdown-fa', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report_fa.md');
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'فایل Markdown فارسی هنوز تولید نشده است.' });
    res.setHeader('Cache-Control', 'no-store');
    res.download(p, 'report_fa.md');
  });

  app.get('/api/artifacts/html-fa', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report_fa.html');
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'فایل HTML فارسی هنوز تولید نشده است.' });
    res.setHeader('Cache-Control', 'no-store');
    res.download(p, 'report_fa.html');
  });

  app.get('/api/artifacts/json', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report.json');
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'فایل JSON هنوز تولید نشده است.' });
    res.setHeader('Cache-Control', 'no-store');
    res.download(p, 'report.json');
  });

  // ===== Human Behavioral Experiment & Clinical Research Study Routes =====
  const STUDY_ROOT = path.join(WORKDIR, 'outputs', 'research_study');
  const STUDY_STIM_DIR = path.join(STUDY_ROOT, 'stimuli_library');
  const STUDY_EXPORT_DIR = path.join(STUDY_ROOT, 'exports');
  const STUDY_BACKUP_DIR = path.join(STUDY_ROOT, 'db_backups');

  app.post('/api/study/upload-stimulus', async (req, res) => {
    try {
      const { filename, base64, metadata, actorRole } = req.body || {};
      if (!filename || !base64) {
        return res.status(400).json({ error: 'Missing filename or base64 content.' });
      }
      const safeName = path.basename(String(filename)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const ext = path.extname(safeName).toLowerCase();
      if (!['.mp4', '.avi', '.mov', '.mkv', '.csv'].includes(ext)) {
        return res.status(400).json({ error: `Unsupported file type: ${ext}` });
      }
      const dest = path.join(UPLOAD_DIR, `study_${Date.now()}_${safeName}`);
      fs.writeFileSync(dest, Buffer.from(String(base64), 'base64'));
      const data = await runPythonJson(
        `
import json, sys
from study_core.api_dispatch import dispatch_study_action
req = json.load(sys.stdin)
meta = dict(req.get("metadata") or {})
meta["file_path"] = req["file_path"]
out = dispatch_study_action("stimulus_import", meta, actor_role=req.get("actor_role", "researcher"))
print(json.dumps(out, default=str))
`,
        {
          file_path: dest,
          metadata: metadata || {},
          actor_role: String(req.headers['x-actor-role'] || actorRole || 'researcher'),
        }
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/study/ai-status', (_req, res) => {
    const cfg = getGeminiConfigurationSummary();
    res.json({
      ok: true,
      key_configured: cfg.keyConfigured,
      model: cfg.model,
      note_fa: cfg.keyConfigured
        ? 'کلید API تنظیم شده است؛ در صورت فعال بودن دسترسی بین‌الملل (VPN) مدل Gemini پاسخ تشریحی سوال اول را تولید می‌کند.'
        : 'کلید Gemini API تنظیم نشده است؛ تمام بخش‌های نرم‌افزار و تولید آفلاین سوال اول بدون نیاز به فیلترشکن آماده کار هستند.',
    });
  });

  app.post('/api/study/ai-generate-q1', async (req, res) => {
    try {
      assertGeminiKeyConfigured();
      const body = req.body || {};
      const actorRole = String(req.headers['x-actor-role'] || body.actorRole || 'researcher');
      const participantId = body.participantId ? String(body.participantId) : undefined;
      const includeSynthetic = body.includeSynthetic !== undefined ? Boolean(body.includeSynthetic) : true;
      const includePractice = body.includePractice !== undefined ? Boolean(body.includePractice) : true;

      const contexts = await runPythonJson(
        `
import json, sys
from study_core.api_dispatch import dispatch_study_action
req = json.load(sys.stdin)
out = dispatch_study_action("q1_collect_contexts", req.get("payload") or {}, actor_role=req.get("actor_role", "researcher"))
print(json.dumps(out, default=str))
`,
        {
          payload: {
            participant_id: participantId || null,
            include_synthetic: includeSynthetic,
            include_practice: includePractice,
          },
          actor_role: actorRole,
        }
      );

      if (!contexts.participants || contexts.participants.length === 0) {
        return res.json({
          ok: false,
          vpn_required: false,
          code: 'NO_PARTICIPANTS',
          message: 'هنوز هیچ آزمونی برای تولید پاسخ تشریحی ثبت نشده است؛ ابتدا کوهورت یا آزمون شرکت‌کننده را بسازید.',
        });
      }

      const generated = await generateQ1ResponsesViaGemini(contexts.participants);
      const applied = await runPythonJson(
        `
import json, sys
from study_core.api_dispatch import dispatch_study_action
req = json.load(sys.stdin)
out = dispatch_study_action("q1_apply_ai_texts", req.get("payload") or {}, actor_role=req.get("actor_role", "researcher"))
print(json.dumps(out, default=str))
`,
        {
          payload: {
            items: generated.items,
            model_name: generated.model,
          },
          actor_role: actorRole,
        }
      );

      res.json({
        ok: true,
        model: generated.model,
        participant_count: generated.participantCount,
        updated_count: applied.updated_count,
        samples: applied.samples || [],
      });
    } catch (err: any) {
      const formatted = formatGeminiApiError(err);
      res.json({
        ok: false,
        vpn_required: formatted.vpnRequired,
        code: formatted.code,
        message: formatted.message,
      });
    }
  });

  app.post('/api/study/:action', async (req, res) => {
    try {
      const action = String(req.params.action || '').trim();
      if (!/^[a-z0-9_]+$/.test(action)) {
        return res.status(400).json({ error: 'Invalid study action.' });
      }
      const actorRole = String(req.headers['x-actor-role'] || req.body?.actorRole || 'researcher');
      const payload = req.body?.payload ?? req.body ?? {};

      const data = await runPythonJson(
        `
import json, sys
from study_core.api_dispatch import dispatch_study_action
req = json.load(sys.stdin)
out = dispatch_study_action(req["action"], req.get("payload") or {}, actor_role=req.get("actor_role", "researcher"))
print(json.dumps(out, default=str))
`,
        { action, payload, actor_role: actorRole }
      );

      res.json(data);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/study/video/:stimulusId', (req, res) => {
    const sid = path.basename(String(req.params.stimulusId || '')).replace(/[^a-zA-Z0-9_-]/g, '_');
    const mp4 = path.join(STUDY_STIM_DIR, sid, `${sid}.mp4`);
    if (!mp4.startsWith(STUDY_STIM_DIR) || !fs.existsSync(mp4)) {
      return res.status(404).send('Stimulus video not found');
    }
    res.sendFile(mp4);
  });

  app.get('/api/study/export/:kind', (req, res) => {
    const kind = String(req.params.kind || '');
    const map: Record<string, [string, string, string]> = {
      xlsx: [
        path.join(STUDY_EXPORT_DIR, 'PDD_Human_Behavioral_Study_Export.xlsx'),
        'PDD_Human_Behavioral_Study_Export.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
      'raw-csv': [path.join(STUDY_EXPORT_DIR, 'study_raw_responses.csv'), 'study_raw_responses.csv', 'text/csv; charset=utf-8'],
      'cleaned-csv': [
        path.join(STUDY_EXPORT_DIR, 'study_cleaned_participant_summary.csv'),
        'study_cleaned_participant_summary.csv',
        'text/csv; charset=utf-8',
      ],
      'stats-csv': [
        path.join(STUDY_EXPORT_DIR, 'study_question_statistics.csv'),
        'study_question_statistics.csv',
        'text/csv; charset=utf-8',
      ],
      'pdf-fa': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_fa.pdf'), 'PDD_Behavioral_Study_Report_fa.pdf', 'application/pdf'],
      'pdf-en': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_en.pdf'), 'PDD_Behavioral_Study_Report_en.pdf', 'application/pdf'],
      'html-fa': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_fa.html'), 'PDD_Behavioral_Study_Report_fa.html', 'text/html; charset=utf-8'],
      'html-en': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_en.html'), 'PDD_Behavioral_Study_Report_en.html', 'text/html; charset=utf-8'],
      'md-fa': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_fa.md'), 'PDD_Behavioral_Study_Report_fa.md', 'text/markdown; charset=utf-8'],
      'md-en': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_en.md'), 'PDD_Behavioral_Study_Report_en.md', 'text/markdown; charset=utf-8'],
    };
    const hit = map[kind];
    if (!hit) return res.status(404).json({ error: 'نوع فایل درخواستی معتبر نیست.' });
    const [filePath, dlName, mime] = hit;
    if (!filePath.startsWith(STUDY_EXPORT_DIR) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'فایل خروجی هنوز تولید نشده است؛ لطفاً ابتدا بسته خروجی را بسازید.' });
    }
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'no-store');
    res.download(filePath, dlName);
  });

  app.get('/api/study/figure/:name', (req, res) => {
    const safe = path.basename(String(req.params.name || ''));
    const p = path.join(STUDY_EXPORT_DIR, 'figures', safe);
    if (!p.startsWith(STUDY_EXPORT_DIR) || !fs.existsSync(p)) {
      return res.status(404).send('Study figure not found');
    }
    res.sendFile(p);
  });

  app.get('/api/study/backup/:name', (req, res) => {
    const safe = path.basename(String(req.params.name || ''));
    const p = path.join(STUDY_BACKUP_DIR, safe);
    if (!p.startsWith(STUDY_BACKUP_DIR) || !fs.existsSync(p)) {
      return res.status(404).send('Backup not found');
    }
    res.download(p, safe);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(WORKDIR, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(WORKDIR, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer();
