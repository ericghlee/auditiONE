const fs = require('fs');
const path = require('path');

const PUBLIC_SONGS_DIR = path.join(__dirname, '..', 'public', 'songs');
const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'songs.json');
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a']);

function scanSongs(songsDir, urlPrefix = 'songs') {
  if (!fs.existsSync(songsDir)) {
    fs.mkdirSync(songsDir, { recursive: true });
    return [];
  }

  const entries = fs.readdirSync(songsDir, { withFileTypes: true });
  const songs = [];
  const rootAudioFiles = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;

    const fullPath = path.join(songsDir, entry.name);
    const isDir = entry.isDirectory() || (entry.isSymbolicLink() && fs.statSync(fullPath).isDirectory());

    if (isDir) {
      const files = fs
        .readdirSync(fullPath, { withFileTypes: true })
        .filter((f) => f.isFile() && AUDIO_EXTENSIONS.has(path.extname(f.name).toLowerCase()))
        .map((f) => ({
          name: f.name,
          url: `${urlPrefix}/${encodeURIComponent(entry.name)}/${encodeURIComponent(f.name)}`,
        }));

      if (files.length > 0) {
        songs.push({
          id: entry.name,
          title: entry.name,
          files,
        });
      }
    } else if (entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      rootAudioFiles.push({
        name: entry.name,
        url: `${urlPrefix}/${encodeURIComponent(entry.name)}`,
      });
    }
  }

  if (rootAudioFiles.length > 0) {
    const grouped = new Map();
    for (const file of rootAudioFiles) {
      const match = file.name.match(/^(.+?)_\(([^)]+)\)/i);
      const groupTitle = match ? match[1].trim() : 'Músicas';
      if (!grouped.has(groupTitle)) {
        grouped.set(groupTitle, []);
      }
      grouped.get(groupTitle).push(file);
    }

    for (const [title, files] of grouped.entries()) {
      songs.push({
        id: `root-${title}`,
        title,
        files,
      });
    }
  }

  songs.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  return songs;
}

if (require.main === module) {
  const songs = scanSongs(PUBLIC_SONGS_DIR, 'songs');
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify({ songs }, null, 2), 'utf-8');
  console.log(`Manifesto gerado em ${OUTPUT_FILE} (${songs.length} música(s)).`);
}

module.exports = { scanSongs };
