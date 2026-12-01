import test from 'node:test';
import assert from 'node:assert/strict';
import { detectBpm, detectLeadingSilenceSeconds } from '../public/js/bpmDetector.js';

function createClickTrackBuffer(bpm, durationSec = 20, sampleRate = 44100) {
  const length = Math.floor(durationSec * sampleRate);
  const data = new Float32Array(length);
  const beatIntervalSamples = Math.floor((60 / bpm) * sampleRate);

  for (let pos = 0; pos < length; pos += beatIntervalSamples) {
    // Pulso percussivo curto de 20ms
    const pulseLen = Math.min(Math.floor(sampleRate * 0.02), length - pos);
    for (let i = 0; i < pulseLen; i++) {
      const env = 1 - i / pulseLen;
      data[pos + i] = env * Math.sin((2 * Math.PI * 120 * i) / sampleRate);
    }
  }

  return {
    sampleRate,
    length,
    getChannelData: () => data,
  };
}

test('detecta corretamente BPMs comuns (75, 100, 128 BPM)', () => {
  for (const targetBpm of [75, 100, 128]) {
    const buffer = createClickTrackBuffer(targetBpm);
    const detected = detectBpm([{ key: 'drums', buffer }]);
    assert.ok(
      Math.abs(detected - targetBpm) <= 2,
      `Esperado ~${targetBpm} BPM, mas detectou ${detected} BPM`
    );
  }
});

test('detecta silêncio inicial antes da entrada da música', () => {
  const sampleRate = 44100;
  const data = new Float32Array(sampleRate * 3);
  // 1.0 segundo de silêncio, depois sinal
  for (let i = sampleRate; i < data.length; i++) {
    data[i] = 0.5;
  }
  const buffer = { sampleRate, length: data.length, getChannelData: () => data };
  const offset = detectLeadingSilenceSeconds([{ key: 'drums', buffer }]);
  assert.ok(Math.abs(offset - 1.0) < 0.02, `Esperado ~1.0s, mas retornou ${offset}s`);
});
