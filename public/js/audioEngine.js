/**
 * Engine de áudio multi-track sincronizada usando Web Audio API.
 * Garante sincronismo exato entre todos os stems (sem drift entre faixas).
 */
export class MultiTrackAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.pitchNode = null;
    this.pitchWorkletPromise = null;
    this.semitones = 0;
    this.tracks = new Map(); // stemKey -> { buffer, gainNode, sourceNode, volume, muted, solo }
    this.duration = 0;
    this.isPlaying = false;
    this.startTime = 0; // audioContext.currentTime quando iniciou
    this.pauseOffset = 0; // posição em segundos onde pausou/iniciou
    this.masterVolume = 1.0;
    this.loadToken = 0;
    this.onEnded = null;
    this.endedTimer = null;
  }

  async ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (!this.pitchWorkletPromise && this.ctx.audioWorklet) {
      this.pitchWorkletPromise = this.ctx.audioWorklet
        .addModule('js/pitchShifterProcessor.js')
        .then(() => {
          this.pitchNode = new AudioWorkletNode(this.ctx, 'pitch-shifter-processor', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          this.masterGain.disconnect();
          this.masterGain.connect(this.pitchNode);
          this.pitchNode.connect(this.ctx.destination);
          this.setPitchSemitones(this.semitones);
        })
        .catch((err) => {
          console.warn('Pitch shifter indisponível neste navegador:', err);
        });
    }
    if (this.pitchWorkletPromise) {
      await this.pitchWorkletPromise;
    }
  }

  /**
   * Carrega e decodifica todos os stems de uma música.
   * @param {Array} stems - Lista de objetos { key, name, url?, file? }
   * @param {Function} onProgress - Callback (loaded, total)
   */
  async loadSong(stems, onProgress = () => {}) {
    this.stop();
    this.clearTracks();
    await this.ensureContext();

    const currentToken = ++this.loadToken;
    const total = stems.length;
    let loaded = 0;
    let maxDuration = 0;

    const decodePromises = stems.map(async (stem) => {
      let arrayBuffer;
      if (stem.file) {
        arrayBuffer = await stem.file.arrayBuffer();
      } else if (stem.url) {
        const response = await fetch(stem.url);
        if (!response.ok) {
          throw new Error(`Erro ao carregar ${stem.name}: HTTP ${response.status}`);
        }
        arrayBuffer = await response.arrayBuffer();
      } else {
        throw new Error(`Fonte de áudio inválida para ${stem.name}`);
      }

      if (currentToken !== this.loadToken) return null;

      const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
      if (currentToken !== this.loadToken) return null;

      loaded += 1;
      onProgress(loaded, total);

      if (audioBuffer.duration > maxDuration) {
        maxDuration = audioBuffer.duration;
      }

      const gainNode = this.ctx.createGain();
      gainNode.connect(this.masterGain);

      return {
        key: stem.key,
        buffer: audioBuffer,
        gainNode,
        sourceNode: null,
        volume: stem.volume ?? 1.0,
        muted: stem.muted ?? false,
        solo: stem.solo ?? false,
      };
    });

    const results = await Promise.all(decodePromises);
    if (currentToken !== this.loadToken) {
      return false; // Outra música foi selecionada durante o carregamento
    }

    for (const track of results) {
      if (track) {
        this.tracks.set(track.key, track);
      }
    }

    this.duration = maxDuration;
    this.pauseOffset = 0;
    this.applyAllGains(true);
    return true;
  }

  clearTracks() {
    this.stopSources();
    for (const track of this.tracks.values()) {
      track.gainNode.disconnect();
    }
    this.tracks.clear();
    this.duration = 0;
    this.pauseOffset = 0;
  }

  stopSources() {
    if (this.endedTimer) {
      clearTimeout(this.endedTimer);
      this.endedTimer = null;
    }
    for (const track of this.tracks.values()) {
      if (track.sourceNode) {
        try {
          track.sourceNode.stop();
          track.sourceNode.disconnect();
        } catch {
          // Ignora se já tiver parado
        }
        track.sourceNode = null;
      }
    }
  }

  play(atCtxTime = null) {
    if (this.isPlaying || this.tracks.size === 0) return;
    this.ensureContext();

    if (this.pauseOffset >= this.duration) {
      this.pauseOffset = 0;
    }

    const offset = Math.max(0, Math.min(this.pauseOffset, this.duration));
    const syncStartTime = atCtxTime ?? this.ctx.currentTime + 0.04;

    for (const track of this.tracks.values()) {
      if (offset >= track.buffer.duration) continue;

      const source = this.ctx.createBufferSource();
      source.buffer = track.buffer;
      source.connect(track.gainNode);
      source.start(syncStartTime, offset);
      track.sourceNode = source;
    }

    this.startTime = syncStartTime;
    this.pauseOffset = offset;
    this.isPlaying = true;

    const startDelayMs = Math.max(0, (syncStartTime - this.ctx.currentTime) * 1000);
    const remainingMs = Math.max(0, (this.duration - offset) * 1000 + startDelayMs + 60);
    this.endedTimer = setTimeout(() => {
      if (this.isPlaying) {
        this.isPlaying = false;
        this.pauseOffset = 0;
        this.stopSources();
        if (this.onEnded) this.onEnded();
      }
    }, remainingMs);
  }

  pause() {
    if (!this.isPlaying) return;
    this.pauseOffset = this.getCurrentTime();
    this.isPlaying = false;
    this.stopSources();
  }

  stop() {
    this.isPlaying = false;
    this.stopSources();
    this.pauseOffset = 0;
  }

  seek(seconds) {
    const clamped = Math.max(0, Math.min(seconds, this.duration));
    const wasPlaying = this.isPlaying;
    if (wasPlaying) {
      this.isPlaying = false;
      this.stopSources();
    }
    this.pauseOffset = clamped;
    if (wasPlaying) {
      this.play();
    }
  }

  getCurrentTime() {
    if (!this.isPlaying || !this.ctx) {
      return this.pauseOffset;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.startTime);
    return Math.min(this.pauseOffset + elapsed, this.duration);
  }

  setTrackState(key, { volume, muted, solo }) {
    const track = this.tracks.get(key);
    if (!track) return;
    if (volume !== undefined) track.volume = volume;
    if (muted !== undefined) track.muted = muted;
    if (solo !== undefined) track.solo = solo;
    this.applyAllGains();
  }

  applyAllGains(immediate = false) {
    if (!this.ctx) return;
    const anySolo = Array.from(this.tracks.values()).some((t) => t.solo);
    const now = this.ctx.currentTime;

    for (const track of this.tracks.values()) {
      const shouldHear = anySolo ? track.solo : !track.muted;
      const targetGain = shouldHear ? track.volume : 0;

      if (immediate) {
        track.gainNode.gain.setValueAtTime(targetGain, now);
      } else {
        track.gainNode.gain.setTargetAtTime(targetGain, now, 0.015);
      }
    }
  }

  setMasterVolume(value) {
    this.masterVolume = value;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.015);
    }
  }

  setPitchSemitones(semitones) {
    this.semitones = Math.max(-6, Math.min(6, semitones));
    if (this.pitchNode && this.ctx) {
      const param = this.pitchNode.parameters.get('semitones');
      if (param) {
        param.setValueAtTime(this.semitones, this.ctx.currentTime);
      }
    }
  }

  getTracksForAnalysis() {
    return Array.from(this.tracks.values()).map((t) => ({
      key: t.key,
      buffer: t.buffer,
    }));
  }
}
