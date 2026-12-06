"""Synthetic 13-point biological motion walker video and ground-truth generator.

Generates a biomechanically plausible lateral-view human point-light walker
with 13 markers:
  0: Head
  1: L_Shoulder, 2: R_Shoulder
  3: L_Elbow,    4: R_Elbow
  5: L_Wrist,    6: R_Wrist
  7: L_Hip,      8: R_Hip
  9: L_Knee,    10: R_Knee
 11: L_Ankle,   12: R_Ankle

Outputs both an MP4 video (white Gaussian-blurred markers on dark background)
and a ground-truth CSV (`frame,point_id,joint_name,x,y`) for CV validation.
"""

from __future__ import annotations

from pathlib import Path
import math
import cv2
import numpy as np
import pandas as pd

JOINT_NAMES = [
    "head",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
]


def synthesize_walker_trajectories(
    n_frames: int = 90,
    fps: float = 30.0,
    width: int = 480,
    height: int = 480,
    gait_freq_hz: float = 1.0,
    scale: float = 1.0,
    seed: int = 42,
) -> tuple[np.ndarray, pd.DataFrame]:
    """Return (T, 13, 2) array of pixel coordinates and ground-truth DataFrame."""
    rng = np.random.default_rng(seed)
    # Slight deterministic phase offset for realism, reproducible via seed
    phase0 = float(rng.uniform(0.0, 0.05))
    cx = width * 0.5
    cy = height * 0.5

    # Anthropometric segment lengths in pixels (scaled)
    s = scale * (min(width, height) / 480.0)
    upper_arm = 48.0 * s
    forearm = 44.0 * s
    thigh = 68.0 * s
    shank = 66.0 * s

    coords = np.zeros((n_frames, 13, 2), dtype=np.float64)
    rows: list[dict] = []

    for f in range(n_frames):
        t = f / fps
        omega = 2.0 * math.pi * gait_freq_hz
        phi = omega * t + phase0

        # Vertical double-frequency pelvic bounce & slight horizontal sway
        bob = -7.0 * s * math.cos(2.0 * phi)
        sway = 4.0 * s * math.sin(phi)

        # Torso & head (slight lateral/depth perspective separation so L/R markers remain distinguishable)
        hip_cx = cx + sway
        hip_cy = cy + 12.0 * s + bob
        sh_cx = cx + sway + 3.0 * s
        sh_cy = cy - 72.0 * s + bob * 0.85

        head_x = sh_cx + 3.0 * s * math.sin(phi)
        head_y = sh_cy - 34.0 * s

        # Slight sagittal/oblique projection offset between left & right sides (keeps 13 points separable)
        l_sh_x, l_sh_y = sh_cx - 10.0 * s, sh_cy - 2.0 * s
        r_sh_x, r_sh_y = sh_cx + 10.0 * s, sh_cy + 2.0 * s
        l_hip_x, l_hip_y = hip_cx - 8.0 * s, hip_cy - 2.0 * s
        r_hip_x, r_hip_y = hip_cx + 8.0 * s, hip_cy + 2.0 * s

        # Helper for 2-link limb kinematics in sagittal plane (facing right: +x forward, +y downward)
        def leg_points(hx: float, hy: float, ph: float) -> tuple[tuple[float, float], tuple[float, float]]:
            # Thigh swings +/- 0.44 rad around vertical downward
            theta_thigh = 0.44 * math.sin(ph) + 0.06 * math.sin(2.0 * ph)
            # Knee flexes backward (negative relative angle) during swing phase
            knee_flex = 0.58 * max(0.0, math.sin(ph - 0.65)) + 0.14
            theta_shank = theta_thigh - knee_flex
            kx = hx + thigh * math.sin(theta_thigh)
            ky = hy + thigh * math.cos(theta_thigh)
            ax = kx + shank * math.sin(theta_shank)
            ay = ky + shank * math.cos(theta_shank)
            return (kx, ky), (ax, ay)

        def arm_points(sx: float, sy: float, ph: float) -> tuple[tuple[float, float], tuple[float, float]]:
            # Arms swing anti-phase to ipsilateral legs
            theta_uarm = 0.42 * math.sin(ph)
            elbow_flex = 0.45 + 0.25 * max(0.0, math.sin(ph + 0.3))
            theta_farm = theta_uarm + elbow_flex
            ex = sx + upper_arm * math.sin(theta_uarm)
            ey = sy + upper_arm * math.cos(theta_uarm)
            wx = ex + forearm * math.sin(theta_farm)
            wy = ey + forearm * math.cos(theta_farm)
            return (ex, ey), (wx, wy)

        l_knee, l_ankle = leg_points(l_hip_x, l_hip_y, phi)
        r_knee, r_ankle = leg_points(r_hip_x, r_hip_y, phi + math.pi)
        l_elbow, l_wrist = arm_points(l_sh_x, l_sh_y, phi + math.pi)
        r_elbow, r_wrist = arm_points(r_sh_x, r_sh_y, phi)

        frame_pts = [
            (head_x, head_y),
            (l_sh_x, l_sh_y),
            (r_sh_x, r_sh_y),
            (l_elbow[0], l_elbow[1]),
            (r_elbow[0], r_elbow[1]),
            (l_wrist[0], l_wrist[1]),
            (r_wrist[0], r_wrist[1]),
            (l_hip_x, l_hip_y),
            (r_hip_x, r_hip_y),
            (l_knee[0], l_knee[1]),
            (r_knee[0], r_knee[1]),
            (l_ankle[0], l_ankle[1]),
            (r_ankle[0], r_ankle[1]),
        ]
        coords[f] = np.array(frame_pts, dtype=np.float64)
        for pid, (px, py) in enumerate(frame_pts):
            rows.append(
                {
                    "frame": f,
                    "point_id": pid,
                    "joint_name": JOINT_NAMES[pid],
                    "x": round(float(px), 4),
                    "y": round(float(py), 4),
                }
            )

    df = pd.DataFrame(rows)
    return coords, df


