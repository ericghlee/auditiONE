import { MultiTrackAudioEngine } from './audioEngine.js';
import { detectStemType, sortStems, parseLocalFilesToSongs } from './stemParser.js';
import { NOTE_NAMES, detectSongKey } from './keyDetector.js';
import { detectBeatGrid } from './bpmDetector.js';
import { MetronomeEngine } from './metronome.js';
import { trackEvent } from './analytics.js';

const engine = new MultiTrackAudioEngine();
const metronome = new MetronomeEngine();

const state = {
  songs: [],
  filteredSongs: [],
  currentSong: null,
  stems: [],
  originalRootIndex: 0,
  originalMode: 'major',
  bpm: 120,
  beatPhaseOffset: 0,
  leadingSilence: 0,
  countdownEnabled: false,
  metronomeEnabled: false,
  tapTimes: [],
  isLoading: false,
  isSeeking: false,
  rafId: null,
};

// Elementos do DOM
const folderInput = document.getElementById('folder-input');
const refreshBtn = document.getElementById('refresh-btn');
const songSearch = document.getElementById('song-search');
const songListEl = document.getElementById('song-list');
const songCountEl = document.getElementById('song-count');
const sidebarEmptyEl = document.getElementById('sidebar-empty');

const welcomeStateEl = document.getElementById('welcome-state');
const playerWorkspaceEl = document.getElementById('player-workspace');
const currentSongTitleEl = document.getElementById('current-song-title');
const loadingIndicatorEl = document.getElementById('loading-indicator');
const loadingTextEl = document.getElementById('loading-text');

const playPauseBtn = document.getElementById('play-pause-btn');
const restartBtn = document.getElementById('restart-btn');
const back5Btn = document.getElementById('back5-btn');
const fwd5Btn = document.getElementById('fwd5-btn');
const seekBar = document.getElementById('seek-bar');
const currentTimeEl = document.getElementById('current-time');
const totalTimeEl = document.getElementById('total-time');
const masterVolumeSlider = document.getElementById('master-volume-slider');
const masterVolumeLabel = document.getElementById('master-volume-label');
const pitchDownBtn = document.getElementById('pitch-down-btn');
const pitchResetBtn = document.getElementById('pitch-reset-btn');
const pitchUpBtn = document.getElementById('pitch-up-btn');
const originalKeySelect = document.getElementById('original-key-select');
const detectedKeyBadge = document.getElementById('detected-key-badge');
const notePillsEl = document.getElementById('note-pills');
const countdownToggleBtn = document.getElementById('countdown-toggle-btn');
const metronomeToggleBtn = document.getElementById('metronome-toggle-btn');
const bpmDownBtn = document.getElementById('bpm-down-btn');
const bpmUpBtn = document.getElementById('bpm-up-btn');
const bpmDisplay = document.getElementById('bpm-display');
const tapTempoBtn = document.getElementById('tap-tempo-btn');
const metronomeVolumeSlider = document.getElementById('metronome-volume-slider');
const metronomeVolumeLabel = document.getElementById('metronome-volume-label');
const countdownBanner = document.getElementById('countdown-banner');

const auditionRolePillsEl = document.getElementById('audition-role-pills');
const unmuteAllBtn = document.getElementById('unmute-all-btn');
const stemsGridEl = document.getElementById('stems-grid');

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

async function fetchSongs() {
  // 1. Tenta o servidor local dinâmico (/api/songs)
  try {
    const res = await fetch('api/songs');
    if (res.ok) {
      const data = await res.json();
      setSongs(data.songs || []);
      return;
    }
  } catch {
    // Segue para fallback estático (GitHub Pages)
  }

  // 2. Fallback estático (songs.json para GitHub Pages)
  try {
    const res = await fetch('songs.json');
    if (res.ok) {
      const data = await res.json();
      setSongs(data.songs || []);
      return;
    }
  } catch {
    // Sem manifesto estático
  }

  setSongs([]);
}

function setSongs(songs) {
  state.songs = songs;
  applySearchFilter();
}

function applySearchFilter() {
  const q = songSearch.value.trim().toLowerCase();
  state.filteredSongs = q
    ? state.songs.filter((s) => s.title.toLowerCase().includes(q))
    : [...state.songs];
  renderSongList();
}

