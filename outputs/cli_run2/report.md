# PDD Biological Motion Computational Simulator — Answer Report

- **Seed**: `42` | **Trials/Condition**: `200` | **Task**: `2AFC`
- **Healthy Observer**: `Healthy Observer` (`baseline_healthy`)
- **PDD Observer**: `PDD (Hypothetical Moderate)` (`hypothetical_preset` — HYPOTHETICAL SIMULATION - ASSUMED PARAMETERS, NOT CLINICAL FACTS.)

> **Scientific Integrity Notice**: Unless empirical behavioral measurements are imported, all PDD observer outputs are **HYPOTHETICAL SIMULATION — NOT PATIENT DATA**.

## Q1. Point-Light Display Validity & Computer-Vision Tracking Quality
*Category: `stimulus_cv`*

Based on computer-vision preprocessing of the video input (90 frames at 30.0 fps, 480x480 px), this stimulus is classified as a valid point-light display with an average of 11.90 points detected per frame and 13 persistent point trajectories tracked. Tracking quality shows 0 estimated identity switches, 143 missing observations (12.22% missing rate), and 92.7% mean track completeness. Important: tracking quality is strictly a computer-vision measurement and does not represent a human perceptual deficit.

| metric | value |
| --- | --- |
| Source Type | video |
| Valid Point-Light Display | Yes |
| Frames / FPS | 90 frames @ 30.0 fps |
| Mean Detected Points / Frame | 11.90 |
| Tracked Persistent Trajectories | 13 |
| Estimated Identity Switches | 0 |
| Missing Frame Observations | 143 (12.22%) |
| Mean Track Completeness | 92.7% |

Figure: `fig1_trajectories_kinematics.png`

## Q2. Stimulus Kinematic & Spatiotemporal Properties
*Category: `stimulus_kinematics`*

Across 2.97 s (13 points), the stimulus exhibits a mean point speed of 104.94 px/s (SD = 89.40, max = 533.25 px/s) and mean acceleration magnitude of 1082.74 px/s^2. Mean inter-point distance is 98.81 px (coefficient of variation = 0.171). Inter-point speed cross-correlation averages 0.330 (lagged peak = 0.405), temporal coordination index is 0.641, motion coherence is 0.701, and dominant gait periodicity peaks at 1.00 Hz (periodicity strength = 0.887).

| metric | value |
| --- | --- |
| Mean Speed (px/s) | 104.94 +/- 89.40 |
| Max Speed (px/s) | 533.25 |
| Mean Acceleration (px/s^2) | 1082.74 +/- 944.40 |
| Mean Joint Distance (px) | 98.81 (CV=0.171) |
| Mean / Peak Cross-Correlation | 0.330 / 0.405 |
| Temporal Coordination Index | 0.641 |
| Motion Coherence | 0.701 |
| Dominant Gait Frequency (Hz) | 1.00 (strength=0.887) |

Figure: `fig2_cross_corr_periodicity.png`

## Q3. Healthy Computational Observer Performance
*Category: `model_prediction`*

In the 2AFC biological-vs-scrambled detection task (200 trials on the intact stimulus), the Healthy computational observer achieves 98.5% accuracy, with a hit rate of 99.0%, false-alarm rate of 2.0%, sensitivity d-prime of 3.097, and decision criterion c = -0.136 (mean Bayesian posterior P(biological|DV) = 0.910 on intact vs 0.060 on spatially scrambled noise).

| metric | value |
| --- | --- |
| Accuracy | 0.985 (98.5%) |
| Hit Rate | 0.990 |
| False-Alarm Rate | 0.020 |
| d-prime | 3.097 |
| Criterion (c) | -0.136 |
| Mean Posterior P(bio|Signal / Noise) | 0.910 / 0.060 |

Figure: `fig3_observer_sdt_comparison.png`

## Q4. PDD Computational Observer Performance (Hypothetical Simulation)
*Category: `model_prediction`*

[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] On the same 2AFC task (200 trials, observer 'PDD (Hypothetical Moderate)'), the PDD computational observer achieves 80.5% accuracy, hit rate 82.0%, false-alarm rate 21.0%, d-prime = 1.217, and criterion c = -0.054 (mean Bayesian posterior 0.652 on signal vs 0.353 on noise).

