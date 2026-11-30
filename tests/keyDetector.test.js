import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSongKey, NOTE_NAMES } from '../public/js/keyDetector.js';

/**
 * Gera um buffer de áudio sintético simulando um acorde/progressão em uma tonalidade.
 */
function createMockAudioBuffer(frequencies, durationSec = 6, sampleRate = 44100) {
  const length = Math.floor(durationSec * sampleRate);
  const data = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let sum = 0;
    for (const freq of frequencies) {
      sum += Math.sin(2 * Math.PI * freq * t);
    }
    data[i] = sum / frequencies.length;
  }

  return {
    sampleRate,
    length,
    getChannelData: () => data,
  };
}

function noteToFreq(noteIndex, octave = 4) {
  const midi = (octave + 1) * 12 + noteIndex;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

test('detecta corretamente tonalidades maiores comuns (Ab, Bb, G, A, C)', () => {
  const majorTests = [
    { name: 'Ab', root: NOTE_NAMES.indexOf('Ab') },
    { name: 'Bb', root: NOTE_NAMES.indexOf('Bb') },
    { name: 'G', root: NOTE_NAMES.indexOf('G') },
    { name: 'A', root: NOTE_NAMES.indexOf('A') },
    { name: 'C', root: NOTE_NAMES.indexOf('C') },
  ];

  for (const { name, root } of majorTests) {
    // Tríade maior com tônica reforçada no grave (oitava 3 e 4) + quinta e terça
    const freqs = [
      noteToFreq(root, 3),
      noteToFreq(root, 4),
      noteToFreq((root + 4) % 12, 4),
      noteToFreq((root + 7) % 12, 4),
    ];
    const buffer = createMockAudioBuffer(freqs);
    const result = detectSongKey([{ key: 'piano', buffer }]);

    assert.equal(result.label, name, `Esperado ${name}, mas detectou ${result.label}`);
  }
});

test('detecta corretamente tonalidade menor (Cm)', () => {
  const root = NOTE_NAMES.indexOf('C');
  const freqs = [
    noteToFreq(root, 3),
    noteToFreq(root, 4),
    noteToFreq((root + 3) % 12, 4), // terça menor (Eb)
    noteToFreq((root + 7) % 12, 4), // quinta (G)
  ];
  const buffer = createMockAudioBuffer(freqs);
  const result = detectSongKey([{ key: 'piano', buffer }]);

  assert.equal(result.label, 'Cm');
});

test('ignora a faixa de bateria (drums) quando há instrumentos harmônicos', () => {
  const abRoot = NOTE_NAMES.indexOf('Ab');
  const pianoBuf = createMockAudioBuffer([
    noteToFreq(abRoot, 3),
    noteToFreq(abRoot, 4),
    noteToFreq((abRoot + 4) % 12, 4),
    noteToFreq((abRoot + 7) % 12, 4),
  ]);
  // Bateria com frequência fixa em C que atrapalharia se não fosse ignorada
  const drumsBuf = createMockAudioBuffer([noteToFreq(0, 3), noteToFreq(0, 4)]);

  const result = detectSongKey([
    { key: 'drums', buffer: drumsBuf },
    { key: 'piano', buffer: pianoBuf },
  ]);

  assert.equal(result.label, 'Ab');
});
