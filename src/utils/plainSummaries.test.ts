import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBehavioralPlainHighlights } from './plainSummaries';

test('buildBehavioralPlainHighlights handles empty cohort safely', () => {
  const res = buildBehavioralPlainHighlights([], [], false);
  assert.match(res.headline, /ثبت نشده/);
  assert.equal(res.bullets.length, 1);
});

test('buildBehavioralPlainHighlights produces plain Persian comparison bullets with significant p-value', () => {
  const res = buildBehavioralPlainHighlights(
    [
      { question_id: 'q2', hc_n_subjects: 5, pdd_n_subjects: 25, hc_mean: 0.9, pdd_mean: 0.62, p_value: 0.004 },
      { question_id: 'q5', hc_n_subjects: 5, pdd_n_subjects: 25, hc_mean: 0.85, pdd_mean: 0.58, p_value: 0.01 },
    ],
    [{ question_id: 'q2', hc_n_subjects: 5, pdd_n_subjects: 25, hc_median: 1850, pdd_median: 3420, p_value: 0.003 }],
    true
  );
  assert.match(res.headline, /25 بیمار/);
  assert.match(res.bullets[0], /90\.0[%٪]/);
  assert.match(res.bullets[0], /62\.0[%٪]/);
  assert.match(res.bullets[1], /1\.85 ثانیه/);
  assert.match(res.bullets[1], /3\.42 ثانیه/);
  assert.match(res.significanceNote, /معنادار است/);
});

test('buildBehavioralPlainHighlights dynamically reflects custom researcher cohort sizes', () => {
  const res = buildBehavioralPlainHighlights(
    [{ question_id: 'q2', hc_n_subjects: 12, pdd_n_subjects: 18, hc_mean: 0.92, pdd_mean: 0.65, p_value: 0.002 }],
    [{ question_id: 'q2', hc_n_subjects: 12, pdd_n_subjects: 18, hc_median: 1700, pdd_median: 3100, p_value: 0.004 }],
    false
  );
  assert.match(res.headline, /18 بیمار PDD در برابر 12 فرد سالم/);
  assert.match(res.bullets[0], /12 فرد سالم/);
  assert.match(res.bullets[0], /18 بیمار PDD/);
});
