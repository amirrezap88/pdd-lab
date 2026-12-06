"""Kinematic and spatiotemporal motion analysis for point-light trajectories."""

from __future__ import annotations

from typing import Any
import numpy as np

from data.schemas import StimulusProperties


def _fill_nans_linear(traj: np.ndarray) -> np.ndarray:
    """Return a clean copy with NaNs interpolated along time per point."""
    out = np.array(traj, dtype=np.float64, copy=True)
    t_len, n_pts, _ = out.shape
    if t_len == 0 or n_pts == 0:
        return out
    t_idx = np.arange(t_len)
    for j in range(n_pts):
        for d in range(2):
            vals = out[:, j, d]
            valid = np.isfinite(vals)
            if np.all(valid):
                continue
            if np.any(valid):
                out[:, j, d] = np.interp(t_idx, t_idx[valid], vals[valid])
            else:
                out[:, j, d] = 0.0
    return out


def compute_kinematics(
    trajectories: np.ndarray,
    fps: float = 30.0,
) -> tuple[StimulusProperties, dict[str, Any]]:
    """Compute comprehensive kinematic metrics from (T, N, 2) point trajectories.

    Returns (StimulusProperties, detail_arrays_dict) where detail_arrays_dict contains
    framewise speed, acceleration, cross-correlation matrix, and FFT spectrum.
    """
    if trajectories.ndim != 3 or trajectories.shape[2] != 2:
        raise ValueError(f"Expected trajectories shape (T, N, 2), got {trajectories.shape}")

    t_len, n_pts, _ = trajectories.shape
    if t_len < 3 or n_pts < 2:
        raise ValueError(f"Need at least 3 frames and 2 points, got shape {trajectories.shape}")

    clean = _fill_nans_linear(trajectories)
    dt = 1.0 / max(1e-6, float(fps))
    duration_sec = float((t_len - 1) * dt)

    # First and second derivatives
    vel = np.gradient(clean, dt, axis=0)  # (T, N, 2) px/s
    speed = np.linalg.norm(vel, axis=2)  # (T, N)
    accel = np.gradient(vel, dt, axis=0)  # (T, N, 2) px/s^2
    accel_mag = np.linalg.norm(accel, axis=2)  # (T, N)

    mean_speed = float(np.mean(speed))
    std_speed = float(np.std(speed))
    max_speed = float(np.max(speed))
    mean_accel = float(np.mean(accel_mag))
    std_accel = float(np.std(accel_mag))

    # Pairwise joint distances across frames: (T, N, N)
    diff = clean[:, :, None, :] - clean[:, None, :, :]
    dist_mat = np.linalg.norm(diff, axis=3)
    triu_idx = np.triu_indices(n_pts, k=1)
    pair_dists = dist_mat[:, triu_idx[0], triu_idx[1]]  # (T, P)
    pair_means = np.mean(pair_dists, axis=0)
    pair_stds = np.std(pair_dists, axis=0)
    pair_cvs = pair_stds / np.maximum(pair_means, 1e-6)

    mean_joint_dist = float(np.mean(pair_means))
    joint_dist_cv = float(np.mean(pair_cvs))

    # Cross-correlation & temporal coordination across point speed / vertical velocity profiles
    # Use vertical velocity vy (or speed) standardized per point
    vy = vel[:, :, 1]
    vx = vel[:, :, 0]
    corr_matrix = np.eye(n_pts, dtype=np.float64)
    abs_corrs: list[float] = []
    peak_corrs: list[float] = []

    for i in range(n_pts):
        for j in range(i + 1, n_pts):
            s_i = speed[:, i] - np.mean(speed[:, i])
            s_j = speed[:, j] - np.mean(speed[:, j])
            denom = (np.linalg.norm(s_i) * np.linalg.norm(s_j))
            if denom > 1e-8:
                c0 = float(np.dot(s_i, s_j) / denom)
                # Lagged correlation up to +/- quarter second
                max_lag = min(max(1, int(round(0.25 * fps))), t_len // 3)
                best_c = abs(c0)
                for lag in range(-max_lag, max_lag + 1):
                    if lag == 0:
                        continue
                    if lag > 0:
                        a, b = s_i[lag:], s_j[:-lag]
                    else:
                        a, b = s_i[:lag], s_j[-lag:]
                    d_lag = np.linalg.norm(a) * np.linalg.norm(b)
                    if d_lag > 1e-8:
                        c_lag = abs(float(np.dot(a, b) / d_lag))
                        if c_lag > best_c:
                            best_c = c_lag
            else:
                c0 = 0.0
                best_c = 0.0
            corr_matrix[i, j] = corr_matrix[j, i] = c0
            abs_corrs.append(abs(c0))
            peak_corrs.append(best_c)

    mean_xcorr = float(np.mean(abs_corrs)) if abs_corrs else 0.0
    peak_xcorr = float(np.mean(peak_corrs)) if peak_corrs else 0.0

    # Temporal coordination index: combine inter-point velocity phase synchrony (vy + vx) & lag-peak corr
    vel_norms = np.maximum(speed, 1e-6)
    unit_vel = vel / vel_norms[:, :, None]
    # Temporal smoothness of velocity direction per point
    if t_len > 2:
        dir_cos = np.sum(unit_vel[1:] * unit_vel[:-1], axis=2)
        directional_smoothness = float(np.clip(np.mean((dir_cos + 1.0) * 0.5), 0.0, 1.0))
    else:
        directional_smoothness = 0.5

    # Motion coherence: balance of global alignment & temporal directional smoothness
    mean_unit = np.mean(unit_vel, axis=1)  # (T, 2)
    global_alignment = float(np.mean(np.linalg.norm(mean_unit, axis=1)))
    motion_coherence = float(np.clip(0.55 * directional_smoothness + 0.45 * global_alignment, 0.0, 1.0))
    temporal_coordination_index = float(np.clip(0.5 * peak_xcorr + 0.5 * directional_smoothness, 0.0, 1.0))

    # Gait periodicity via FFT of demeaned point trajectories (x and y)
    centered = clean - np.mean(clean, axis=0, keepdims=True)
    # Remove overall COM drift per frame to focus on internal cyclic articulation
    com = np.mean(centered, axis=1, keepdims=True)
    rel_pos = centered - com
    # Compute power spectrum across all points' x & y signals
    signals = rel_pos.reshape(t_len, n_pts * 2)
    signals = signals - np.mean(signals, axis=0, keepdims=True)
    # Apply Hann window for clean spectral estimation
    window = np.hanning(t_len)[:, None]
    freqs = np.fft.rfftfreq(t_len, d=dt)
    fft_mag = np.abs(np.fft.rfft(signals * window, axis=0))
    power_spectrum = np.mean(fft_mag ** 2, axis=1)

    # Search physiological gait band [0.3 Hz, 4.5 Hz] (fallback to positive freqs if short clip)
    band_mask = (freqs >= 0.3) & (freqs <= 4.5)
    if not np.any(band_mask):
        band_mask = freqs > 0.0

    if np.any(band_mask) and float(np.sum(power_spectrum[freqs > 0])) > 1e-12:
        band_freqs = freqs[band_mask]
        band_power = power_spectrum[band_mask]
        peak_idx = int(np.argmax(band_power))
        gait_freq_hz = float(band_freqs[peak_idx])
        total_pos_power = float(np.sum(power_spectrum[freqs > 0]))
        # Concentration of spectral power near dominant harmonic + 2nd harmonic
        harm_mask = (np.abs(freqs - gait_freq_hz) <= 0.35) | (np.abs(freqs - 2.0 * gait_freq_hz) <= 0.35)
        periodicity_strength = float(np.clip(np.sum(power_spectrum[harm_mask]) / (total_pos_power + 1e-12), 0.0, 1.0))
    else:
        gait_freq_hz = 0.0
        periodicity_strength = 0.0

    bbox = {
        "x_min": float(np.min(clean[:, :, 0])),
        "x_max": float(np.max(clean[:, :, 0])),
        "y_min": float(np.min(clean[:, :, 1])),
        "y_max": float(np.max(clean[:, :, 1])),
        "width": float(np.max(clean[:, :, 0]) - np.min(clean[:, :, 0])),
        "height": float(np.max(clean[:, :, 1]) - np.min(clean[:, :, 1])),
    }

    props = StimulusProperties(
        n_frames=int(t_len),
        n_points=int(n_pts),
        fps=float(fps),
        duration_sec=duration_sec,
        mean_speed_px_s=mean_speed,
        std_speed_px_s=std_speed,
        max_speed_px_s=max_speed,
        mean_accel_px_s2=mean_accel,
        std_accel_px_s2=std_accel,
        mean_joint_distance_px=mean_joint_dist,
        joint_distance_cv=joint_dist_cv,
        mean_cross_correlation=mean_xcorr,
        peak_cross_correlation=peak_xcorr,
        temporal_coordination_index=temporal_coordination_index,
        motion_coherence=motion_coherence,
        gait_frequency_hz=gait_freq_hz,
        gait_periodicity_strength=periodicity_strength,
        bounding_box=bbox,
    )

    details = {
        "clean_trajectories": clean,
        "speed_per_frame": np.mean(speed, axis=1),
        "accel_per_frame": np.mean(accel_mag, axis=1),
        "corr_matrix": corr_matrix,
        "freqs_hz": freqs,
        "power_spectrum": power_spectrum,
    }
    return props, details
