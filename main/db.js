const Database = require('better-sqlite3');
const path = require('path');
const { app } = require('electron');

const dbPath = path.join(app ? app.getPath('userData') : __dirname, 'database.sqlite');
const db = new Database(dbPath);

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS routine_bells (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      time TEXT NOT NULL,
      days TEXT DEFAULT '[]',
      audio_path TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS prayer_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      location_name TEXT DEFAULT 'Pondok Pesantren Nurul Jadid, Paiton, Probolinggo',
      latitude REAL DEFAULT -7.710508,
      longitude REAL DEFAULT 113.496974,
      elevation REAL DEFAULT 10,
      timezone REAL DEFAULT 7.0,
      offset_subuh INTEGER DEFAULT 0,
      offset_dzuhur INTEGER DEFAULT 0,
      offset_ashar INTEGER DEFAULT 0,
      offset_maghrib INTEGER DEFAULT 0,
      offset_isya INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS prayer_bells (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prayer_name TEXT NOT NULL,
      title TEXT,
      offset_minutes INTEGER DEFAULT 0,
      audio_path TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bell_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      played_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      source TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  const count = db.prepare('SELECT COUNT(*) as c FROM prayer_settings').get();
  if (count.c === 0) {
    db.prepare('INSERT INTO prayer_settings (id, location_name, latitude, longitude, elevation) VALUES (1, ?, ?, ?, ?)').run(
      'Pondok Pesantren Nurul Jadid, Paiton, Probolinggo',
      -7.710508,
      113.496974,
      10
    );
  } else {
    // Pastikan kolom baru tersedia pada database lama
    try { db.exec(`ALTER TABLE prayer_settings ADD COLUMN location_name TEXT DEFAULT 'Pondok Pesantren Nurul Jadid, Paiton, Probolinggo'`); } catch (e) {}
    try { db.exec(`ALTER TABLE prayer_settings ADD COLUMN elevation REAL DEFAULT 10`); } catch (e) {}
    // Sinkronkan ke koordinat presisi Google Maps Nurul Jadid Paiton (-7.710508, 113.496974)
    db.prepare(`
      UPDATE prayer_settings
      SET latitude = -7.710508, longitude = 113.496974, location_name = 'Pondok Pesantren Nurul Jadid, Paiton, Probolinggo', elevation = 10
      WHERE id = 1 AND (ABS(latitude - (-7.979)) < 0.1 OR ABS(latitude - (-7.71105)) < 0.01 OR ABS(latitude - (-7.7126)) < 0.01 OR ABS(latitude - (-7.75)) < 0.01)
    `).run();
  }

  // Isi 7 bel kegiatan default jika tabel routine_bells masih kosong (instalasi baru)
  const routineCount = db.prepare('SELECT COUNT(*) as c FROM routine_bells').get();
  if (routineCount.c === 0) {
    seedDefaultRoutines(false);
  } else {
    // Opsi A: Pertahankan data lama, tapi perbaiki path audio default jika menunjuk ke lokasi komputer lama
    normalizeDefaultAudioPaths();
  }
}

const DEFAULT_ROUTINES = [
  {
    title: "Sholat Tahajjud Berjama'ah",
    time: '03:20',
    days: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/1. BEL KEGIATAN TAHAJJUD 3.20.MP3'
  },
  {
    title: 'Pengajian Kitab Pagi',
    time: '05:30',
    days: ['Senin', 'Rabu', 'Kamis', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/2. BEL KEGIATAN KITAB PAGI 5.30.MP3'
  },
  {
    title: 'Sekolah',
    time: '07:30',
    days: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/3. BEL KEGIATAN MASUK SEKOLAH 7.30.MP3'
  },
  {
    title: 'Pengajian Kitab Sore',
    time: '15:30',
    days: ['Senin', 'Rabu', 'Kamis', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/4. BEL KEGIATAN KITAB SORE 15.30.MP3'
  },
  {
    title: 'Kegiatan Belajar Malam',
    time: '20:00',
    days: ['Selasa', 'Rabu', 'Jumat', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/5. BEL KEGIATAN KBM MALAM 20.00.MP3'
  },
  {
    title: 'Kegiatan Belajar Malam Berakhir',
    time: '22:00',
    days: ['Selasa', 'Rabu', 'Jumat', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/6. BEL KEGIATAN KBM MALAM BERAKHIR 22.00.MP3'
  },
  {
    title: 'Jam Tidur',
    time: '23:00',
    days: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'],
    audio_path: 'assets/audio/7. BEL KEGIATAN WAKTU TIDUR 23.00.MP3'
  }
];

function seedDefaultRoutines(replaceExisting = false) {
  const insertStmt = db.prepare('INSERT INTO routine_bells (title, time, days, audio_path, is_active) VALUES (?, ?, ?, ?, 1)');
  const runSeed = db.transaction(() => {
    if (replaceExisting) {
      db.prepare('DELETE FROM routine_bells').run();
    }
    for (const item of DEFAULT_ROUTINES) {
      insertStmt.run(item.title, item.time, JSON.stringify(item.days), item.audio_path);
    }
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('seed_version', '1.0.2');
  });
  runSeed();
}

function normalizeDefaultAudioPaths() {
  const rows = db.prepare('SELECT id, audio_path FROM routine_bells').all();
  const updateStmt = db.prepare('UPDATE routine_bells SET audio_path = ? WHERE id = ?');
  const defaultFilenames = DEFAULT_ROUTINES.map(r => ({
    filename: path.basename(r.audio_path).toLowerCase(),
    relPath: r.audio_path
  }));

  for (const row of rows) {
    if (!row.audio_path || row.audio_path === 'default') continue;
    const base = path.basename(row.audio_path.replace(/\\/g, '/')).toLowerCase();
    const match = defaultFilenames.find(d => d.filename === base);
    if (match && row.audio_path !== match.relPath) {
      updateStmt.run(match.relPath, row.id);
    }
  }
}

initDatabase();

db.resetToDefaultRoutines = () => {
  seedDefaultRoutines(true);
  return db.prepare('SELECT * FROM routine_bells ORDER BY time ASC').all();
};
db.DEFAULT_ROUTINES = DEFAULT_ROUTINES;

module.exports = db;