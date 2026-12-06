"""Luminous point detection and Hungarian identity-preserving multi-point tracking."""

from __future__ import annotations

from typing import Any
import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

from config.defaults import DEFAULT_TRACKING_CONFIG
from data.schemas import TrackingQuality


def detect_luminous_points(
    gray_frame: np.ndarray,
    intensity_threshold: int = 90,
    min_blob_area: float = 3.0,
    max_blob_area: float = 500.0,
) -> np.ndarray:
    """Detect sub-pixel centroids of bright point-light markers in a frame.

    Uses adaptive thresholding fallback if fixed threshold yields zero blobs,
    followed by connected components with intensity-weighted centroids.
    """
    if gray_frame.ndim == 3:
        gray_frame = cv2.cvtColor(gray_frame, cv2.COLOR_BGR2GRAY)

    # Suppress subtle background floor
    blur = cv2.GaussianBlur(gray_frame, (3, 3), 0.5)
    peak = int(np.max(blur))
    if peak < 15:
        return np.zeros((0, 2), dtype=np.float64)

    eff_thresh = min(intensity_threshold, max(20, int(0.45 * peak)))
    _, mask = cv2.threshold(blur, eff_thresh, 255, cv2.THRESH_BINARY)

    n_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(mask, connectivity=8)
    pts: list[tuple[float, float]] = []
    for lbl in range(1, n_labels):
        area = float(stats[lbl, cv2.CC_STAT_AREA])
        if min_blob_area <= area <= max_blob_area:
            ys, xs = np.where(labels == lbl)
            weights = blur[ys, xs].astype(np.float64)
            w_sum = float(np.sum(weights))
            if w_sum > 0:
                cx = float(np.sum(xs * weights) / w_sum)
                cy = float(np.sum(ys * weights) / w_sum)
            else:
                cx, cy = float(centroids[lbl, 0]), float(centroids[lbl, 1])
            pts.append((cx, cy))

    if not pts:
        return np.zeros((0, 2), dtype=np.float64)
    return np.array(pts, dtype=np.float64)