function renderSongList() {
  songCountEl.textContent = String(state.songs.length);
  songListEl.innerHTML = '';

  if (state.filteredSongs.length === 0) {
    sidebarEmptyEl.classList.remove('hidden');
    return;
  }

  sidebarEmptyEl.classList.add('hidden');

  for (const song of state.filteredSongs) {
    const li = document.createElement('li');
    li.className = 'song-item';
    if (state.currentSong && state.currentSong.id === song.id) {
      li.classList.add('active');
    }

    const title = document.createElement('div');
    title.className = 'song-item-title';
    title.textContent = song.title;

    const meta = document.createElement('div');
    meta.className = 'song-item-meta';
    meta.textContent = `${song.files.length} instrumento${song.files.length === 1 ? '' : 's'}`;

    li.append(title, meta);
    li.addEventListener('click', () => selectSong(song));
    songListEl.appendChild(li);
  }
}

async function selectSong(song) {
  state.currentSong = song;
  trackEvent('musica_selecionada', {
    musica: song.title,
    qtd_instrumentos: song.files.length,
  });
  renderSongList();

  welcomeStateEl.classList.add('hidden');
  playerWorkspaceEl.classList.remove('hidden');
  currentSongTitleEl.textContent = song.title;

  const parsedStems = song.files.map((fileObj, idx) => {
    const info = detectStemType(fileObj.name);
    return {
      key: `${info.key}-${idx}`,
      stemType: info.key,
      label: info.label,
      icon: info.icon,
      color: info.color,
      name: fileObj.name,
      url: fileObj.url,
      file: fileObj.file,
      volume: 1.0,
      muted: false,
      solo: false,
    };
  });

  const sorted = sortStems(
    parsedStems.map((s) => ({ ...s, key: s.stemType }))
  ).map((s, idx, arr) => {
    const duplicateCount = arr.filter((x) => x.stemType === s.stemType).length;
    return {
      ...s,
      key: duplicateCount > 1 ? `${s.stemType}-${idx}` : s.stemType,
    };
  });

  state.stems = sorted;
  updatePitch(0);
  renderAuditionRolePills();
  renderStemsGrid();
  updatePlayButton();

  state.isLoading = true;
  playPauseBtn.disabled = true;
  loadingIndicatorEl.classList.remove('hidden');
  loadingTextEl.textContent = `Preparando áudio (0 de ${state.stems.length})...`;

  try {
    const ok = await engine.loadSong(state.stems, (loaded, total) => {
      loadingTextEl.textContent = `Preparando áudio (${loaded} de ${total})...`;
    });

    if (!ok) return;

    seekBar.max = engine.duration || 100;
    seekBar.value = 0;
    currentTimeEl.textContent = '00:00';
    totalTimeEl.textContent = formatTime(engine.duration);

    // Detecta o tom original e o BPM da música automaticamente
    const analysisTracks = engine.getTracksForAnalysis();
    const detected = detectSongKey(analysisTracks);
    state.originalRootIndex = detected.rootIndex;
    state.originalMode = detected.mode;
    originalKeySelect.value = String(detected.rootIndex);
    detectedKeyBadge.textContent = `Detectado: ${detected.label}`;
    detectedKeyBadge.classList.remove('hidden');
    updatePitch(0);

    const beatGrid = detectBeatGrid(analysisTracks);
    state.leadingSilence = beatGrid.leadingSilence;
    state.beatPhaseOffset = beatGrid.phaseOffset;
    updateBpm(beatGrid.bpm);
    metronome.stop();
    hideCountdownBanner();
  } catch (err) {
    console.error(err);
    alert(`Não foi possível carregar o áudio: ${err.message}`);
  } finally {
    state.isLoading = false;
    playPauseBtn.disabled = false;
    loadingIndicatorEl.classList.add('hidden');
    updatePlayButton();
  }
}

function selectAuditionInstrument(targetKey) {
  let selectedLabel = 'Todos';
  for (const stem of state.stems) {
    stem.solo = false;
    stem.muted = targetKey ? stem.key === targetKey : false;
    if (stem.muted) selectedLabel = stem.label;
    engine.setTrackState(stem.key, { muted: stem.muted, solo: false });
  }
  trackEvent('instrumento_audicao', {
    musica: state.currentSong?.title || '',
    instrumento: selectedLabel,
  });
  renderAuditionRolePills();
  renderStemsGrid();
}

