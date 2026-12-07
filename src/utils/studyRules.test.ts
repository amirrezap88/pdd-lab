import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkParticipantEligibility,
  computeCohortProgressPct,
  computeReactionTimeMs,
  formatMsAsSeconds,
} from './studyRules.ts';

test('checkParticipantEligibility blocks missing consent and PDD without legal/clinical signoff', () => {
  const noConsent = checkParticipantEligibility({
    group_type: 'HC',
    consent_confirmed: false,
    legal_rep_consent: false,
    clinical_diagnosis_confirmed: false,
  });
  assert.equal(noConsent.eligible, false);
  assert.ok(noConsent.reasonFa);

  const pddIncomplete = checkParticipantEligibility({
    group_type: 'PDD',
    consent_confirmed: true,
    legal_rep_consent: false,
    clinical_diagnosis_confirmed: false,
  });
  assert.equal(pddIncomplete.eligible, false);

  const pddReady = checkParticipantEligibility({
    group_type: 'PDD',
    consent_confirmed: true,
    legal_rep_consent: true,
    clinical_diagnosis_confirmed: true,
  });
  assert.equal(pddReady.eligible, true);
});

test('computeReactionTimeMs measures strictly post-question latency', () => {
  assert.equal(computeReactionTimeMs(1000, 2450.567), 1450.57);
  assert.equal(computeReactionTimeMs(0, 2450), null);
  assert.equal(computeReactionTimeMs(3000, 2000), null);
});

test('computeCohortProgressPct supports configurable 5 vs 20 targets', () => {
  const pcts = computeCohortProgressPct({
    target_hc: 5,
    target_pdd: 20,
    target_total: 25,
    enrolled_hc: 5,
    enrolled_pdd: 10,
    enrolled_total: 15,
    synthetic_test_count: 4,
  });
  assert.deepEqual(pcts, { hcPct: 100, pddPct: 50, totalPct: 60 });
  assert.equal(formatMsAsSeconds(1840), '1.84s');
  assert.equal(formatMsAsSeconds(null), '—');
});
