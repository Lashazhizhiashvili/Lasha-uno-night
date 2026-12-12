// Leaderboard storage: Postgres when DATABASE_URL is set (needed on hosts whose disk is wiped on every deploy,
// like Render), otherwise a JSON file on disk (fine for playing locally).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function pgStore(url) {
  const { default: pg } = await import('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, ssl: local || process.env.PGSSL === '0' ? false : { rejectUnauthorized: false } });
  await pool.query(`CREATE TABLE IF NOT EXISTS players (
    uid TEXT PRIMARY KEY, name TEXT NOT NULL, pic TEXT NOT NULL DEFAULT '',
    wins INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  return {
    kind: 'postgres',
    async saveUser({ uid, name, pic }) {
      await pool.query(
        `INSERT INTO players (uid, name, pic) VALUES ($1, $2, $3)
         ON CONFLICT (uid) DO UPDATE SET name = EXCLUDED.name, pic = EXCLUDED.pic, updated_at = now()`,
        [uid, name, pic || ''],
      );
    },
    // users: every signed-in player dealt in ({ uid, name, pic }); winner: the winner's uid or null
    async addResult(users, winner) {
      for (const u of users) {
        const w = u.uid === winner ? 1 : 0;
        await pool.query(
          `INSERT INTO players (uid, name, pic, wins, games) VALUES ($1, $2, $3, $4, 1)
           ON CONFLICT (uid) DO UPDATE SET name = EXCLUDED.name, pic = EXCLUDED.pic, wins = players.wins + $4, games = players.games + 1, updated_at = now()`,
          [u.uid, u.name, u.pic || '', w],
        );
      }
    },
    async top(n) {
      const r = await pool.query('SELECT name, pic, wins, games FROM players WHERE games > 0 ORDER BY wins DESC, games ASC, updated_at ASC LIMIT $1', [n]);
      return r.rows;
    },
  };
}

async function fileStore(file) {
  let data = {};
  try {
    data = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {}
  let writing = Promise.resolve();
  const save = () => {
    writing = writing.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file + '.tmp', JSON.stringify(data));
      await fs.rename(file + '.tmp', file);
    }).catch((e) => console.error('Could not save the leaderboard:', e.message));
    return writing;
  };
  return {
    kind: 'file',
    async saveUser({ uid, name, pic }) {
      const u = data[uid] || (data[uid] = { wins: 0, games: 0, at: Date.now() });
      u.name = name;
      u.pic = pic || '';
      await save();
    },
    async addResult(users, winner) {
      for (const { uid, name, pic } of users) {
        const u = data[uid] || (data[uid] = { wins: 0, games: 0, at: Date.now() });
        u.name = name;
        u.pic = pic || '';
        u.games++;
        if (uid === winner) {
          u.wins++;
          u.at = Date.now();
        }
      }
      await save();
    },
    async top(n) {
      return Object.values(data)
        .filter((u) => u.games > 0)
        .sort((a, b) => b.wins - a.wins || a.games - b.games || a.at - b.at)
        .slice(0, n)
        .map(({ name, pic, wins, games }) => ({ name, pic, wins, games }));
    },
  };
}

export async function makeStore() {
  if (process.env.DATABASE_URL) return pgStore(process.env.DATABASE_URL);
  return fileStore(process.env.LEADERBOARD_FILE || path.join(__dirname, 'data', 'leaderboard.json'));
}