def track_points_hungarian(
    detections_per_frame: list[np.ndarray],
    max_link_distance: float = 45.0,
    max_gap_frames: int = 5,
    min_track_length_ratio: float = 0.35,
) -> tuple[np.ndarray, dict[str, Any]]:
    """Track detected points across frames using Hungarian assignment + velocity prediction.

    Handles brief occlusions/gaps up to `max_gap_frames` and linearly interpolates short gaps.
    Also estimates potential identity switches (sudden sharp reversals/crossings).
    """
    n_frames = len(detections_per_frame)
    if n_frames == 0:
        raise ValueError("Cannot track empty frame sequence.")

    # Active tracks: list of dicts
    tracks: list[dict[str, Any]] = []
    next_id = 0

    for f_idx, dets in enumerate(detections_per_frame):
        if not tracks:
            for d in dets:
                tracks.append(
                    {
                        "id": next_id,
                        "positions": {f_idx: d.copy()},
                        "last_pos": d.copy(),
                        "vel": np.zeros(2, dtype=np.float64),
                        "last_frame": f_idx,
                        "missed": 0,
                    }
                )
                next_id += 1
            continue

        # Candidate active tracks (within gap allowance)
        active_indices = [i for i, tr in enumerate(tracks) if tr["missed"] <= max_gap_frames]

        matched_tracks: set[int] = set()
        matched_dets: set[int] = set()

        if active_indices and len(dets) > 0:
            cost = np.full((len(active_indices), len(dets)), 1e6, dtype=np.float64)
            for r, t_i in enumerate(active_indices):
                tr = tracks[t_i]
                dt = max(1, f_idx - tr["last_frame"])
                pred = tr["last_pos"] + tr["vel"] * min(dt, 2)
                for c, d in enumerate(dets):
                    dist = float(np.linalg.norm(pred - d))
                    allowed = max_link_distance * (1.0 + 0.35 * tr["missed"])
                    if dist <= allowed:
                        cost[r, c] = dist

            row_ind, col_ind = linear_sum_assignment(cost)
            for r, c in zip(row_ind, col_ind):
                if cost[r, c] < 1e5:
                    t_i = active_indices[r]
                    tr = tracks[t_i]
                    dt = max(1, f_idx - tr["last_frame"])
                    new_pos = dets[c].copy()
                    inst_vel = (new_pos - tr["last_pos"]) / float(dt)
                    tr["vel"] = 0.6 * inst_vel + 0.4 * tr["vel"]
                    tr["last_pos"] = new_pos
                    tr["last_frame"] = f_idx
                    tr["missed"] = 0
                    tr["positions"][f_idx] = new_pos
                    matched_tracks.add(t_i)
                    matched_dets.add(c)

        # Increment missed count for unmatched active tracks
        for t_i in active_indices:
            if t_i not in matched_tracks:
                tracks[t_i]["missed"] += 1

        # Spawn new tracks for unmatched detections
        for c, d in enumerate(dets):
            if c not in matched_dets:
                tracks.append(
                    {
                        "id": next_id,
                        "positions": {f_idx: d.copy()},
                        "last_pos": d.copy(),
                        "vel": np.zeros(2, dtype=np.float64),
                        "last_frame": f_idx,
                        "missed": 0,
                    }
                )
                next_id += 1

    min_len = max(3, int(round(n_frames * min_track_length_ratio)))
    kept_tracks = [tr for tr in tracks if len(tr["positions"]) >= min_len]
    # Fallback: if threshold too strict on very short videos, keep longest tracks
    if not kept_tracks and tracks:
        tracks_sorted = sorted(tracks, key=lambda t: len(t["positions"]), reverse=True)
        kept_tracks = tracks_sorted[: min(25, len(tracks_sorted))]

    n_pts = len(kept_tracks)
    raw_traj = np.full((n_frames, n_pts, 2), np.nan, dtype=np.float64)
    for j, tr in enumerate(kept_tracks):
        for f_idx, pos in tr["positions"].items():
            raw_traj[f_idx, j] = pos

    raw_missing = int(np.sum(~np.isfinite(raw_traj[:, :, 0])))
    filled_traj = _interpolate_short_gaps(raw_traj, max_gap=max_gap_frames)
    id_switches = _estimate_identity_switches(filled_traj)

    det_counts = [len(d) for d in detections_per_frame]
    stats = {
        "n_points_detected_mean": float(np.mean(det_counts)) if det_counts else 0.0,
        "n_points_tracked": int(n_pts),
        "raw_missing_observations": raw_missing,
        "identity_switches": int(id_switches),
        "raw_traj": raw_traj,
    }
    return filled_traj, stats


def _interpolate_short_gaps(traj: np.ndarray, max_gap: int = 5) -> np.ndarray:
    """Linearly interpolate missing gaps of length <= max_gap; fill edges with nearest valid if needed."""
    out = traj.copy()
    t_len, n_pts, _ = out.shape
    for j in range(n_pts):
        valid = np.where(np.isfinite(out[:, j, 0]))[0]
        if len(valid) == 0:
            continue
        for k in range(len(valid) - 1):
            a, b = valid[k], valid[k + 1]
            gap = b - a - 1
            if 0 < gap <= max_gap:
                for g in range(1, gap + 1):
                    alpha = g / float(b - a)
                    out[a + g, j] = (1.0 - alpha) * out[a, j] + alpha * out[b, j]
        # Fill leading/trailing missing frames only up to max_gap
        first = valid[0]
        if 0 < first <= max_gap:
            out[:first, j] = out[first, j]
        last = valid[-1]
        if 0 < (t_len - 1 - last) <= max_gap:
            out[last + 1 :, j] = out[last, j]
    return out


