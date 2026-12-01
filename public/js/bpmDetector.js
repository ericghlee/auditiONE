/**
 * Analisa a faixa de bateria (drums) para estimar:
 * - bpm: andamento com precisão sub-frame (interpolação parabólica)
 * - phaseOffset: deslocamento em segundos até a batida mais forte dentro do compasso
 * - leadingSilence: silêncio inicial antes de qualquer áudio
 */
export function detectBeatGrid(tracks) {
  if (!tracks || tracks.length === 0) {
    return { bpm: 120, phaseOffset: 0, leadingSilence: 0 };
  }

  const drumsTrack = tracks.find((t) => t.key.startsWith('drums'));
  const targetTrack = drumsTrack || tracks[0];
  const buffer = targetTrack.buffer;
  const sampleRate = buffer.sampleRate;
  const data = buffer.getChannelData(0);

  const leadingSilence = detectLeadingSilenceSeconds(tracks);

  // Hop de 5ms (200 Hz) para alta resolução de tempo e fase
  const hopSize = Math.max(1, Math.floor(sampleRate * 0.005));
  const envRate = sampleRate / hopSize;
  const totalFrames = Math.floor(data.length / hopSize);

  if (totalFrames < envRate * 6) {
    return { bpm: 120, phaseOffset: 0, leadingSilence };
  }

  // Calcula envelope de energia e onsets para toda a música (ou até 90s)
  const analyzeFrames = Math.min(totalFrames, Math.floor(envRate * 90));
  const envelope = new Float32Array(analyzeFrames);

  for (let f = 0; f < analyzeFrames; f++) {
    const offset = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < hopSize; i++) {
      const s = data[offset + i];
      sumSq += s * s;
    }
    envelope[f] = Math.sqrt(sumSq / hopSize);
  }

  const onsets = new Float32Array(analyzeFrames);
  for (let f = 1; f < analyzeFrames; f++) {
    const diff = envelope[f] - envelope[f - 1];
    onsets[f] = diff > 0 ? diff : 0;
  }

  // Pula os primeiros 10% para evitar intro sem bateria na estimativa de BPM
  const bpmStart = Math.floor(analyzeFrames * 0.1);
  const bpmEnd = Math.min(analyzeFrames, bpmStart + Math.floor(envRate * 45));
  const bpmLen = bpmEnd - bpmStart;

  const minBpm = 60;
  const maxBpm = 175;
  const minLag = Math.floor((60 * envRate) / maxBpm);
  const maxLag = Math.ceil((60 * envRate) / minBpm);

  const scores = new Float64Array(maxLag + 2);
  let bestLag = Math.round((60 * envRate) / 120);
  let bestScore = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const limit = bpmLen - lag;
    for (let i = 0; i < limit; i++) {
      corr += onsets[bpmStart + i] * onsets[bpmStart + i + lag];
    }
    corr /= Math.max(1, limit);

    const bpm = (60 * envRate) / lag;
    const weight = bpm >= 68 && bpm <= 148 ? 1.12 : 1.0;
    const score = corr * weight;
    scores[lag] = score;

    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Interpolação parabólica para precisão decimal no BPM
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const sPrev = scores[bestLag - 1];
    const sCurr = scores[bestLag];
    const sNext = scores[bestLag + 1];
    const denom = 2 * (sPrev - 2 * sCurr + sNext);
    if (Math.abs(denom) > 1e-12) {
      const delta = (sPrev - sNext) / denom;
      if (Math.abs(delta) < 1) {
        refinedLag = bestLag + delta;
      }
    }
  }

  const exactBpm = (60 * envRate) / refinedLag;
  const bpm = Math.round(exactBpm);
  const periodFrames = (60 / bpm) * envRate;

  // Alinha a fase (phaseOffset) exatamente nos picos de ataque da bateria
  let bestPhaseFrame = 0;
  let bestPhaseScore = -Infinity;
  const maxPhaseSteps = Math.ceil(periodFrames);

  for (let p = 0; p < maxPhaseSteps; p++) {
    let sum = 0;
    for (let k = 0; ; k++) {
      const idx = Math.round(p + k * periodFrames);
      if (idx >= analyzeFrames) break;
      sum += onsets[idx];
    }
    if (sum > bestPhaseScore) {
      bestPhaseScore = sum;
      bestPhaseFrame = p;
    }
  }

  const phaseOffset = bestPhaseFrame / envRate;
  return { bpm, phaseOffset, leadingSilence };
}

export function detectBpm(tracks) {
  return detectBeatGrid(tracks).bpm;
}

/**
 * Encontra o primeiro instante (em segundos) onde o áudio começa de fato.
 */
export function detectLeadingSilenceSeconds(tracks, threshold = 0.012) {
  if (!tracks || tracks.length === 0) return 0;

  let earliestSample = Infinity;
  for (const track of tracks) {
    const data = track.buffer.getChannelData(0);
    const limit = Math.min(data.length, track.buffer.sampleRate * 10);
    for (let i = 0; i < limit; i++) {
      if (Math.abs(data[i]) >= threshold) {
        if (i < earliestSample) earliestSample = i;
        break;
      }
    }
  }

  if (!Number.isFinite(earliestSample)) return 0;
  const seconds = earliestSample / tracks[0].buffer.sampleRate;
  return seconds > 0.08 ? seconds : 0;
}
