"""Structured scientific data schemas enforcing separation of concerns:
1. StimulusProperties: physical / kinematic properties of the stimulus & CV tracking quality.
2. ObserverParameters: computational model parameters + provenance metadata.
3. ModelPredictions: simulated observer outputs (always tagged hypothetical unless calibrated).
4. RealBehavioralData: optional user-imported empirical human measurements.
"""

from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Any, Literal, Optional


ProvenanceType = Literal["baseline_healthy", "hypothetical_preset", "empirical_imported", "custom"]


@dataclass
class TrackingQuality:
    """Computer-vision extraction metrics (never to be interpreted as perceptual deficits)."""

    source_type: str  # "video" or "csv"
    n_frames: int
    fps: float
    width: int
    height: int
    n_points_detected_mean: float
    n_points_tracked: int
    total_expected_observations: int
    missing_observations: int
    missing_frame_rate: float
    identity_switches: int
    mean_track_completeness: float
    is_valid_pld: bool
    validity_reasons: list[str] = field(default_factory=list)
    note: str = (
        "Tracking quality reflects computer-vision detection/assignment performance only, "
        "not biological or clinical perceptual ability."
    )

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class StimulusProperties:
    """Physical and kinematic properties computed from extracted trajectories."""

    n_frames: int
    n_points: int
    fps: float
    duration_sec: float
    mean_speed_px_s: float
    std_speed_px_s: float
    max_speed_px_s: float
    mean_accel_px_s2: float
    std_accel_px_s2: float
    mean_joint_distance_px: float
    joint_distance_cv: float
    mean_cross_correlation: float
    peak_cross_correlation: float
    temporal_coordination_index: float
    motion_coherence: float
    gait_frequency_hz: float
    gait_periodicity_strength: float
    bounding_box: dict[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ObserverParameters:
    """Computational observer parameters with explicit scientific provenance."""

    name: str
    role: Literal["healthy", "pdd"]
    provenance: ProvenanceType
    provenance_note: str
    sensory_noise: float
    motion_sensitivity: float
    temporal_integration: float
    spatial_integration: float
    attention: float
    decision_uncertainty: float

    def clamp_and_validate(self) -> "ObserverParameters":
        return ObserverParameters(
            name=self.name,
            role=self.role,
            provenance=self.provenance,
            provenance_note=self.provenance_note,
            sensory_noise=float(max(0.01, min(2.0, self.sensory_noise))),
            motion_sensitivity=float(max(0.05, min(2.0, self.motion_sensitivity))),
            temporal_integration=float(max(0.05, min(1.0, self.temporal_integration))),
            spatial_integration=float(max(0.05, min(1.0, self.spatial_integration))),
            attention=float(max(0.05, min(1.0, self.attention))),
            decision_uncertainty=float(max(0.01, min(2.0, self.decision_uncertainty))),
        )

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class SDTMetrics:
    """Signal Detection Theory & Bayesian decision summary for one observer on one condition."""

    condition_id: str
    condition_label: str
    observer_name: str
    observer_role: str
    task_mode: str
    n_trials: int
    accuracy: float
    hit_rate: float
    false_alarm_rate: float
    d_prime: float
    criterion: float
    mean_posterior_signal: float
    mean_posterior_noise: float
    is_hypothetical: bool
    simulation_label: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class RealBehavioralData:
    """Container for optionally imported real human behavioral measurements (never fabricated)."""

    source_name: str
    group_label: str
    condition_id: str
    accuracy: Optional[float] = None
    d_prime: Optional[float] = None
    n_participants: Optional[int] = None
    notes: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