function renderAuditionRolePills() {
  auditionRolePillsEl.innerHTML = '';

  const mutedStems = state.stems.filter((s) => s.muted);
  const allUnmuted = mutedStems.length === 0 && !state.stems.some((s) => s.solo);

  const allBtn = document.createElement('button');
  allBtn.className = `role-pill all-on ${allUnmuted ? 'active-role' : ''}`;
  allBtn.innerHTML = '<span>🔊</span><span>Ouvir todos os instrumentos</span>';
  allBtn.addEventListener('click', () => selectAuditionInstrument(null));
  auditionRolePillsEl.appendChild(allBtn);

  for (const stem of state.stems) {
    const isSelectedRole = stem.muted && mutedStems.length === 1 && !stem.solo;
    const btn = document.createElement('button');
    btn.className = `role-pill ${isSelectedRole ? 'active-role' : ''}`;
    btn.innerHTML = `<span>${stem.icon}</span><span>${stem.label}</span>`;
    btn.title = `Deixar ${stem.label} em silêncio para você tocar`;
    btn.addEventListener('click', () => {
      if (isSelectedRole) {
        selectAuditionInstrument(null);
      } else {
        selectAuditionInstrument(stem.key);
      }
    });
    auditionRolePillsEl.appendChild(btn);
  }
}

function renderStemsGrid() {
  stemsGridEl.innerHTML = '';

  state.stems.forEach((stem) => {
    const card = document.createElement('div');
    card.className = 'stem-card';
    card.style.setProperty('--stem-color', stem.color);
    if (stem.muted) card.classList.add('is-muted');
    if (stem.solo) card.classList.add('is-solo');

    const top = document.createElement('div');
    top.className = 'stem-top';

    const statusDesc = stem.solo
      ? 'Tocando sozinho'
      : stem.muted
        ? 'Em silêncio (você toca)'
        : 'Tocando junto com a banda';

    const identity = document.createElement('div');
    identity.className = 'stem-identity';
    identity.innerHTML = `
      <div class="stem-icon">${stem.icon}</div>
      <div>
        <div class="stem-name">${stem.label}</div>
        <div class="stem-status-text">${statusDesc}</div>
      </div>
    `;

    top.append(identity);

    const controlsRow = document.createElement('div');
    controlsRow.className = 'stem-controls-row';

    const muteBtn = document.createElement('button');
    muteBtn.className = `stem-mute-btn ${stem.muted ? 'muted' : ''}`;
    muteBtn.textContent = stem.muted ? '🔇 Silenciado (Você toca)' : '🔊 Tocando';
    muteBtn.addEventListener('click', () => toggleStemMute(stem.key));

    const soloBtn = document.createElement('button');
    soloBtn.className = `stem-solo-btn ${stem.solo ? 'active' : ''}`;
    soloBtn.textContent = stem.solo ? '✓ Só este' : 'Ouvir só este';
    soloBtn.title = `Ouvir apenas ${stem.label}`;
    soloBtn.addEventListener('click', () => toggleStemSolo(stem.key));

    controlsRow.append(muteBtn, soloBtn);

    const volRow = document.createElement('div');
    volRow.className = 'stem-volume-row';

    const volText = document.createElement('span');
    volText.className = 'stem-volume-label';
    volText.textContent = 'Volume';

    const volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.min = '0';
    volSlider.max = '2';
    volSlider.step = '0.01';
    volSlider.value = String(stem.volume);
    volSlider.setAttribute('aria-label', `Volume de ${stem.label}`);

    const volLabel = document.createElement('span');
    volLabel.className = 'vol-label';
    volLabel.textContent = `${Math.round(stem.volume * 100)}%`;

    volSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      stem.volume = val;
      volLabel.textContent = `${Math.round(val * 100)}%`;
      engine.setTrackState(stem.key, { volume: val });
    });

    volRow.append(volText, volSlider, volLabel);
    card.append(top, controlsRow, volRow);
    stemsGridEl.appendChild(card);
  });
}

function toggleStemMute(key) {
  const stem = state.stems.find((s) => s.key === key);
  if (!stem) return;
  stem.muted = !stem.muted;
  engine.setTrackState(key, { muted: stem.muted });
  renderAuditionRolePills();
  renderStemsGrid();
}

function toggleStemSolo(key) {
  const stem = state.stems.find((s) => s.key === key);
  if (!stem) return;
  stem.solo = !stem.solo;
  engine.setTrackState(key, { solo: stem.solo });
  renderAuditionRolePills();
  renderStemsGrid();
}