def _estimate_identity_switches(traj: np.ndarray) -> int:
    """Estimate potential identity switches via abrupt velocity jumps + reversals."""
    t_len, n_pts, _ = traj.shape
    if t_len < 4 or n_pts == 0:
        return 0
    vel = np.diff(traj, axis=0)
    speeds = np.linalg.norm(vel, axis=2)
    valid_speeds = speeds[np.isfinite(speeds)]
    if valid_speeds.size < 4:
        return 0
    med = float(np.median(valid_speeds))
    mad = float(np.median(np.abs(valid_speeds - med))) + 1e-6
    jump_thresh = max(18.0, med + 8.0 * mad)

    switches = 0
    for j in range(n_pts):
        for t in range(1, t_len - 1):
            v1 = vel[t - 1, j]
            v2 = vel[t, j]
            if not (np.all(np.isfinite(v1)) and np.all(np.isfinite(v2))):
                continue
            s1 = float(np.linalg.norm(v1))
            s2 = float(np.linalg.norm(v2))
            if s1 > jump_thresh and s2 > jump_thresh:
                cos_ang = float(np.dot(v1, v2) / (s1 * s2 + 1e-9))
                if cos_ang < -0.5:
                    switches += 1
    return switches


def evaluate_tracking_quality(
    trajectories: np.ndarray,
    source_type: str,
    fps: float,
    width: int,
    height: int,
    n_points_detected_mean: float,
    identity_switches: int,
    raw_missing_observations: int | None = None,
) -> TrackingQuality:
    """Compute Q1 validity & computer-vision tracking quality metrics."""
    n_frames, n_pts, _ = trajectories.shape
    total_obs = int(n_frames * max(1, n_pts))
    nan_obs = int(np.sum(~np.isfinite(trajectories[:, :, 0]))) if n_pts > 0 else total_obs
    missing_obs = int(raw_missing_observations) if raw_missing_observations is not None else nan_obs
    missing_rate = float(missing_obs / max(1, total_obs))
    completeness = float(1.0 - (nan_obs / max(1, total_obs)))

    reasons: list[str] = []
    valid = True
    if n_frames < 10:
        valid = False
        reasons.append(f"Too few frames ({n_frames} < 10).")
    if n_pts < 4:
        valid = False
        reasons.append(f"Too few tracked points ({n_pts} < 4) for biological-motion structure.")
    if completeness < 0.50:
        valid = False
        reasons.append(f"Low track completeness ({completeness:.1%} < 50%).")

    if valid:
        reasons.append(
            f"Valid point-light display: {n_pts} points tracked over {n_frames} frames "
            f"({completeness:.1%} track completeness)."
        )

    return TrackingQuality(
        source_type=source_type,
        n_frames=int(n_frames),
        fps=float(fps),
        width=int(width),
        height=int(height),
        n_points_detected_mean=float(n_points_detected_mean),
        n_points_tracked=int(n_pts),
        total_expected_observations=total_obs,
        missing_observations=missing_obs,
        missing_frame_rate=missing_rate,
        identity_switches=int(identity_switches),
        mean_track_completeness=completeness,
        is_valid_pld=valid,
        validity_reasons=reasons,
    )


def process_video_to_trajectories(
    frames: list[np.ndarray],
    meta: dict[str, Any],
    tracking_config: dict[str, Any] | None = None,
) -> tuple[np.ndarray, TrackingQuality]:
    """Detect and track luminous points from video frames."""
    cfg = {**DEFAULT_TRACKING_CONFIG, **(tracking_config or {})}
    detections = [
        detect_luminous_points(
            fr,
            intensity_threshold=int(cfg["intensity_threshold"]),
            min_blob_area=float(cfg["min_blob_area"]),
            max_blob_area=float(cfg["max_blob_area"]),
        )
        for fr in frames
    ]
    trajectories, stats = track_points_hungarian(
        detections,
        max_link_distance=float(cfg["max_link_distance"]),
        max_gap_frames=int(cfg["max_gap_frames"]),
        min_track_length_ratio=float(cfg["min_track_length_ratio"]),
    )
    quality = evaluate_tracking_quality(
        trajectories=trajectories,
        source_type="video",
        fps=float(meta["fps"]),
        width=int(meta["width"]),
        height=int(meta["height"]),
        n_points_detected_mean=stats["n_points_detected_mean"],
        identity_switches=stats["identity_switches"],
        raw_missing_observations=stats["raw_missing_observations"],
    )
    return trajectories, quality
