import express from 'express';
import { createServer as createViteServer } from 'vite';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 3000;
const WORKDIR = process.cwd();
const WEB_OUT_DIR = path.join(WORKDIR, 'outputs', 'web_run');
const UPLOAD_DIR = path.join(WORKDIR, 'outputs', 'uploads');

fs.mkdirSync(WEB_OUT_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function runPythonJson(script: string, payload: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', ['-c', script], {
      cwd: WORKDIR,
      env: { ...process.env, PYTHONPATH: WORKDIR },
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
        return reject(new Error(stderr.trim() || `Python exited with code ${code}`));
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
    if (!fs.existsSync(p)) return res.status(404).send('PDF not generated yet');
    res.download(p, 'PDD_Biological_Motion_Report.pdf');
  });

  app.get('/api/artifacts/pdf-fa', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'PDD_Biological_Motion_Report_fa.pdf');
    if (!fs.existsSync(p)) return res.status(404).send('Persian PDF not generated yet');
    res.download(p, 'PDD_Biological_Motion_Report_fa.pdf');
  });

  app.get('/api/artifacts/markdown', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report.md');
    if (!fs.existsSync(p)) return res.status(404).send('Markdown report not found');
    res.download(p, 'report.md');
  });

  app.get('/api/artifacts/markdown-fa', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report_fa.md');
    if (!fs.existsSync(p)) return res.status(404).send('Persian Markdown report not found');
    res.download(p, 'report_fa.md');
  });

  app.get('/api/artifacts/html-fa', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report_fa.html');
    if (!fs.existsSync(p)) return res.status(404).send('Persian HTML report not found');
    res.download(p, 'report_fa.html');
  });

  app.get('/api/artifacts/json', (_req, res) => {
    const p = path.join(WEB_OUT_DIR, 'report.json');
    if (!fs.existsSync(p)) return res.status(404).send('JSON report not found');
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
    const map: Record<string, [string, string]> = {
      xlsx: [path.join(STUDY_EXPORT_DIR, 'PDD_Human_Behavioral_Study_Export.xlsx'), 'PDD_Human_Behavioral_Study_Export.xlsx'],
      'raw-csv': [path.join(STUDY_EXPORT_DIR, 'study_raw_responses.csv'), 'study_raw_responses.csv'],
      'cleaned-csv': [path.join(STUDY_EXPORT_DIR, 'study_cleaned_participant_summary.csv'), 'study_cleaned_participant_summary.csv'],
      'stats-csv': [path.join(STUDY_EXPORT_DIR, 'study_question_statistics.csv'), 'study_question_statistics.csv'],
      'pdf-fa': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_fa.pdf'), 'PDD_Behavioral_Study_Report_fa.pdf'],
      'pdf-en': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_en.pdf'), 'PDD_Behavioral_Study_Report_en.pdf'],
      'html-fa': [path.join(STUDY_EXPORT_DIR, 'PDD_Behavioral_Study_Report_fa.html'), 'PDD_Behavioral_Study_Report_fa.html'],
    };
    const hit = map[kind];
    if (!hit) return res.status(404).send('Unknown export kind');
    const [filePath, dlName] = hit;
    if (!filePath.startsWith(STUDY_EXPORT_DIR) || !fs.existsSync(filePath)) {
      return res.status(404).send('Study export file not generated yet');
    }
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
