/**
 * Definição dos 6 stems padrão do modelo htdemucs_6s (UVR5 / Demucs)
 */
export const STEM_DEFINITIONS = [
  {
    key: 'vocals',
    label: 'Voz',
    englishLabel: 'Vocals',
    icon: '🎤',
    color: '#ec4899',
    patterns: [/\bvocals?\b/i, /\bvoz\b/i, /\bvoice\b/i, /\blead\b/i],
  },
  {
    key: 'drums',
    label: 'Bateria',
    englishLabel: 'Drums',
    icon: '🥁',
    color: '#f97316',
    patterns: [/\bdrums?\b/i, /\bbateria\b/i, /\bpercussion\b/i],
  },
  {
    key: 'bass',
    label: 'Baixo',
    englishLabel: 'Bass',
    icon: '🎸',
    color: '#3b82f6',
    patterns: [/\bbass\b/i, /\bbaixo\b/i],
  },
  {
    key: 'guitar',
    label: 'Guitarra',
    englishLabel: 'Guitar',
    icon: '⚡',
    color: '#eab308',
    patterns: [/\bguitars?\b/i, /\bguitarra\b/i, /\bviolao\b/i, /\bviolão\b/i],
  },
  {
    key: 'piano',
    label: 'Piano / Teclado',
    englishLabel: 'Piano',
    icon: '🎹',
    color: '#a855f7',
    patterns: [/\bpiano\b/i, /\bkeys?\b/i, /\bkeyboard\b/i, /\bteclado\b/i, /\bsynth\b/i],
  },
  {
    key: 'other',
    label: 'Outros',
    englishLabel: 'Other',
    icon: '🎻',
    color: '#14b8a6',
    patterns: [/\bothers?\b/i, /\boutros?\b/i, /\binstrumental\b/i, /\bno_vocals\b/i],
  },
];

/**
 * Identifica qual stem do htdemucs_6s corresponde ao nome do arquivo.
 * Suporta formatos comuns do UVR5:
 *   - "Musica_(Vocals).mp3"
 *   - "12345_Musica_(Drums)_htdemucs_6s.mp3"
 *   - "vocals.mp3"
 */
export function detectStemType(fileName) {
  const baseName = fileName.replace(/\.[^/.]+$/, '');
  // Extrai conteúdo entre parênteses se existir (padrão UVR5: _(Vocals) )
  const uvrMatch = baseName.match(/_\(([^)]+)\)/);
  const targetText = uvrMatch ? uvrMatch[1] : baseName;

  for (const def of STEM_DEFINITIONS) {
    if (def.patterns.some((regex) => regex.test(targetText))) {
      return def;
    }
  }

  // Fallback: testa no nome completo caso haja outros sufixos
  for (const def of STEM_DEFINITIONS) {
    if (def.patterns.some((regex) => regex.test(baseName))) {
      return def;
    }
  }

  return {
    key: `custom-${baseName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    label: baseName,
    englishLabel: baseName,
    icon: '🎵',
    color: '#64748b',
    isCustom: true,
  };
}

/**
 * Ordena os stems na ordem padrão do htdemucs_6s.
 */
export function sortStems(stems) {
  const order = new Map(STEM_DEFINITIONS.map((def, idx) => [def.key, idx]));
  return [...stems].sort((a, b) => {
    const idxA = order.has(a.key) ? order.get(a.key) : 99;
    const idxB = order.has(b.key) ? order.get(b.key) : 99;
    if (idxA !== idxB) return idxA - idxB;
    return a.label.localeCompare(b.label, 'pt-BR');
  });
}

/**
 * Agrupa uma FileList (selecionada pelo usuário via pasta local) em músicas.
 */
export function parseLocalFilesToSongs(fileList) {
  const audioExt = /\.(mp3|wav|ogg|flac|m4a)$/i;
  const files = Array.from(fileList).filter((f) => audioExt.test(f.name) && !f.name.startsWith('.'));

  const songsMap = new Map();

  for (const file of files) {
    const relPath = file.webkitRelativePath || file.name;
    const parts = relPath.split('/').filter(Boolean);

    let songTitle;
    if (parts.length >= 3) {
      // Ex: MinhasMusicas/NomeDaMusica/vocals.mp3 -> NomeDaMusica
      songTitle = parts[parts.length - 2];
    } else if (parts.length === 2) {
      // Pasta única selecionada diretamente: NomeDaMusica/vocals.mp3
      // Verifica se os arquivos seguem padrão UVR5 com nomes de músicas diferentes
      const match = file.name.match(/^(.+?)_\(([^)]+)\)/i);
      songTitle = match ? match[1].trim() : parts[0];
    } else {
      const match = file.name.match(/^(.+?)_\(([^)]+)\)/i);
      songTitle = match ? match[1].trim() : 'Músicas Selecionadas';
    }

    if (!songsMap.has(songTitle)) {
      songsMap.set(songTitle, []);
    }
    songsMap.get(songTitle).push({
      name: file.name,
      file,
    });
  }

  const songs = [];
  for (const [title, songFiles] of songsMap.entries()) {
    songs.push({
      id: `local-${title}`,
      title,
      files: songFiles,
    });
  }

  songs.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  return songs;
}