def render_point_light_video(
    coords: np.ndarray,
    output_video_path: str | Path,
    fps: float = 30.0,
    width: int = 480,
    height: int = 480,
    dot_radius: int = 4,
) -> Path:
    """Render (T, N, 2) trajectories as an MP4 point-light display video."""
    out_path = Path(output_video_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(out_path), fourcc, float(fps), (int(width), int(height)))
    if not writer.isOpened():
        raise RuntimeError(f"Failed to open VideoWriter for {out_path}")

    try:
        for f in range(coords.shape[0]):
            frame = np.zeros((height, width, 3), dtype=np.uint8)
            for p in range(coords.shape[1]):
                x, y = coords[f, p]
                if np.isfinite(x) and np.isfinite(y):
                    cv2.circle(
                        frame,
                        (int(round(x)), int(round(y))),
                        dot_radius,
                        (255, 255, 255),
                        thickness=-1,
                        lineType=cv2.LINE_AA,
                    )
            frame = cv2.GaussianBlur(frame, (3, 3), 0.7)
            writer.write(frame)
    finally:
        writer.release()

    return out_path


def generate_sample_walker_assets(
    output_dir: str | Path = "sample_data",
    seed: int = 42,
    n_frames: int = 90,
    fps: float = 30.0,
) -> dict[str, Path]:
    """Create sample_data/walker_13pt.mp4 and sample_data/walker_13pt_ground_truth.csv."""
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    coords, gt_df = synthesize_walker_trajectories(
        n_frames=n_frames,
        fps=fps,
        width=480,
        height=480,
        gait_freq_hz=1.0,
        scale=1.0,
        seed=seed,
    )
    video_path = out_dir / "walker_13pt.mp4"
    csv_path = out_dir / "walker_13pt_ground_truth.csv"

    render_point_light_video(coords, video_path, fps=fps, width=480, height=480, dot_radius=4)
    gt_df.to_csv(csv_path, index=False)
    return {"video": video_path, "ground_truth_csv": csv_path}


if __name__ == "__main__":
    assets = generate_sample_walker_assets()
    print(f"Generated sample assets: {assets}")