async function togglePlayPause() {
  if (state.isLoading || !state.currentSong) return;

  if (engine.isPlaying) {
    engine.pause();
    metronome.stop();
    hideCountdownBanner();
    updatePlayButton();
    return;
  }

  await engine.ensureContext();
  trackEvent('musica_tocada', {
    musica: state.currentSong.title,
    bpm: state.bpm,
    semitons: engine.semitones,
    com_contagem: state.countdownEnabled,
    com_clique: state.metronomeEnabled,
  });
  const isAtBeginning = engine.pauseOffset <= 0.1;

  if (state.countdownEnabled && isAtBeginning) {
    engine.pauseOffset = 0;
    metronome.startWithCountdown({
      ctx: engine.ctx,
      bpm: state.bpm,
      phaseOffset: state.beatPhaseOffset,
      playDuringSong: state.metronomeEnabled,
      onCountdownBeat: (beat) => showCountdownBeat(beat),
      onCountdownEnd: () => hideCountdownBanner(),
      scheduleSongStart: (songStartTime) => {
        engine.play(songStartTime);
        updatePlayButton();
      },
    });
  } else {
    engine.play();
    if (state.metronomeEnabled) {
      const anchor = engine.startTime - engine.pauseOffset + state.beatPhaseOffset;
      metronome.startContinuous(engine.ctx, state.bpm, anchor);
    }
    updatePlayButton();
  }
}

function updatePlayButton() {
  playPauseBtn.textContent = engine.isPlaying ? '⏸ Pausar' : '▶ Tocar';
}

function startTimeLoop() {
  const tick = () => {
    if (!state.isSeeking && state.currentSong) {
      const current = engine.getCurrentTime();
      seekBar.value = String(current);
      currentTimeEl.textContent = formatTime(current);
    }
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
}

engine.onEnded = () => {
  metronome.stop();
  hideCountdownBanner();
  updatePlayButton();
  seekBar.value = '0';
  currentTimeEl.textContent = '00:00';
};

// Eventos
folderInput.addEventListener('change', (e) => {
  if (!e.target.files || e.target.files.length === 0) return;
  const localSongs = parseLocalFilesToSongs(e.target.files);
  trackEvent('pasta_local_aberta', { qtd_musicas: localSongs.length });
  setSongs(localSongs);
  if (localSongs.length === 1) {
    selectSong(localSongs[0]);
  }
});

refreshBtn.addEventListener('click', fetchSongs);
songSearch.addEventListener('input', applySearchFilter);
unmuteAllBtn.addEventListener('click', () => selectAuditionInstrument(null));

playPauseBtn.addEventListener('click', togglePlayPause);

restartBtn.addEventListener('click', () => {
  metronome.stop();
  hideCountdownBanner();
  engine.seek(0);
  seekBar.value = '0';
  currentTimeEl.textContent = '00:00';
  if (engine.isPlaying && state.metronomeEnabled) {
    const anchor = engine.startTime - engine.pauseOffset + state.beatPhaseOffset;
    metronome.startContinuous(engine.ctx, state.bpm, anchor);
  }
});

back5Btn.addEventListener('click', () => {
  engine.seek(engine.getCurrentTime() - 5);
});

fwd5Btn.addEventListener('click', () => {
  engine.seek(engine.getCurrentTime() + 5);
});

seekBar.addEventListener('input', (e) => {
  state.isSeeking = true;
  currentTimeEl.textContent = formatTime(parseFloat(e.target.value));
});

seekBar.addEventListener('change', (e) => {
  engine.seek(parseFloat(e.target.value));
  state.isSeeking = false;
});

masterVolumeSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  engine.setMasterVolume(val);
  masterVolumeLabel.textContent = `${Math.round(val * 100)}%`;
});

function initOriginalKeySelect() {
  originalKeySelect.innerHTML = '';
  NOTE_NAMES.forEach((note, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = note;
    originalKeySelect.appendChild(opt);
  });
}

function getCurrentTargetNoteIndex() {
  return (state.originalRootIndex + engine.semitones + 12) % 12;
}

function renderNotePills() {
  notePillsEl.innerHTML = '';
  const activeIdx = getCurrentTargetNoteIndex();
  const suffix = state.originalMode === 'minor' ? 'm' : '';

  NOTE_NAMES.forEach((note, idx) => {
    const btn = document.createElement('button');
    btn.className = 'note-pill';
    if (idx === state.originalRootIndex) btn.classList.add('is-original');
    if (idx === activeIdx) btn.classList.add('is-active');
    btn.textContent = `${note}${suffix}`;
    btn.title =
      idx === state.originalRootIndex
        ? `Voltar para o tom original (${note}${suffix})`
        : `Mudar para ${note}${suffix}`;

    btn.addEventListener('click', () => {
      let diff = (idx - state.originalRootIndex + 12) % 12;
      if (diff > 6) diff -= 12;
      updatePitch(diff);
    });

    notePillsEl.appendChild(btn);
  });
}

