"""Publication-quality scientific figures for kinematics, SDT, manipulations, psychometrics, and sensitivity.

Every figure carrying PDD model predictions explicitly stamps:
'HYPOTHETICAL SIMULATION - NOT PATIENT DATA' (unless calibrated from empirical data).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

plt.rcParams.update(
    {
        "font.family": "sans-serif",
        "font.size": 9,
        "axes.titlesize": 10,
        "axes.titleweight": "bold",
        "axes.labelsize": 9,
        "axes.edgecolor": "#CBD5E1",
        "axes.linewidth": 0.8,
        "grid.color": "#E2E8F0",
        "grid.linewidth": 0.6,
        "figure.facecolor": "#FFFFFF",
        "axes.facecolor": "#FFFFFF",
    }
)

HEALTHY_COLOR = "#0F766E"  # Calibrated clinical teal
PDD_COLOR = "#D97706"      # Telemetry amber
ACCENT_BLUE = "#1D4ED8"
SLATE_TEXT = "#0F172A"


def generate_all_figures(
    output_dir: str | Path,
    trajectories: np.ndarray,
    kin_details: dict[str, Any],
    stimulus_props: dict[str, Any],
    healthy_sdt: dict[str, Any],
    pdd_sdt: dict[str, Any],
    healthy_arrays: dict[str, np.ndarray],
    pdd_arrays: dict[str, np.ndarray],
    comparison_stats: dict[str, Any],
    manipulation_rows: list[dict[str, Any]],
    psychometric_sweeps: dict[str, Any],
    sensitivity_rows: list[dict[str, Any]],
) -> dict[str, Path]:
    """Render and save all 6 PNG figures to output_dir."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    saved: dict[str, Path] = {}

    hyp_badge = "HYPOTHETICAL SIMULATION - NOT PATIENT DATA" if pdd_sdt.get("is_hypothetical", True) else "MODEL PREDICTION"
    fps = float(stimulus_props["fps"])
    clean = kin_details["clean_trajectories"]
    t_len = clean.shape[0]
    time_s = np.arange(t_len) / max(1e-6, fps)

    # --- Figure 1: Trajectories & Kinematics (Q1/Q2) ---
    fig, axes = plt.subplots(1, 3, figsize=(13.5, 4.2), dpi=200)
    ax0, ax1, ax2 = axes

    # Panel A: Spatial paths + mid-frame skeleton dots
    for j in range(clean.shape[1]):
        ax0.plot(clean[:, j, 0], clean[:, j, 1], linewidth=1.0, alpha=0.55)
    mid = t_len // 2
    ax0.scatter(clean[mid, :, 0], clean[mid, :, 1], c=SLATE_TEXT, s=28, zorder=5, label=f"Frame {mid}")
    ax0.invert_yaxis()
    ax0.set_aspect("equal", adjustable="datalim")
    ax0.set_title("Tracked Point-Light Trajectories")
    ax0.set_xlabel("X (px)")
    ax0.set_ylabel("Y (px)")
    ax0.grid(True, alpha=0.6)
    ax0.legend(frameon=False, loc="upper right", fontsize=8)

    # Panel B: Speed time series
    ax1.plot(time_s, kin_details["speed_per_frame"], color=ACCENT_BLUE, linewidth=1.5)
    ax1.axhline(stimulus_props["mean_speed_px_s"], color="#64748B", linestyle="--", linewidth=1.0, label=f"Mean {stimulus_props['mean_speed_px_s']:.1f} px/s")
    ax1.set_title("Mean Point Speed Over Time")
    ax1.set_xlabel("Time (s)")
    ax1.set_ylabel("Speed (px/s)")
    ax1.grid(True, alpha=0.6)
    ax1.legend(frameon=False, fontsize=8)

    # Panel C: Acceleration time series
    ax2.plot(time_s, kin_details["accel_per_frame"], color="#0284C7", linewidth=1.4)
    ax2.axhline(stimulus_props["mean_accel_px_s2"], color="#64748B", linestyle="--", linewidth=1.0, label=f"Mean {stimulus_props['mean_accel_px_s2']:.1f} px/s^2")
    ax2.set_title("Mean Point Acceleration Over Time")
    ax2.set_xlabel("Time (s)")
    ax2.set_ylabel("Acceleration (px/s^2)")
    ax2.grid(True, alpha=0.6)
    ax2.legend(frameon=False, fontsize=8)

    fig.suptitle("Stimulus Properties: Extracted Trajectories & Kinematics (CV / Physical Measures)", fontsize=11, fontweight="bold", y=1.01)
    fig.tight_layout()
    p1 = out / "fig1_trajectories_kinematics.png"
    fig.savefig(p1, bbox_inches="tight")
    plt.close(fig)
    saved["fig1_trajectories_kinematics.png"] = p1

    # --- Figure 2: Cross-Correlation Matrix & Gait Periodicity Spectrum (Q2) ---
    fig, (ax0, ax1) = plt.subplots(1, 2, figsize=(11.5, 4.4), dpi=200)
    im = ax0.imshow(kin_details["corr_matrix"], cmap="RdBu_r", vmin=-1.0, vmax=1.0)
    ax0.set_title("Inter-Point Speed Cross-Correlation Matrix")
    ax0.set_xlabel("Point ID")
    ax0.set_ylabel("Point ID")
    fig.colorbar(im, ax=ax0, fraction=0.046, pad=0.04, label="Pearson r")

    freqs = kin_details["freqs_hz"]
    pwr = kin_details["power_spectrum"]
    mask = (freqs > 0.0) & (freqs <= 6.0)
    ax1.plot(freqs[mask], pwr[mask], color=ACCENT_BLUE, linewidth=1.6)
    ax1.axvline(stimulus_props["gait_frequency_hz"], color=PDD_COLOR, linestyle="--", linewidth=1.3, label=f"Peak: {stimulus_props['gait_frequency_hz']:.2f} Hz")
    ax1.set_title("Relative-Motion Gait Periodicity Spectrum")
    ax1.set_xlabel("Frequency (Hz)")
    ax1.set_ylabel("Mean Spectral Power")
    ax1.grid(True, alpha=0.6)
    ax1.legend(frameon=False, fontsize=8)

    fig.suptitle("Stimulus Properties: Temporal Coordination & Gait Periodicity", fontsize=11, fontweight="bold", y=1.01)
    fig.tight_layout()
    p2 = out / "fig2_cross_corr_periodicity.png"
    fig.savefig(p2, bbox_inches="tight")
    plt.close(fig)
    saved["fig2_cross_corr_periodicity.png"] = p2

    # --- Figure 3: Observer SDT Comparison + Bootstrap CIs + Bayesian Posterior (Q3/Q4/Q5) ---
    fig, axes = plt.subplots(1, 3, figsize=(13.5, 4.4), dpi=200)
    ax0, ax1, ax2 = axes

    # Panel A: Accuracy with 95% bootstrap CI
    labels = ["Healthy\n(Baseline)", "PDD\n(Simulated)"]
    accs = [comparison_stats["healthy_accuracy"], comparison_stats["pdd_accuracy"]]
    acc_cis = [comparison_stats["healthy_accuracy_ci95"], comparison_stats["pdd_accuracy_ci95"]]
    acc_err = [[accs[i] - acc_cis[i][0] for i in range(2)], [acc_cis[i][1] - accs[i] for i in range(2)]]
    bars0 = ax0.bar(labels, accs, yerr=acc_err, capsize=5, color=[HEALTHY_COLOR, PDD_COLOR], width=0.52, alpha=0.9)
    ax0.axhline(0.5, color="#94A3B8", linestyle=":", linewidth=1.0, label="Chance (0.50)")
    ax0.set_ylim(0.0, 1.14)
    ax0.set_ylabel("Accuracy")
    ax0.set_title("Detection Accuracy (95% Bootstrap CI)")
    ax0.grid(True, axis="y", alpha=0.6)
    for idx_b, (b, val) in enumerate(zip(bars0, accs)):
        top_y = max(val, acc_cis[idx_b][1])
        ax0.text(b.get_x() + b.get_width() / 2, top_y + 0.03, f"{val:.3f}", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

    # Panel B: d-prime with 95% bootstrap CI
    dps = [comparison_stats["healthy_d_prime"], comparison_stats["pdd_d_prime"]]
    dp_cis = [comparison_stats["healthy_d_prime_ci95"], comparison_stats["pdd_d_prime_ci95"]]
    dp_err = [[max(0.0, dps[i] - dp_cis[i][0]) for i in range(2)], [max(0.0, dp_cis[i][1] - dps[i]) for i in range(2)]]
    bars1 = ax1.bar(labels, dps, yerr=dp_err, capsize=5, color=[HEALTHY_COLOR, PDD_COLOR], width=0.52, alpha=0.9)
    ax1.axhline(0.0, color="#94A3B8", linestyle=":", linewidth=1.0)
    max_dp_top = max(max(dps), max(c[1] for c in dp_cis))
    ax1.set_ylim(min(0.0, min(dps) - 0.3), max(2.0, max_dp_top + 0.65))
    ax1.set_ylabel("Sensitivity (d-prime)")
    ax1.set_title(f"d-prime Comparison (Cohen's d = {comparison_stats['cohens_d']:+.2f})")
    ax1.grid(True, axis="y", alpha=0.6)
    for idx_b, (b, val) in enumerate(zip(bars1, dps)):
        top_y = max(val, dp_cis[idx_b][1])
        ax1.text(b.get_x() + b.get_width() / 2, top_y + 0.14, f"{val:.2f}", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

    # Panel C: Bayesian Posterior Distributions on Signal vs Noise
    bins = np.linspace(0.0, 1.0, 22)
    ax2.hist(healthy_arrays["posterior_signal"], bins=bins, alpha=0.55, color=HEALTHY_COLOR, label="Healthy Signal", density=True)
    ax2.hist(pdd_arrays["posterior_signal"], bins=bins, alpha=0.55, color=PDD_COLOR, label="PDD Signal", density=True)
    ax2.hist(healthy_arrays["posterior_noise"], bins=bins, alpha=0.28, color="#64748B", label="Scrambled Noise", density=True)
    ax2.set_title("Bayesian Posterior P(BioMotion | DV)")
    ax2.set_xlabel("Posterior Probability")
    ax2.set_ylabel("Density")
    ax2.grid(True, alpha=0.6)
    ax2.legend(frameon=False, fontsize=7.5)

    fig.suptitle(f"Computational Model Predictions: Healthy vs PDD ({hyp_badge})", fontsize=11, fontweight="bold", y=1.01)
    fig.tight_layout()
    p3 = out / "fig3_observer_sdt_comparison.png"
    fig.savefig(p3, bbox_inches="tight")
    plt.close(fig)
    saved["fig3_observer_sdt_comparison.png"] = p3

    # --- Figure 4: Stimulus Manipulations Gap Chart (Q6) ---
    fig, (ax0, ax1) = plt.subplots(1, 2, figsize=(13.5, 4.8), dpi=200)
    cond_names = [r["condition_label"] for r in manipulation_rows]
    y_pos = np.arange(len(cond_names))
    h_vals = [r["healthy_d_prime"] for r in manipulation_rows]
    p_vals = [r["pdd_d_prime"] for r in manipulation_rows]
    gaps = [r["d_prime_gap"] for r in manipulation_rows]

    h_bars = ax0.barh(y_pos - 0.18, h_vals, height=0.35, color=HEALTHY_COLOR, label="Healthy")
    p_bars = ax0.barh(y_pos + 0.18, p_vals, height=0.35, color=PDD_COLOR, label="PDD (Simulated)")
    ax0.set_yticks(y_pos)
    ax0.set_yticklabels(cond_names, fontsize=8)
    ax0.invert_yaxis()
    ax0.axvline(0.0, color="#94A3B8", linewidth=0.9)
    ax0.set_xlabel("d-prime")
    ax0.set_title("Observer d-prime Across Stimulus Conditions")
    ax0.grid(True, axis="x", alpha=0.6)
    ax0.legend(frameon=False, fontsize=8)

    gap_colors = [ACCENT_BLUE if g >= 0 else "#DC2626" for g in gaps]
    ax1.barh(y_pos, gaps, height=0.52, color=gap_colors, alpha=0.88)
    ax1.set_yticks(y_pos)
    ax1.set_yticklabels([""] * len(cond_names))
    ax1.invert_yaxis()
    ax1.axvline(0.0, color="#94A3B8", linewidth=0.9)
    ax1.set_xlabel("d-prime Gap (Healthy - PDD)")
    ax1.set_title("Observer Performance Gap by Condition")
    ax1.grid(True, axis="x", alpha=0.6)
    for yp, g in zip(y_pos, gaps):
        ax1.text(g + (0.04 if g >= 0 else -0.04), yp, f"{g:+.2f}", va="center", ha="left" if g >= 0 else "right", fontsize=8)

    fig.suptitle(f"Model Predictions Across Stimulus Manipulations ({hyp_badge})", fontsize=11, fontweight="bold", y=1.01)
    fig.tight_layout()
    p4 = out / "fig4_stimulus_manipulations.png"
    fig.savefig(p4, bbox_inches="tight")
    plt.close(fig)
    saved["fig4_stimulus_manipulations.png"] = p4

    # --- Figure 5: 3-Panel Psychometric Functions (Q7) ---
    fig, axes = plt.subplots(1, 3, figsize=(13.5, 4.3), dpi=200)
    sweep_keys = ["spatial_noise_px", "point_removal_fraction", "duration_sec"]
    for ax, skey in zip(axes, sweep_keys):
        sw = psychometric_sweeps[skey]
        fh = sw["healthy"]
        fp = sw["pdd"]
        ax.scatter(fh["x_levels"], fh["y_observed"], color=HEALTHY_COLOR, s=26, zorder=4)
        ax.plot(fh["x_curve"], fh["y_curve"], color=HEALTHY_COLOR, linewidth=1.8, label=f"Healthy (thr={sw['healthy_threshold']:.2f})")
        ax.scatter(fp["x_levels"], fp["y_observed"], color=PDD_COLOR, marker="s", s=26, zorder=4)
        ax.plot(fp["x_curve"], fp["y_curve"], color=PDD_COLOR, linewidth=1.8, linestyle="--", label=f"PDD (thr={sw['pdd_threshold']:.2f})")
        ax.axhline(0.75, color="#64748B", linestyle=":", linewidth=1.0, label="75% Threshold")
        ax.axvline(sw["healthy_threshold"], color=HEALTHY_COLOR, alpha=0.45, linestyle=":", linewidth=1.1)
        ax.axvline(sw["pdd_threshold"], color=PDD_COLOR, alpha=0.45, linestyle=":", linewidth=1.1)
        ax.set_ylim(0.40, 1.04)
        ax.set_title(sw["title"])
        ax.set_xlabel(sw["unit"])
        ax.set_ylabel("Proportion Correct")
        ax.grid(True, alpha=0.6)
        ax.legend(frameon=False, fontsize=7.5, loc="best")

    fig.suptitle(f"Psychometric Curves & 75% Detection Thresholds ({hyp_badge})", fontsize=11, fontweight="bold", y=1.01)
    fig.tight_layout()
    p5 = out / "fig5_psychometric_functions.png"
    fig.savefig(p5, bbox_inches="tight")
    plt.close(fig)
    saved["fig5_psychometric_functions.png"] = p5

    # --- Figure 6: Parameter Sensitivity Analysis (Q8) ---
    fig, ax = plt.subplots(figsize=(9.5, 4.3), dpi=200)
    s_labels = [r["label"] for r in sensitivity_rows]
    y_s = np.arange(len(s_labels))
    lesion_vals = [r["individual_lesion_d_prime_gap"] for r in sensitivity_rows]
    rescue_vals = [r["rescue_d_prime_gap_reduction"] for r in sensitivity_rows]

    ax.barh(y_s - 0.18, lesion_vals, height=0.34, color=ACCENT_BLUE, label="Individual Lesion Gap (Healthy -> PDD val)")
    ax.barh(y_s + 0.18, rescue_vals, height=0.34, color=HEALTHY_COLOR, label="Counterfactual Rescue Reduction (PDD -> Healthy val)")
    ax.set_yticks(y_s)
    ax.set_yticklabels(s_labels, fontsize=9)
    ax.invert_yaxis()
    ax.axvline(0.0, color="#94A3B8", linewidth=0.9)
    ax.set_xlabel("Change in d-prime Gap")
    ax.set_title(f"Observer Parameter Sensitivity Analysis ({hyp_badge})")
    ax.grid(True, axis="x", alpha=0.6)
    ax.legend(frameon=False, fontsize=8, loc="lower right")
    fig.tight_layout()
    p6 = out / "fig6_parameter_sensitivity.png"
    fig.savefig(p6, bbox_inches="tight")
    plt.close(fig)
    saved["fig6_parameter_sensitivity.png"] = p6

    return saved
