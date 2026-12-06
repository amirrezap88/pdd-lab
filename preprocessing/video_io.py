"""Video import (MP4/AVI/MOV) and manual coordinate CSV loader."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import cv2
import numpy as np
import pandas as pd


SUPPORTED_VIDEO_EXTENSIONS = {".mp4", ".avi", ".mov", ".mkv"}


def load_video_frames(video_path: str | Path) -> tuple[list[np.ndarray], dict[str, Any]]:
    """Read video frames as grayscale uint8 arrays plus metadata."""
    path = Path(video_path)
    if not path.exists():
        raise FileNotFoundError(f"Video file not found: {path}")
    if path.suffix.lower() not in SUPPORTED_VIDEO_EXTENSIONS:
        raise ValueError(
            f"Unsupported video extension '{path.suffix}'. Supported: {sorted(SUPPORTED_VIDEO_EXTENSIONS)}"
        )

    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV could not open video: {path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 0 or not np.isfinite(fps):
        fps = 30.0

    frames: list[np.ndarray] = []
    try:
        while True:
            ok, bgr = cap.read()
            if not ok:
                break
            gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY) if bgr.ndim == 3 else bgr
            frames.append(gray)
    finally:
        cap.release()

    if not frames:
        raise ValueError(f"Video contains zero readable frames: {path}")

    h, w = frames[0].shape[:2]
    meta = {
        "source_path": str(path),
        "n_frames": len(frames),
        "fps": fps,
        "width": int(w),
        "height": int(h),
    }
    return frames, meta


def load_coordinate_csv(
    csv_path: str | Path,
    fps: float = 30.0,
) -> tuple[np.ndarray, dict[str, Any]]:
    """Load manual coordinate CSV with columns (frame, point_id, x, y).

    Returns dense array of shape (T, N, 2) with NaN for missing frames, plus metadata.
    """
    path = Path(csv_path)
    if not path.exists():
        raise FileNotFoundError(f"CSV file not found: {path}")

    df = pd.read_csv(path)
    required = {"frame", "point_id", "x", "y"}
    missing_cols = required - set(df.columns)
    if missing_cols:
        raise ValueError(f"CSV missing required columns: {sorted(missing_cols)}")

    df = df.copy()
    df["frame"] = df["frame"].astype(int)
    df["point_id"] = df["point_id"].astype(int)
    df["x"] = df["x"].astype(float)
    df["y"] = df["y"].astype(float)

    frames_sorted = sorted(df["frame"].unique())
    points_sorted = sorted(df["point_id"].unique())
    frame_to_idx = {f: i for i, f in enumerate(frames_sorted)}
    point_to_idx = {p: j for j, p in enumerate(points_sorted)}

    min_f, max_f = min(frames_sorted), max(frames_sorted)
    t_len = max_f - min_f + 1
    n_pts = len(points_sorted)

    trajectories = np.full((t_len, n_pts, 2), np.nan, dtype=np.float64)
    for row in df.itertuples(index=False):
        t_i = int(row.frame) - min_f
        p_j = point_to_idx[int(row.point_id)]
        trajectories[t_i, p_j, 0] = float(row.x)
        trajectories[t_i, p_j, 1] = float(row.y)

    finite_x = df["x"].to_numpy()
    finite_y = df["y"].to_numpy()
    width = int(np.ceil(max(480.0, np.nanmax(finite_x) + 20.0)))
    height = int(np.ceil(max(480.0, np.nanmax(finite_y) + 20.0)))

    meta = {
        "source_path": str(path),
        "n_frames": int(t_len),
        "n_points": int(n_pts),
        "fps": float(fps),
        "width": width,
        "height": height,
        "point_ids": points_sorted,
    }
    return trajectories, meta


def save_trajectories_csv(
    trajectories: np.ndarray,
    output_csv_path: str | Path,
) -> Path:
    """Export (T, N, 2) trajectory array to standard (frame, point_id, x, y) CSV."""
    out = Path(output_csv_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    rows: list[dict[str, Any]] = []
    t_len, n_pts, _ = trajectories.shape
    for f in range(t_len):
        for p in range(n_pts):
            x, y = trajectories[f, p]
            if np.isfinite(x) and np.isfinite(y):
                rows.append({"frame": f, "point_id": p, "x": round(float(x), 4), "y": round(float(y), 4)})
    pd.DataFrame(rows, columns=["frame", "point_id", "x", "y"]).to_csv(out, index=False)
    return out
