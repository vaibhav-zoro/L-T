import { join } from 'node:path';
import { openDb } from './db.ts';
import { createApp } from './app.ts';

const root = join(import.meta.dirname, '..'), dir = process.env.DATA_DIR || join(root, 'data'), port = Number(process.env.PORT || 3000);
const db = openDb(dir), server = createApp(db, dir, join(root, 'dist')).listen(port, () => console.log(`Fabrication tracker is running on http://localhost:${port}`));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.closeAllConnections(); server.close(() => { db.close(); process.exit(0); }); });
