/**
 * Metrônomo de alta precisão com contagem inicial (1, 2, 3, 4) usando Web Audio API.
 */
export class MetronomeEngine {
  constructor() {
    this.bpm = 120;
    this.volume = 0.7;
    this.isRunning = false;
    this.isCountingDown = false;
    this.schedulerId = null;
    this.uiTimers = [];
    this.nextBeatTime = 0;
    this.beatInBar = 0; // 0..3
    this.ctx = null;
  }

  setBpm(bpm) {
    this.bpm = Math.max(40, Math.min(220, Math.round(bpm)));
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(3, volume));
  }

  scheduleClick(ctx, time, isAccent) {
    if (!ctx || this.volume <= 0.001) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isAccent ? 1100 : 780, time);

    const peak = Math.min(1.8, (isAccent ? 0.55 : 0.35) * this.volume);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(time);
    osc.stop(time + 0.06);
  }

  clearTimers() {
    if (this.schedulerId) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    for (const id of this.uiTimers) {
      clearTimeout(id);
    }
    this.uiTimers = [];
  }

  /**
   * Inicia contagem de 4 tempos (1, 2, 3, 4) e agenda a música para que
   * o seu primeiro beat alinhado (phaseOffset) caia exatamente no tempo 1 do próximo compasso.
   */
  startWithCountdown({
    ctx,
    bpm,
    phaseOffset = 0,
    playDuringSong,
    onCountdownBeat,
    onCountdownEnd,
    scheduleSongStart,
  }) {
    this.stop();
    this.ctx = ctx;
    if (bpm) this.setBpm(bpm);

    const beatSec = 60 / this.bpm;
    const t0 = ctx.currentTime + 0.06;
    const downbeatTime = t0 + 4 * beatSec;
    const clampedPhase = Math.max(0, Math.min(phaseOffset, beatSec * 0.99));
    const songStartTime = downbeatTime - clampedPhase;

    this.isCountingDown = true;
    this.isRunning = true;

    // Agenda os 4 cliques da contagem
    for (let i = 0; i < 4; i++) {
      const beatTime = t0 + i * beatSec;
      this.scheduleClick(ctx, beatTime, i === 0);

      const delayMs = Math.max(0, (beatTime - ctx.currentTime) * 1000);
      const timer = setTimeout(() => {
        if (this.isCountingDown && onCountdownBeat) {
          onCountdownBeat(i + 1);
        }
      }, delayMs);
      this.uiTimers.push(timer);
    }

    // Agenda o início da música para que (songStartTime + phaseOffset) == downbeatTime
    scheduleSongStart(songStartTime);

    const endDelayMs = Math.max(0, (downbeatTime - ctx.currentTime) * 1000);
    const endTimer = setTimeout(() => {
      this.isCountingDown = false;
      if (onCountdownEnd) onCountdownEnd();
    }, endDelayMs);
    this.uiTimers.push(endTimer);

    if (playDuringSong) {
      this.nextBeatTime = downbeatTime;
      this.beatInBar = 0;
      this.startSchedulerLoop();
    }
  }

  /**
   * Inicia o metrônomo contínuo enquanto a música já está tocando.
   */
  startContinuous(ctx, bpm, anchorTime = null) {
    this.stop();
    this.ctx = ctx;
    if (bpm) this.setBpm(bpm);

    const beatSec = 60 / this.bpm;
    const now = ctx.currentTime;

    if (anchorTime !== null && anchorTime <= now) {
      const elapsed = now - anchorTime;
      const beatsPassed = Math.ceil(elapsed / beatSec);
      this.nextBeatTime = anchorTime + beatsPassed * beatSec;
      this.beatInBar = beatsPassed % 4;
    } else {
      this.nextBeatTime = now + 0.05;
      this.beatInBar = 0;
    }

    this.isRunning = true;
    this.startSchedulerLoop();
  }

  startSchedulerLoop() {
    if (this.schedulerId) clearInterval(this.schedulerId);

    const lookaheadSec = 0.12;
    this.schedulerId = setInterval(() => {
      if (!this.isRunning || !this.ctx) return;

      while (this.nextBeatTime < this.ctx.currentTime + lookaheadSec) {
        this.scheduleClick(this.ctx, this.nextBeatTime, this.beatInBar === 0);
        this.nextBeatTime += 60 / this.bpm;
        this.beatInBar = (this.beatInBar + 1) % 4;
      }
    }, 25);
  }

  stop() {
    this.isRunning = false;
    this.isCountingDown = false;
    this.clearTimers();
  }
}
