export type PageId =
  | 'dashboard'
  | 'upload'
  | 'motion'
  | 'manipulations'
  | 'observers'
  | 'simulation'
  | 'statistics'
  | 'answers'
  | 'export';

export interface ObserverParameters {
  name: string;
  role: 'healthy' | 'pdd';
  provenance: 'baseline_healthy' | 'hypothetical_preset' | 'empirical_imported' | 'custom';
  provenance_note: string;
  sensory_noise: number;
  motion_sensitivity: number;
  temporal_integration: number;
  spatial_integration: number;
  attention: number;
  decision_uncertainty: number;
}

export interface TrackingQuality {
  source_type: string;
  n_frames: number;
  fps: number;
  width: number;
  height: number;
  n_points_detected_mean: number;
  n_points_tracked: number;
  total_expected_observations: number;
  missing_observations: number;
  missing_frame_rate: number;
  identity_switches: number;
  mean_track_completeness: number;
  is_valid_pld: boolean;
  validity_reasons: string[];
  note: string;
}

export interface StimulusProperties {
  n_frames: number;
  n_points: number;
  fps: number;
  duration_sec: number;
  mean_speed_px_s: number;
  std_speed_px_s: number;
  max_speed_px_s: number;
  mean_accel_px_s2: number;
  std_accel_px_s2: number;
  mean_joint_distance_px: number;
  joint_distance_cv: number;
  mean_cross_correlation: number;
  peak_cross_correlation: number;
  temporal_coordination_index: number;
  motion_coherence: number;
  gait_frequency_hz: number;
  gait_periodicity_strength: number;
  bounding_box: {
    x_min: number;
    x_max: number;
    y_min: number;
    y_max: number;
    width: number;
    height: number;
  };
}

export interface SDTMetrics {
  condition_id: string;
  condition_label: string;
  observer_name: string;
  observer_role: string;
  task_mode: string;
  n_trials: number;
  accuracy: number;
  hit_rate: number;
  false_alarm_rate: number;
  d_prime: number;
  criterion: number;
  mean_posterior_signal: number;
  mean_posterior_noise: number;
  is_hypothetical: boolean;
  simulation_label: string;
}

export interface AnswerItem {
  id: string;
  title: string;
  category: string;
  prompt: string;
  answer: string;
  numbers_table: Array<Record<string, string | number>>;
  figure: string | null;
}

export interface RealBehavioralData {
  source_name: string;
  group_label: string;
  condition_id: string;
  accuracy?: number | null;
  d_prime?: number | null;
  n_participants?: number | null;
  notes: string;
}

export interface SimulationReport {
  config: {
    source_label: string;
    input_path: string;
    output_dir: string;
    seed: number;
    n_trials: number;
    task_mode: string;
    n_bootstrap: number;
  };
  tracking_quality: TrackingQuality;
  stimulus_properties: StimulusProperties;
  healthy_params: ObserverParameters;
  pdd_params: ObserverParameters;
  healthy_baseline_sdt: SDTMetrics;
  pdd_baseline_sdt: SDTMetrics;
  comparison_stats: {
    n_bootstrap: number;
    healthy_accuracy: number;
    healthy_accuracy_ci95: [number, number];
    pdd_accuracy: number;
    pdd_accuracy_ci95: [number, number];
    accuracy_diff_healthy_minus_pdd: number;
    accuracy_diff_ci95: [number, number];
    healthy_d_prime: number;
    healthy_d_prime_ci95: [number, number];
    pdd_d_prime: number;
    pdd_d_prime_ci95: [number, number];
    d_prime_diff_healthy_minus_pdd: number;
    d_prime_diff_ci95: [number, number];
    cohens_d: number;
    consistent_with_reduction_hypothesis: boolean;
  };
  manipulation_rows: Array<{
    condition_id: string;
    condition_label: string;
    healthy_accuracy: number;
    pdd_accuracy: number;
    accuracy_gap: number;
    healthy_d_prime: number;
    pdd_d_prime: number;
    d_prime_gap: number;
  }>;
  psychometric_sweeps: Record<
    string,
    {
      title: string;
      unit: string;
      healthy_threshold: number;
      pdd_threshold: number;
      threshold_shift_pdd_minus_healthy: number;
    }
  >;
  sensitivity_rows: Array<{
    parameter: string;
    label: string;
    healthy_value: number;
    pdd_value: number;
    individual_lesion_d_prime_gap: number;
    rescue_d_prime_gap_reduction: number;
    sensitivity_score: number;
  }>;
  real_behavioral_data: RealBehavioralData[];
  answers: AnswerItem[];
  answers_fa?: AnswerItem[];
  trajectories_preview: number[][][];
  kinematics_series: {
    speed_per_frame: number[];
    accel_per_frame: number[];
    freqs_hz: number[];
    power_spectrum: number[];
  };
  artifacts: {
    tracked_trajectories_csv: string;
    pdf_report: string;
    markdown_report: string;
    json_report: string;
    pdf_report_fa?: string;
    markdown_report_fa?: string;
    html_report_fa?: string;
    figures: Record<string, string>;
    csv_tables: Record<string, string>;
  };
}

export interface ElectronAPI {
  isElectron: true;
  getDefaults: () => Promise<any>;
  previewInput: (inputPath: string) => Promise<any>;
  uploadFile: (filename: string, base64: string) => Promise<any>;
  parseObserverParams: (filename: string, content: string) => Promise<ObserverParameters>;
  manipulate: (payload: {
    inputPath: string;
    manipulationId: string;
    params: Record<string, unknown>;
    seed: number;
  }) => Promise<any>;
  runSimulation: (payload: Record<string, unknown>) => Promise<SimulationReport>;
  saveArtifact: (kind: string, filename?: string) => Promise<{ saved: boolean; canceled?: boolean; filePath?: string }>;
  openDataFolder: () => Promise<string>;
  getAppInfo: () => Promise<{ version: string; userData: string; logPath: string; isPackaged: boolean }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

