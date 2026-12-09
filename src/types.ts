export type PageId =
  | 'dashboard'
  | 'guide'
  | 'upload'
  | 'motion'
  | 'manipulations'
  | 'observers'
  | 'pdd_rithm'
  | 'simulation'
  | 'statistics'
  | 'answers'
  | 'export'
  | 'study_stimuli'
  | 'study_participants'
  | 'study_ai_q1'
  | 'study_experiment'
  | 'study_analysis'
  | 'study_comparison'
  | 'study_settings';

export type ActorRole = 'researcher' | 'experimenter' | 'analyst' | 'principal_investigator';

export interface StudyQuestionConfig {
  id: string;
  order: number;
  text: string;
  type: 'open_text' | 'single_choice';
  required: boolean;
  options: string[];
  applicable_filter: string;
}

export interface StudySettings {
  study_id: string;
  protocol_version: string;
  analysis_version: string;
  target_hc: number;
  target_pdd: number;
  experiment_instructions_fa: string;
  questions: StudyQuestionConfig[];
  speed_slow_max_hz: number;
  speed_fast_min_hz: number;
  speed_threshold_note: string;
  allow_replay: boolean;
  max_replays: number;
  practice_enabled: boolean;
  rt_min_ms: number;
  rt_max_ms: number;
  iqr_multiplier: number;
  timing_precision_disclaimer: string;
  ethics_protocol_note: string;
  updated_at: string;
}

export interface RecruitmentProgress {
  target_hc: number;
  target_pdd: number;
  target_total: number;
  enrolled_hc: number;
  enrolled_pdd: number;
  enrolled_total: number;
  synthetic_test_count: number;
}

export interface StimulusCorrectAnswer {
  correct_value: string;
  is_applicable: boolean;
  scoring_rule: string;
  notes: string;
}

export interface LibraryStimulus {
  stimulus_id: string;
  version: string;
  title_fa: string;
  source_type: string;
  file_path: string;
  csv_path: string;
  is_biological: 'biological' | 'scrambled' | 'non_bio_control';
  coherence: string;
  activity: string;
  direction_screen: string;
  speed_category: string;
  gait_freq_hz: number;
  mean_speed_px_s: number;
  fps: number;
  width: number;
  height: number;
  duration_sec: number;
  n_frames: number;
  n_points: number;
  dot_radius: number;
  license_source: string;
  validation_status: 'validated' | 'pilot_only' | 'draft';
  is_pilot_tested: boolean;
  active: boolean;
  kinematics: Record<string, any>;
  tracking_quality: Record<string, any>;
  trajectories_preview?: number[][][];
  correct_answers?: Record<string, StimulusCorrectAnswer>;
}

export interface DesignBalanceReport {
  total_validated_stimuli: number;
  biological_count: number;
  control_non_biological_count: number;
  is_factorial_balanced: boolean;
  has_controls: boolean;
  meets_minimum_10_stimuli: boolean;
  cells: Array<{
    activity: string;
    speed_category: string;
    direction_screen: string;
    count: number;
    stimulus_ids: string[];
  }>;
  missing_cells: string[];
  warnings: string[];
}

export interface StudyParticipant {
  participant_id: string;
  group_type: 'HC' | 'PDD';
  age: number | null;
  sex: string;
  education_years: number | null;
  handedness: string;
  clinical_diagnosis_confirmed: boolean;
  cognitive_test_name: string;
  cognitive_score: number | null;
  disease_stage: string;
  medication_state: string;
  consent_confirmed: boolean;
  consent_version: string;
  consent_date: string;
  legal_rep_consent: boolean;
  ethics_approval_status: 'approved' | 'pending' | 'exempt';
  is_synthetic_test: boolean;
  notes: string;
  created_at: string;
  restricted_pii?: {
    hospital_record_code: string;
    restricted_label: string;
    contact_restricted: string;
    updated_at: string;
  } | null;
  sessions: Array<{
    session_id: string;
    status: string;
    started_at: string;
    completed_at: string;
    random_seed: number;
    current_trial_index: number;
    n_stimuli: number;
  }>;
}

export interface ParticipantSafeStimulus {
  stimulus_id: string;
  fps: number;
  width: number;
  height: number;
  duration_sec: number;
  n_frames: number;
  n_points: number;
  dot_radius: number;
  trajectories_preview: number[][][];
}

export interface ExperimentSessionState {
  session_id: string;
  participant_id: string;
  protocol_version: string;
  study_id: string;
  status: 'in_progress' | 'paused' | 'completed' | 'aborted';
  random_seed: number;
  practice_enabled: boolean;
  practice_completed: boolean;
  practice_stimuli: ParticipantSafeStimulus[];
  main_stimuli: ParticipantSafeStimulus[];
  completed_main_trials: number;
  completed_practice_trials: number;
  current_trial_index: number;
  instructions_fa: string;
  questions: StudyQuestionConfig[];
  allow_replay: boolean;
  max_replays: number;
  timing_precision_disclaimer: string;
  started_at: string;
  completed_at: string;
}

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
  studyAction: (action: string, payload?: Record<string, unknown>, actorRole?: string) => Promise<any>;
  studyUploadStimulus: (
    filename: string,
    base64: string,
    metadata: Record<string, unknown>,
    actorRole?: string
  ) => Promise<any>;
  saveStudyExport: (kind: string, filename?: string) => Promise<{ saved: boolean; canceled?: boolean; filePath?: string }>;
  openDataFolder: () => Promise<string>;
  getAppInfo: () => Promise<{ version: string; userData: string; logPath: string; isPackaged: boolean }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

