import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBatchQ1UserPrompt,
  buildParticipantQ1UserPrompt,
  formatGeminiApiError,
  isGeminiApiKeyConfigured,
  parseAndValidateAiQ1Response,
  type ParticipantQ1Context,
} from './aiQ1Prompts.ts';

const sampleParticipant: ParticipantQ1Context = {
  participant_id: 'VIRT-PDD-001',
  group_type: 'PDD',
  age: 76,
  sex: 'مرد',
  education_years: 8,
  cognitive_test_name: 'MoCA',
  cognitive_score: 12,
  disease_stage: 'H&Y Stage 3.5',
  medication_state: 'OFF',
  is_synthetic_test: true,
  severity: 0.78,
  trials: [
    {
      response_id: 101,
      trial_id: 'TRL-VIRT-PDD-001-M00',
      stimulus_id: 'STIM_WALK_RIGHT_SLOW',
      title_fa: 'راه رفتن آهسته راست',
      is_practice: false,
      is_biological: 'biological',
      activity: 'walking',
      speed_category: 'slow',
      direction_screen: 'right',
      ans_q2: 'بله',
      ans_q3: 'آهسته',
      ans_q4: 'راست',
      ans_q5: 'راه رفتن',
    },
    {
      response_id: 106,
      trial_id: 'TRL-VIRT-PDD-001-M01',
      stimulus_id: 'STIM_SCRAMBLED_01',
      title_fa: 'کنترل درهم‌ریخته',
      is_practice: false,
      is_biological: 'scrambled',
      activity: 'walking',
      speed_category: 'medium',
      direction_screen: 'not_applicable',
      ans_q2: 'خیر',
      ans_q3: 'آهسته',
      ans_q4: 'راست',
      ans_q5: 'راه رفتن',
    },
  ],
};

test('buildParticipantQ1UserPrompt and buildBatchQ1UserPrompt embed clinical profiles and perceptual trial outputs', () => {
  const prompt = buildParticipantQ1UserPrompt(sampleParticipant);
  assert.ok(prompt.includes('VIRT-PDD-001'));
  assert.ok(prompt.includes('MoCA=12/30'));
  assert.ok(prompt.includes('H&Y Stage 3.5'));
  assert.ok(prompt.includes('STIM_WALK_RIGHT_SLOW'));
  assert.ok(prompt.includes('"response_id": 101'));
  assert.ok(prompt.includes('"ans_q2_saw_human": "بله"'));

  const hcParticipant: ParticipantQ1Context = {
    ...sampleParticipant,
    participant_id: 'VIRT-HC-001',
    group_type: 'HC',
    cognitive_score: 29,
    trials: [{ ...sampleParticipant.trials[0], response_id: 201 }],
  };
  const batchPrompt = buildBatchQ1UserPrompt([sampleParticipant, hcParticipant]);
  assert.ok(batchPrompt.includes('VIRT-PDD-001'));
  assert.ok(batchPrompt.includes('VIRT-HC-001'));
  assert.ok(batchPrompt.includes('MoCA=29/30'));
});

test('parseAndValidateAiQ1Response validates IDs and rejects malformed or empty output', () => {
  const validJson = JSON.stringify([
    { response_id: 101, free_text_raw: 'فکر می‌کنم یک نفر خیلی آهسته به سمت راست راه می‌رود، ولی تصویر کمی مبهم است.' },
    { response_id: 106, free_text_raw: 'نقطه‌ها بی‌نظم حرکت می‌کنند و شکل آدم نمی‌بینم.' },
  ]);
  const parsed = parseAndValidateAiQ1Response(validJson, sampleParticipant.trials);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].response_id, 101);
  assert.ok(parsed[1].free_text_raw.includes('نقطه‌ها'));

  assert.throws(() => parseAndValidateAiQ1Response('', sampleParticipant.trials));
  assert.throws(() => parseAndValidateAiQ1Response('{bad json', sampleParticipant.trials));
  assert.throws(() => parseAndValidateAiQ1Response('[]', sampleParticipant.trials));
});

test('isGeminiApiKeyConfigured and formatGeminiApiError handle missing/invalid/network/rate-limit cleanly', () => {
  assert.equal(isGeminiApiKeyConfigured(undefined), false);
  assert.equal(isGeminiApiKeyConfigured(''), false);
  assert.equal(isGeminiApiKeyConfigured('MY_GEMINI_API_KEY'), false);
  assert.equal(isGeminiApiKeyConfigured('AIzaSyRealLookingKey123'), true);

  const missing = formatGeminiApiError(new Error('GEMINI_API_KEY_MISSING'));
  assert.equal(missing.status, 400);
  assert.equal(missing.code, 'GEMINI_API_KEY_MISSING');
  assert.equal(missing.vpnRequired, true);
  assert.ok(missing.message.includes('تولید آفلاین'));

  const denied = formatGeminiApiError({ status: 403, message: 'PERMISSION_DENIED' });
  assert.equal(denied.status, 403);
  assert.equal(denied.code, 'PERMISSION_DENIED');
  assert.equal(denied.vpnRequired, true);
  assert.ok(denied.message.includes('فیلترشکن'));

  const net = formatGeminiApiError(new Error('ETIMEDOUT_VPN_OR_NETWORK'));
  assert.equal(net.status, 503);
  assert.equal(net.code, 'VPN_OR_NETWORK_UNREACHABLE');
  assert.equal(net.vpnRequired, true);
  assert.ok(net.message.includes('آفلاین'));

  const quota = formatGeminiApiError({ status: 429, message: 'RESOURCE_EXHAUSTED' });
  assert.equal(quota.status, 429);
  assert.equal(quota.code, 'RATE_LIMIT');
});