function updatePitch(semitones) {
  const clamped = Math.max(-6, Math.min(6, semitones));
  engine.setPitchSemitones(clamped);

  const suffix = state.originalMode === 'minor' ? 'm' : '';
  const currentNote = `${NOTE_NAMES[getCurrentTargetNoteIndex()]}${suffix}`;

  if (clamped === 0) {
    pitchResetBtn.textContent = `Tom original (${currentNote})`;
    pitchResetBtn.classList.remove('is-shifted');
  } else {
    const sign = clamped > 0 ? '+' : '';
    const unit = Math.abs(clamped) === 1 ? 'semitom' : 'semitons';
    pitchResetBtn.textContent = `${currentNote} (${sign}${clamped} ${unit})`;
    pitchResetBtn.classList.add('is-shifted');
  }

  pitchDownBtn.disabled = clamped <= -6;
  pitchUpBtn.disabled = clamped >= 6;
  renderNotePills();
}

originalKeySelect.addEventListener('change', (e) => {
  state.originalRootIndex = parseInt(e.target.value, 10) || 0;
  detectedKeyBadge.classList.add('hidden');
  updatePitch(engine.semitones);
});

pitchDownBtn.addEventListener('click', () => {
  updatePitch(engine.semitones - 1);
  trackEvent('tom_alterado', { musica: state.currentSong?.title || '', semitons: engine.semitones });
});
pitchUpBtn.addEventListener('click', () => {
  updatePitch(engine.semitones + 1);
  trackEvent('tom_alterado', { musica: state.currentSong?.title || '', semitons: engine.semitones });
});
pitchResetBtn.addEventListener('click', () => {
  updatePitch(0);
  trackEvent('tom_alterado', { musica: state.currentSong?.title || '', semitons: 0 });
});

// Controles do Metrônomo e Contagem
function showCountdownBeat(beatNumber) {
  countdownBanner.classList.remove('hidden');
  const beats = countdownBanner.querySelectorAll('.countdown-beat');
  beats.forEach((el) => {
    el.classList.toggle('is-lit', Number(el.dataset.beat) === beatNumber);
  });
}

function hideCountdownBanner() {
  countdownBanner.classList.add('hidden');
  const beats = countdownBanner.querySelectorAll('.countdown-beat');
  beats.forEach((el) => el.classList.remove('is-lit'));
}

function updateBpm(newBpm) {
  const clamped = Math.max(40, Math.min(220, Math.round(newBpm)));
  state.bpm = clamped;
  metronome.setBpm(clamped);
  bpmDisplay.textContent = `${clamped} BPM`;
}

countdownToggleBtn.addEventListener('click', () => {
  state.countdownEnabled = !state.countdownEnabled;
  countdownToggleBtn.classList.toggle('is-on', state.countdownEnabled);
  countdownToggleBtn.setAttribute('aria-pressed', String(state.countdownEnabled));
  trackEvent('metronomo_contagem_toggle', { ativo: state.countdownEnabled });
});

metronomeToggleBtn.addEventListener('click', async () => {
  state.metronomeEnabled = !state.metronomeEnabled;
  metronomeToggleBtn.classList.toggle('is-on', state.metronomeEnabled);
  metronomeToggleBtn.setAttribute('aria-pressed', String(state.metronomeEnabled));
  trackEvent('metronomo_clique_toggle', { ativo: state.metronomeEnabled });

  if (engine.isPlaying && !metronome.isCountingDown) {
    if (state.metronomeEnabled) {
      await engine.ensureContext();
      const anchor = engine.startTime - engine.pauseOffset + state.beatPhaseOffset;
      metronome.startContinuous(engine.ctx, state.bpm, anchor);
    } else {
      metronome.stop();
    }
  }
});

bpmDownBtn.addEventListener('click', () => updateBpm(state.bpm - 1));
bpmUpBtn.addEventListener('click', () => updateBpm(state.bpm + 1));

tapTempoBtn.addEventListener('click', () => {
  const now = performance.now();
  if (state.tapTimes.length > 0 && now - state.tapTimes[state.tapTimes.length - 1] > 2000) {
    state.tapTimes = [];
  }
  state.tapTimes.push(now);
  if (state.tapTimes.length > 5) state.tapTimes.shift();

  if (state.tapTimes.length >= 2) {
    let totalDiff = 0;
    for (let i = 1; i < state.tapTimes.length; i++) {
      totalDiff += state.tapTimes[i] - state.tapTimes[i - 1];
    }
    const avgMs = totalDiff / (state.tapTimes.length - 1);
    updateBpm(60000 / avgMs);
  }
});

metronomeVolumeSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  metronome.setVolume(val);
  metronomeVolumeLabel.textContent = `${Math.round(val * 100)}%`;
});

// Barra de espaço para tocar/pausar
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  }
});

// Inicialização
initOriginalKeySelect();
renderNotePills();
fetchSongs();
startTimeLoop();