| metric | value |
| --- | --- |
| Simulation Status | HYPOTHETICAL SIMULATION - NOT PATIENT DATA |
| Accuracy | 0.805 (80.5%) |
| Hit Rate | 0.820 |
| False-Alarm Rate | 0.210 |
| d-prime | 1.217 |
| Criterion (c) | -0.054 |
| Mean Posterior P(bio|Signal / Noise) | 0.652 / 0.353 |

Figure: `fig3_observer_sdt_comparison.png`

## Q5. Observer Difference, Bootstrap 95% CIs & Effect Size
*Category: `model_prediction`*

Comparing Healthy minus PDD on the intact stimulus (1000 bootstrap resamples), the accuracy difference is +0.180 (95% CI [+0.125, +0.240]) and the d-prime difference is +1.880 (95% CI [+1.310, +2.483]), with standardized trial-level effect size Cohen's d = +1.410. This simulated difference is in the direction of the hypothesis that 'PDD reduces biological motion perception'. Explicit caveat: because the PDD observer parameters are assumed hypothetical values, this result demonstrates internal model consistency with those assumptions and is NOT empirical evidence about real patients.

| metric | value |
| --- | --- |
| Healthy Accuracy (95% CI) | 0.985 [0.965, 1.000] |
| PDD Accuracy (95% CI) [Hypothetical] | 0.805 [0.750, 0.855] |
| Accuracy Difference (Healthy - PDD) | +0.180 (95% CI [+0.125, +0.240]) |
| Healthy d-prime (95% CI) | 3.097 [2.615, 3.648] |
| PDD d-prime (95% CI) [Hypothetical] | 1.217 [0.961, 1.527] |
| d-prime Difference (Healthy - PDD) | +1.880 (95% CI [+1.310, +2.483]) |
| Cohen's d Effect Size | +1.410 |

Figure: `fig3_observer_sdt_comparison.png`

## Q6. Stimulus Manipulations Producing Largest Observer Gap
*Category: `model_prediction`*

[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] Across the 9 controlled stimulus conditions, the largest Healthy-minus-PDD d-prime gap occurs under 'Long Duration (2.50 s)' (d' gap = +2.068, accuracy gap = +0.160; Healthy 99.5% vs PDD 83.5%), followed by 'Short Duration (0.50 s)' (d' gap = +1.966, accuracy gap = +0.170). Under full spatial scrambling (chance control), both observers converge near chance accuracy.

| condition | healthy_acc | pdd_acc | acc_gap | healthy_d_prime | pdd_d_prime | d_prime_gap |
| --- | --- | --- | --- | --- | --- | --- |
| Long Duration (2.50 s) | 0.995 | 0.835 | +0.160 | 3.469 | 1.401 | +2.068 |
| Short Duration (0.50 s) | 0.990 | 0.820 | +0.170 | 3.276 | 1.310 | +1.966 |
| Intact Biological Motion | 0.990 | 0.835 | +0.155 | 3.276 | 1.378 | +1.898 |
| Speed Manipulation (2.0x) | 0.985 | 0.810 | +0.175 | 3.097 | 1.245 | +1.852 |
| Spatial Noise (sigma=12 px) | 0.985 | 0.825 | +0.160 | 3.097 | 1.322 | +1.775 |
| Temporal Noise (jitter=0.45) | 0.835 | 0.635 | +0.200 | 1.401 | 0.488 | +0.913 |
| Temporal Scrambling | 0.610 | 0.440 | +0.170 | 0.396 | -0.215 | +0.610 |
| Point Removal (45%) | 0.775 | 0.655 | +0.120 | 1.070 | 0.564 | +0.506 |
| Spatial Scrambling | 0.560 | 0.500 | +0.060 | 0.214 | 0.000 | +0.214 |

Figure: `fig4_stimulus_manipulations.png`

## Q7. Psychometric Functions & Detection Threshold Shifts
*Category: `model_prediction`*

