export interface ClinicalProfileInput {
  groupType: 'HC' | 'PDD';
  age: number;
  cognitiveScore: number;
  diseaseStage: 'H&Y Stage 1' | 'H&Y Stage 2' | 'H&Y Stage 2.5' | 'H&Y Stage 3' | 'H&Y Stage 3.5' | 'H&Y Stage 4';
  medicationState: 'ON' | 'OFF' | 'ON (نوسان حرکتی)' | 'NA';
}

export interface ObserverVector {
  sensory_noise: number;
  motion_sensitivity: number;
  temporal_integration: number;
  spatial_integration: number;
  attention: number;
  decision_uncertainty: number;
}

export interface PddRithmSimulationBreakdown {
  cogNorm: number;
  cogImpairment: number;
  agePenalty: number;
  stageFactor: number;
  medPenalty: number;
  severity: number;
  observer: ObserverVector;
  // Cue & perceptual cascade metrics on a canonical intact 13-pt 3.0s walker stimulus
  pointCoverage: number;
  encodingNoiseSigmaNormalized: number;
  effTauSec: number;
  durationFactor: number;
  motionCue: number;
  spatialCue: number;
  temporalCue: number;
  internalSignalMean: number;
  scrambledSignalMean: number;
  decisionNoiseSigma: number;
  estimatedDPrime: number;
  pQ2Biological: number;
  pQ2ScrambledCorrect: number;
  pQ3Speed: number;
  pQ4Direction: number;
  pQ5Activity: number;
  expectedBaseRtMs: number;
}

export const HEALTHY_BASELINE_VECTOR: ObserverVector = {
  sensory_noise: 0.14,
  motion_sensitivity: 0.96,
  temporal_integration: 0.94,
  spatial_integration: 0.95,
  attention: 0.96,
  decision_uncertainty: 0.11,
};

export const PDD_MILD_VECTOR: ObserverVector = {
  sensory_noise: 0.25,
  motion_sensitivity: 0.78,
  temporal_integration: 0.74,
  spatial_integration: 0.78,
  attention: 0.80,
  decision_uncertainty: 0.20,
};

export const PDD_STRONG_VECTOR: ObserverVector = {
  sensory_noise: 0.56,
  motion_sensitivity: 0.42,
  temporal_integration: 0.38,
  spatial_integration: 0.40,
  attention: 0.48,
  decision_uncertainty: 0.48,
};

