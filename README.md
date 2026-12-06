# PDD Biological Motion Computational Simulator

A reproducible computational neuroscience and computer-vision prototype for analyzing point-light biological motion stimuli, simulating parameterized Healthy and hypothetical PDD perceptual observers, and generating structured Q1–Q9 research reports.

## Scientific Integrity & Scope

This application strictly separates four categories in every view, table, figure, and report:
1. **Stimulus Properties**: Objective computer-vision tracking quality and physical kinematics computed from the input video or coordinate CSV. Tracking quality (identity switches, missing frames) is a computer-vision metric and is never interpreted as a human perceptual deficit.
2. **Computational Observer Parameters**: Model parameters (`sensory_noise`, `motion_sensitivity`, `temporal_integration`, `spatial_integration`, `attention`, `decision_uncertainty`). Healthy baseline parameters and PDD presets (`mild`, `moderate`, `strong`) are **hypothetical assumed computational settings, not clinical facts**. Users may also import empirical parameters from JSON/CSV.
3. **Model Predictions**: Simulated behavioral outcomes (`accuracy`, `hit_rate`, `false_alarm_rate`, `d_prime`, `criterion`, Bayesian posteriors, psychometric thresholds). All PDD outputs are explicitly labeled **`HYPOTHETICAL SIMULATION - NOT PATIENT DATA`** unless real behavioral data are imported and calibrated separately.
4. **Real Behavioral Data**: Optionally imported human measurements, displayed separately and never fabricated.

## Project Structure

- `main.py` — Unified CLI (`python main.py answer ...`) and Streamlit GUI (`streamlit run main.py`) entry point
- `config/defaults.py` — Reproducible seeds, tracking settings, Healthy baseline & hypothetical PDD presets
- `data/schemas.py` — Typed dataclasses enforcing separation of stimulus, parameter, prediction, and empirical data
- `sample_data/` — Built-in 13-point synthetic biological motion walker generator (`walker_13pt.mp4` + `walker_13pt_ground_truth.csv`)
- `preprocessing/` — Video frame loader (MP4/AVI/MOV), manual CSV loader, blob detection, Hungarian tracking
- `stimuli/manipulations.py` — Immutable, seed-reproducible stimulus transformations (`spatial_scramble`, `temporal_scramble`, `spatial_noise`, `temporal_noise`, `point_removal`, `speed_change`, `duration_manipulation`)
- `models/observer.py` — Shared `BiologicalMotionObserver` cue-pooling architecture and JSON/CSV parameter import
- `analysis/` — Kinematics, SDT & log-space Bayesian decisions, psychometric fitting, bootstrap CIs, sensitivity analysis, declarative Q1–Q9 registry (`questions.py`), pipeline, and PDF/CSV/MD/JSON export
- `visualization/plots.py` — Matplotlib publication figures (`fig1`–`fig6`)
- `interface/app.py` — 9-page Streamlit application
- `server.ts` & `src/` — Web workbench on port 3000 calling the Python simulation backend
- `tests/` — Pytest validation suite

## Installation

```bash
pip install -r requirements.txt
```

## Usage

### 1. Command-Line Answer Report (No GUI)
```bash
python main.py answer --video sample_data/walker_13pt.mp4 --out outputs/
```
Optional flags: `--csv path/to/coords.csv`, `--preset mild|moderate|strong`, `--pdd-params path/to/params.json`, `--trials 200`, `--task 2afc|yes_no`, `--seed 42`.

Outputs in `outputs/`:
- `PDD_Biological_Motion_Report.pdf` (multi-page PDF Answer Report for Q1–Q9)
- `report.json` & `report.md`
- `tracked_trajectories.csv` & `csv/*.csv`
- `figures/fig1_*.png` through `fig6_*.png`

### 2. Streamlit Interactive Interface (9 Pages)
```bash
streamlit run main.py
```

### 3. Web Workbench (Port 3000)
```bash
npm run dev
```

### 4. Run Test Suite
```bash
pytest -v tests/
```

## Modeling Assumptions (Documented in Q9)
- Independent trial-by-trial Gaussian sensory encoding noise and late scalar decision noise.
- Weighted integration of canonical spatial configuration (2D occupancy, nearest-neighbor bone rigidity, pairwise distance quantiles), temporal periodicity/smoothness, and local motion energy.
- Equal signal/noise prior (`0.5`) for Bayesian posterior odds and Hautus log-linear correction for extreme SDT hit/false-alarm rates.
- Stimulus manipulations measure sensitivity to external perturbations and must not be equated with clinical disease mechanisms.