[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] At the 75% correct detection criterion, simulated thresholds are: (1) Spatial Noise tolerance: Healthy = 73.09 px vs PDD = 40.50 px (shift = -32.60 px); (2) Point Removal tolerance: Healthy = 0.410 fraction vs PDD = 0.185 (shift = -0.225); (3) Minimum Duration required: Healthy = 0.12 s vs PDD = 0.30 s (shift = +0.18 s).

| sweep | healthy_75_threshold | pdd_75_threshold | threshold_shift |
| --- | --- | --- | --- |
| Spatial Noise Level (px) | 73.09 px | 40.50 px | -32.60 px |
| Point Removal Proportion | 0.410 frac | 0.185 frac | -0.225 frac |
| Stimulus Duration (s) | 0.12 s | 0.30 s | +0.18 s |

Figure: `fig5_psychometric_functions.png`

## Q8. Parameter Sensitivity Analysis
*Category: `model_prediction`*

[HYPOTHETICAL SIMULATION - NOT PATIENT DATA] Parameter sensitivity analysis across the 6 observer parameters identifies 'Attentional Limitation' (sensitivity score = 2.133; individual lesion d' gap = +1.167, counterfactual rescue reduction = +0.965) as the strongest driver of the Healthy-PDD performance gap, followed by 'Temporal Integration' (sensitivity score = 0.809).

| parameter | healthy_val | pdd_val | lesion_d_prime_gap | rescue_gap_reduction | sensitivity_score |
| --- | --- | --- | --- | --- | --- |
| Attentional Limitation | 0.96 | 0.80 | +1.167 | +0.965 | 2.133 |
| Temporal Integration | 0.92 | 0.66 | -0.743 | -0.065 | 0.809 |
| Decision Uncertainty | 0.10 | 0.20 | +0.245 | +0.175 | 0.419 |
| Motion Sensitivity | 1.00 | 0.72 | -0.070 | -0.206 | 0.276 |
| Spatial Integration | 0.92 | 0.72 | +0.000 | -0.175 | 0.175 |
| Sensory Noise | 0.14 | 0.28 | +0.022 | -0.092 | 0.113 |

Figure: `fig6_parameter_sensitivity.png`

## Q9. Scientific Scope, Assumptions & Limitations
*Category: `limitations`*

WHAT CAN BE CONCLUDED: (1) Under deterministic seed 42 (200 trials/condition, 2AFC paradigm), the computer-vision pipeline extracted physical kinematics of the input video, and the computational observer model quantified how its assumed parameter differences (Healthy Observer vs PDD (Hypothetical Moderate)) propagate into accuracy, d-prime, and psychometric threshold shifts across controlled stimulus degradations. WHAT CANNOT BE CONCLUDED: (1) Because the PDD parameters are hypothetical assumed presets (HYPOTHETICAL SIMULATION - ASSUMED PARAMETERS, NOT CLINICAL FACTS.), these outputs are HYPOTHETICAL SIMULATION RESULTS, NOT clinical measurements of real PDD patients. (2) Computer-vision tracking metrics (identity switches, missing frames) reflect algorithm performance on pixel brightness, not biological motion perception. (3) Stimulus manipulations test sensitivity to external perturbations and must not be equated with underlying disease mechanisms. (4) No real human behavioral measurements were imported in this run; clinical validation requires fitting and testing against empirical patient datasets.

| category | interpretation |
| --- | --- |
| 1. Stimulus Properties | Objective CV & kinematic measurements of the uploaded video/CSV. |
| 2. Observer Parameters | Healthy=baseline_healthy; PDD=hypothetical_preset (HYPOTHETICAL SIMULATION - ASSUMED PARAMETERS, NOT CLINICAL FACTS.). |
| 3. Model Predictions | HYPOTHETICAL SIMULATION - NOT PATIENT DATA; reflects model equations & assumptions. |
| 4. Real Behavioral Data | Imported separately if available; none fabricated. |
| Core Modeling Assumptions | Gaussian sensory & decision noise, weighted spatial-temporal-motion cue pooling, stationary trial independence, equal signal/noise prior (0.5). |
