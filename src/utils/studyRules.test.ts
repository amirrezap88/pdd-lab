import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkParticipantEligibility,
  computeCohortProgressPct,
  computeReactionTimeMs,
  formatMsAsSeconds,
  resolveInitialSyntheticScope,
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

test('computeCohortProgressPct supports 5 HC vs 25 PDD targets and synthetic scope detection', () => {
  const pcts = computeCohortProgressPct({
    target_hc: 5,
    target_pdd: 25,
    target_total: 30,
    enrolled_hc: 5,
    enrolled_pdd: 10,
    enrolled_total: 15,
    synthetic_test_count: 30,
  });
  assert.deepEqual(pcts, { hcPct: 100, pddPct: 40, totalPct: 50 });
  assert.equal(formatMsAsSeconds(1840), '1.84s');
  assert.equal(formatMsAsSeconds(null), '—');
  assert.equal(resolveInitialSyntheticScope({ enrolled_total: 0, synthetic_test_count: 30 }), true);
  assert.equal(resolveInitialSyntheticScope({ enrolled_total: 2, synthetic_test_count: 30 }), false);
});
