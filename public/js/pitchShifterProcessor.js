/**
 * Processador AudioWorklet para mudança de tom (pitch shifting) em tempo real
 * sem alterar a velocidade da música, usando dual-tap Hann-windowed OLA.
 */
const BUF_SIZE = 8192;
const WINDOW_SIZE = 2048;

class PitchShifterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'semitones',
        defaultValue: 0,
        minValue: -12,
        maxValue: 12,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.channels = [];
    this.writePos = 0;
    this.phase = 0;
  }

  ensureChannels(count) {
    while (this.channels.length < count) {
      this.channels.push(new Float32Array(BUF_SIZE));
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }

    const semitones = parameters.semitones[0];
    const channelCount = Math.min(input.length, output.length);
    const frameCount = output[0].length;

    // Bypass direto sem latência quando está no tom original (0 semitons)
    if (Math.abs(semitones) < 0.001) {
      for (let ch = 0; ch < channelCount; ch++) {
        output[ch].set(input[ch]);
      }
      return true;
    }

    this.ensureChannels(channelCount);
    const pitchRatio = Math.pow(2, semitones / 12);
    const phaseStep = (1 - pitchRatio) / WINDOW_SIZE;

    for (let i = 0; i < frameCount; i++) {
      this.writePos = (this.writePos + 1) % BUF_SIZE;

      this.phase += phaseStep;
      if (this.phase >= 1) this.phase -= 1;
      if (this.phase < 0) this.phase += 1;

      const phase1 = this.phase;
      let phase2 = phase1 + 0.5;
      if (phase2 >= 1) phase2 -= 1;

      const delay1 = 2 + phase1 * WINDOW_SIZE;
      const delay2 = 2 + phase2 * WINDOW_SIZE;

      const w1 = 0.5 * (1 - Math.cos(2 * Math.PI * phase1));
      const w2 = 0.5 * (1 - Math.cos(2 * Math.PI * phase2));

      const pos1 = (this.writePos - delay1 + BUF_SIZE) % BUF_SIZE;
      const pos2 = (this.writePos - delay2 + BUF_SIZE) % BUF_SIZE;

      const idx1a = Math.floor(pos1);
      const idx1b = (idx1a + 1) % BUF_SIZE;
      const frac1 = pos1 - idx1a;

      const idx2a = Math.floor(pos2);
      const idx2b = (idx2a + 1) % BUF_SIZE;
      const frac2 = pos2 - idx2a;

      for (let ch = 0; ch < channelCount; ch++) {
        const ring = this.channels[ch];
        ring[this.writePos] = input[ch][i];

        const s1 = ring[idx1a] * (1 - frac1) + ring[idx1b] * frac1;
        const s2 = ring[idx2a] * (1 - frac2) + ring[idx2b] * frac2;

        output[ch][i] = s1 * w1 + s2 * w2;
      }
    }

    return true;
  }
}

registerProcessor('pitch-shifter-processor', PitchShifterProcessor);
