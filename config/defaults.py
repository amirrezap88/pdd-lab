"""Default parameters, hypothetical PDD presets, and reproducibility constants.

All PDD presets are explicitly marked as HYPOTHETICAL ASSUMPTIONS, NOT CLINICAL FACTS.
"""

from __future__ import annotations

from dataclasses import asdict
from data.schemas import ObserverParameters

DEFAULT_SEED: int = 42
DEFAULT_N_TRIALS: int = 200
DEFAULT_TASK_MODE: str = "2afc"  # "2afc" or "yes_no"
DEFAULT_BOOTSTRAP_SAMPLES: int = 1000

DEFAULT_TRACKING_CONFIG = {
    "intensity_threshold": 90,
    "min_blob_area": 3.0,
    "max_blob_area": 500.0,
    "max_link_distance": 45.0,
    "max_gap_frames": 5,
    "min_track_length_ratio": 0.35,
}

HEALTHY_BASELINE_PARAMS = ObserverParameters(
    name="Healthy Observer",
    role="healthy",
    provenance="baseline_healthy",
    provenance_note="Computational baseline reference parameters (not empirical human norms).",
    sensory_noise=0.14,
    motion_sensitivity=1.00,
    temporal_integration=0.92,
    spatial_integration=0.92,
    attention=0.96,
    decision_uncertainty=0.10,
)

# All PDD presets are strictly hypothetical computational parameterizations.
PDD_HYPOTHETICAL_PRESETS: dict[str, ObserverParameters] = {
    "mild": ObserverParameters(
        name="PDD (Hypothetical Mild)",
        role="pdd",
        provenance="hypothetical_preset",
        provenance_note="HYPOTHETICAL SIMULATION - ASSUMED PARAMETERS, NOT CLINICAL FACTS.",
        sensory_noise=0.20,
        motion_sensitivity=0.86,
        temporal_integration=0.82,
        spatial_integration=0.84,
        attention=0.90,
        decision_uncertainty=0.14,
    ),
    "moderate": ObserverParameters(
        name="PDD (Hypothetical Moderate)",
        role="pdd",
        provenance="hypothetical_preset",
        provenance_note="HYPOTHETICAL SIMULATION - ASSUMED PARAMETERS, NOT CLINICAL FACTS.",
        sensory_noise=0.28,
        motion_sensitivity=0.72,
        temporal_integration=0.66,
        spatial_integration=0.72,
        attention=0.80,
        decision_uncertainty=0.20,
    ),
    "strong": ObserverParameters(
        name="PDD (Hypothetical Strong)",
        role="pdd",
        provenance="hypothetical_preset",
        provenance_note="HYPOTHETICAL SIMULATION - ASSUMED PARAMETERS, NOT CLINICAL FACTS.",
        sensory_noise=0.40,
        motion_sensitivity=0.55,
        temporal_integration=0.48,
        spatial_integration=0.56,
        attention=0.66,
        decision_uncertainty=0.28,
    ),
}

MANIPULATION_CONDITIONS = [
    {"id": "original", "label": "Intact Biological Motion", "params": {}},
    {"id": "spatial_scramble", "label": "Spatial Scrambling", "params": {"scramble_scale": 1.0}},
    {"id": "temporal_scramble", "label": "Temporal Scrambling", "params": {"mode": "frame_shuffle"}},
    {"id": "spatial_noise", "label": "Spatial Noise (sigma=12 px)", "params": {"noise_std_px": 12.0}},
    {"id": "temporal_noise", "label": "Temporal Noise (jitter=0.45)", "params": {"temporal_jitter": 0.45}},
    {"id": "point_removal", "label": "Point Removal (45%)", "params": {"removal_fraction": 0.45}},
    {"id": "speed_change", "label": "Speed Manipulation (2.0x)", "params": {"speed_factor": 2.0}},
    {"id": "short_duration", "label": "Short Duration (0.50 s)", "params": {"duration_sec": 0.50}},
    {"id": "long_duration", "label": "Long Duration (2.50 s)", "params": {"duration_sec": 2.50}},
]

PSYCHOMETRIC_GRIDS = {
    "spatial_noise_px": [0.0, 6.0, 12.0, 20.0, 28.0, 38.0, 50.0, 65.0, 85.0],
    "point_removal_fraction": [0.0, 0.1, 0.2, 0.35, 0.5, 0.65, 0.78, 0.88],
    "duration_sec": [0.12, 0.20, 0.32, 0.48, 0.70, 1.00, 1.50, 2.40],
}


def presets_as_dict() -> dict:
    return {
        "healthy": asdict(HEALTHY_BASELINE_PARAMS),
        "pdd_presets": {k: asdict(v) for k, v in PDD_HYPOTHETICAL_PRESETS.items()},
    }
