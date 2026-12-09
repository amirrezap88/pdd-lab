import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveObserverFromClinical, evaluatePddRithmCascade } from './pddRithmMath';

test('Healthy elderly profile produces low severity and high accuracy/d-prime compared to advanced PDD', () => {
  const hc = evaluatePddRithmCascade({
    groupType: 'HC',
    age: 66,
    cognitiveScore: 28,
    diseaseStage: 'H&Y Stage 1',
    medicationState: 'NA',
  });
  const pddSevere = evaluatePddRithmCascade({
    groupType: 'PDD',
    age: 77,
    cognitiveScore: 11,
    diseaseStage: 'H&Y Stage 4',
    medicationState: 'OFF',
  });

  assert.ok(hc.severity < 0.15, `Expected low HC severity, got ${hc.severity}`);
  assert.ok(pddSevere.severity > 0.75, `Expected high PDD severity, got ${pddSevere.severity}`);
  assert.ok(hc.observer.sensory_noise < pddSevere.observer.sensory_noise);
  assert.ok(hc.observer.spatial_integration > pddSevere.observer.spatial_integration);
  assert.ok(hc.estimatedDPrime > pddSevere.estimatedDPrime);
  assert.ok(hc.pQ2Biological > pddSevere.pQ2Biological);
  assert.ok(hc.expectedBaseRtMs < pddSevere.expectedBaseRtMs);
});

test('OFF medication increases PDD severity and sensory noise over ON medication', () => {
  const onMed = deriveObserverFromClinical({
    groupType: 'PDD',
    age: 72,
    cognitiveScore: 17,
    diseaseStage: 'H&Y Stage 3',
    medicationState: 'ON',
  });
  const offMed = deriveObserverFromClinical({
    groupType: 'PDD',
    age: 72,
    cognitiveScore: 17,
    diseaseStage: 'H&Y Stage 3',
    medicationState: 'OFF',
  });

  assert.ok(Math.abs(offMed.severity - onMed.severity - 0.12) < 1e-6);
  assert.ok(offMed.observer.sensory_noise > onMed.observer.sensory_noise);
});