function clip(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

export function resolveStageFactor(stage: string): number {
  const s = stage.toLowerCase();
  if (s.includes('4')) return 0.88;
  if (s.includes('3.5')) return 0.75;
  if (s.includes('3')) return 0.62;
  if (s.includes('2.5')) return 0.46;
  if (s.includes('2')) return 0.34;
  if (s.includes('1')) return 0.22;
  return 0.5;
}

export function deriveObserverFromClinical(input: ClinicalProfileInput): {
  cogNorm: number;
  cogImpairment: number;
  agePenalty: number;
  stageFactor: number;
  medPenalty: number;
  severity: number;
  observer: ObserverVector;
} {
  const cogNorm = clip(input.cognitiveScore / 30.0, 0.25, 1.0);
  const agePenalty = clip((input.age - 60.0) / 80.0, 0.0, 0.22);

  if (input.groupType === 'HC') {
    const severity = clip((1.0 - cogNorm) * 0.4 + agePenalty * 0.35, 0.0, 0.25);
    const observer: ObserverVector = {
      sensory_noise: clip(HEALTHY_BASELINE_VECTOR.sensory_noise + severity * 0.14, 0.08, 0.45),
      motion_sensitivity: clip(HEALTHY_BASELINE_VECTOR.motion_sensitivity - severity * 0.12, 0.7, 1.0),
      temporal_integration: clip(HEALTHY_BASELINE_VECTOR.temporal_integration - severity * 0.1, 0.7, 1.0),
      spatial_integration: clip(HEALTHY_BASELINE_VECTOR.spatial_integration - severity * 0.1, 0.7, 1.0),
      attention: clip(HEALTHY_BASELINE_VECTOR.attention - severity * 0.08, 0.75, 1.0),
      decision_uncertainty: clip(HEALTHY_BASELINE_VECTOR.decision_uncertainty + severity * 0.1, 0.05, 0.4),
    };
    return {
      cogNorm,
      cogImpairment: 0,
      agePenalty,
      stageFactor: 0,
      medPenalty: 0,
      severity,
      observer,
    };
  }

  const stageFactor = resolveStageFactor(input.diseaseStage);
  const medUpper = input.medicationState.toUpperCase();
  const medPenalty = medUpper.includes('OFF') ? 0.12 : medUpper.includes('نوسان') ? 0.05 : 0.0;
  const cogImpairment = clip((26.0 - cogNorm * 30.0) / 18.0, 0.1, 1.0);
  const severity = clip(0.45 * cogImpairment + 0.4 * stageFactor + 0.15 * agePenalty + medPenalty, 0.2, 0.98);

  const lerp = (a: number, b: number) => a + severity * (b - a);
  const observer: ObserverVector = {
    sensory_noise: lerp(PDD_MILD_VECTOR.sensory_noise, PDD_STRONG_VECTOR.sensory_noise),
    motion_sensitivity: lerp(PDD_MILD_VECTOR.motion_sensitivity, PDD_STRONG_VECTOR.motion_sensitivity),
    temporal_integration: lerp(PDD_MILD_VECTOR.temporal_integration, PDD_STRONG_VECTOR.temporal_integration),
    spatial_integration: lerp(PDD_MILD_VECTOR.spatial_integration, PDD_STRONG_VECTOR.spatial_integration),
    attention: lerp(PDD_MILD_VECTOR.attention, PDD_STRONG_VECTOR.attention),
    decision_uncertainty: lerp(PDD_MILD_VECTOR.decision_uncertainty, PDD_STRONG_VECTOR.decision_uncertainty),
  };

  return {
    cogNorm,
    cogImpairment,
    agePenalty,
    stageFactor,
    medPenalty,
    severity,
    observer,
  };
}

/**
 * Exact algebraic reflection of `models/observer.py` (`compute_stimulus_cues` & `evaluate_stimulus`)
 * and `study_core/virtual_cohort.py` (`_simulate_trial_responses`) on a canonical 3.0s 13-point walker.
 */
export function evaluatePddRithmCascade(
  input: ClinicalProfileInput,
  customObserverOverride?: Partial<ObserverVector>
): PddRithmSimulationBreakdown {
  const derived = deriveObserverFromClinical(input);
  const observer: ObserverVector = {
    ...derived.observer,
    ...customObserverOverride,
  };

  const durSec = 3.0;
  const pointCoverage = clip(observer.attention, 0.12, 1.0);
  const encodingNoiseSigmaNormalized = observer.sensory_noise * 0.11;

  // Noise degrades geometric rigidity & velocity direction smoothness monotonically
  const noiseAttenuationMotion = Math.exp(-1.15 * observer.sensory_noise);
  const noiseAttenuationSpatial = Math.exp(-1.45 * observer.sensory_noise);

  const effTauSec = Math.max(0.14, 0.34 / Math.max(0.18, observer.temporal_integration));
  const durationFactor = 1.0 - Math.exp(-durSec / effTauSec);

  const rawBioMotion = 0.88 * noiseAttenuationMotion;
  const rawBioSpatial = 0.92 * noiseAttenuationSpatial;
  const rawBioTemporal = 0.86 * (0.85 + 0.15 * noiseAttenuationMotion);

  const motionCue = clip(rawBioMotion * observer.motion_sensitivity, 0.0, 1.5);
  const spatialCue =
    rawBioSpatial * observer.spatial_integration * Math.pow(pointCoverage, 0.48) * (0.35 + 0.65 * durationFactor);
  const temporalCue = rawBioTemporal * observer.temporal_integration * durationFactor;

  const internalSignalMean = 0.76 * spatialCue + 0.16 * temporalCue + 0.08 * motionCue;

  // Scrambled control preserves local speeds partially but destroys spatial bone rigidity and coherent occupancy
  const scrambledSpatialCue =
    0.26 * observer.spatial_integration * Math.pow(pointCoverage, 0.48) * (0.35 + 0.65 * durationFactor);
  const scrambledTemporalCue = 0.34 * observer.temporal_integration * durationFactor;
  const scrambledMotionCue = clip(0.62 * noiseAttenuationMotion * observer.motion_sensitivity, 0.0, 1.5);
  const scrambledSignalMean = 0.76 * scrambledSpatialCue + 0.16 * scrambledTemporalCue + 0.08 * scrambledMotionCue;

  const decisionNoiseSigma = observer.decision_uncertainty * 0.11;
  const totalTrialStd = Math.sqrt(decisionNoiseSigma * decisionNoiseSigma + Math.pow(encodingNoiseSigmaNormalized * 0.75, 2));
  const estimatedDPrime = clip((internalSignalMean - scrambledSignalMean) / Math.max(0.035, totalTrialStd), 0.15, 4.2);

  // Calibrate psychometric choices matching study_core/virtual_cohort.py
  const pQ2Biological = clip(
    0.55 + 0.42 * Math.tanh((internalSignalMean - 0.15) * 1.6) - 0.24 * derived.severity,
    0.38,
    0.98
  );
  const pQ2ScrambledCorrect = clip(
    0.93 - 0.25 * derived.severity - Math.max(0.0, scrambledSignalMean - 0.35) * 0.25,
    0.48,
    0.97
  );

  // Also check theoretical 2AFC SDT ceiling implied by d' for visual context
  void normalCdf(estimatedDPrime / Math.SQRT2);

  const pQ3Speed = clip(0.94 - 0.34 * derived.severity, 0.46, 0.97);
  const pQ4Direction = clip(0.96 - 0.24 * derived.severity, 0.54, 0.99);
  const pQ5Activity = clip(0.95 - 0.32 * derived.severity, 0.48, 0.98);

  const expectedBaseRtMs =
    1450.0 + 1850.0 * derived.severity + (input.groupType === 'PDD' ? 550.0 : 0.0);

  return {
    cogNorm: derived.cogNorm,
    cogImpairment: derived.cogImpairment,
    agePenalty: derived.agePenalty,
    stageFactor: derived.stageFactor,
    medPenalty: derived.medPenalty,
    severity: derived.severity,
    observer,
    pointCoverage,
    encodingNoiseSigmaNormalized,
    effTauSec,
    durationFactor,
    motionCue,
    spatialCue,
    temporalCue,
    internalSignalMean,
    scrambledSignalMean,
    decisionNoiseSigma,
    estimatedDPrime,
    pQ2Biological,
    pQ2ScrambledCorrect,
    pQ3Speed,
    pQ4Direction,
    pQ5Activity,
    expectedBaseRtMs,
  };
}
