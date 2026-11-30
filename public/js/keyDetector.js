/**
 * Nomes das 12 notas musicais (padrão prático para músicos: A, Bb, B, C, C#...)
 */
export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Perfis de Krumhansl-Schmuckler para tonalidades Maiores e Menores
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * Calcula a energia de uma frequência específica usando o algoritmo de Goertzel exato.
 */
function goertzelMagnitude(samples, sampleRate, targetFreq) {
  const omega = (2 * Math.PI * targetFreq) / sampleRate;
  const coeff = 2 * Math.cos(omega);

  let q0 = 0;
  let q1 = 0;
  let q2 = 0;

  for (let i = 0; i < samples.length; i++) {
    q0 = coeff * q1 - q2 + samples[i];
    q2 = q1;
    q1 = q0;
  }

  return Math.sqrt(Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff));
}

function pearsonCorrelation(x, y) {
  const n = x.length;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i];
    sumY += y[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  const den = Math.sqrt(denX * denY);
  return den === 0 ? 0 : num / den;
}

/**
 * Detecta o tom original da música analisando os stems harmônicos (ignorando bateria).
 * @param {Array<{key: string, buffer: AudioBuffer}>} tracks
 * @returns {{ rootIndex: number, rootName: string, mode: 'major'|'minor', label: string }}
 */
export function detectSongKey(tracks) {
  if (!tracks || tracks.length === 0) {
    return { rootIndex: 0, rootName: 'C', mode: 'major', label: 'C' };
  }

  // Prioriza instrumentos harmônicos (ignora bateria quando houver outros)
  const harmonicTracks = tracks.filter((t) => !t.key.startsWith('drums'));
  const selectedTracks = harmonicTracks.length > 0 ? harmonicTracks : tracks;

  const refBuffer = selectedTracks[0].buffer;
  const sampleRate = refBuffer.sampleRate;
  const totalSamples = refBuffer.length;

  // Downsample 4x (~11kHz) com média anti-aliasing e janela de 4096 (~371ms)
  const downsampleFactor = 4;
  const effectiveRate = sampleRate / downsampleFactor;
  const frameSize = 4096;
  const numWindows = 24;

  // Janela de Hann pré-calculada
  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  const chroma = new Float64Array(12);
  const frameBuffer = new Float32Array(frameSize);

  const startOffset = Math.floor(totalSamples * 0.08);
  const endOffset = Math.floor(totalSamples * 0.92) - frameSize * downsampleFactor;
  const span = Math.max(1, endOffset - startOffset);

  for (let w = 0; w < numWindows; w++) {
    const pos = startOffset + Math.floor((span * w) / Math.max(1, numWindows - 1));
    frameBuffer.fill(0);

    for (const track of selectedTracks) {
      const chData = track.buffer.getChannelData(0);
      if (pos + frameSize * downsampleFactor >= chData.length) continue;

      for (let i = 0; i < frameSize; i++) {
        const base = pos + i * downsampleFactor;
        frameBuffer[i] += (chData[base] + chData[base + 1] + chData[base + 2] + chData[base + 3]) * 0.25;
      }
    }

    for (let i = 0; i < frameSize; i++) {
      frameBuffer[i] *= hann[i];
    }

    // Avalia notas de C2 (MIDI 36) até B5 (MIDI 83)
    for (let midi = 36; midi <= 83; midi++) {
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const mag = goertzelMagnitude(frameBuffer, effectiveRate, freq);
      chroma[midi % 12] += mag;
    }
  }

  let bestScore = -Infinity;
  let bestRoot = 0;
  let bestMode = 'major';

  for (let root = 0; root < 12; root++) {
    const rotatedChroma = new Array(12);
    for (let i = 0; i < 12; i++) {
      rotatedChroma[i] = chroma[(root + i) % 12];
    }

    const majorScore = pearsonCorrelation(rotatedChroma, MAJOR_PROFILE);
    if (majorScore > bestScore) {
      bestScore = majorScore;
      bestRoot = root;
      bestMode = 'major';
    }

    const minorScore = pearsonCorrelation(rotatedChroma, MINOR_PROFILE);
    if (minorScore > bestScore) {
      bestScore = minorScore;
      bestRoot = root;
      bestMode = 'minor';
    }
  }

  const rootName = NOTE_NAMES[bestRoot];
  return {
    rootIndex: bestRoot,
    rootName,
    mode: bestMode,
    label: bestMode === 'minor' ? `${rootName}m` : rootName,
  };
}
