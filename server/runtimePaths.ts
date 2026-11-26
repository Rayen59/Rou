import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveWritableDataDir(): string {
  const candidates: string[] = [];

  if (process.env.DATA_DIR && process.env.DATA_DIR.trim().length > 0) {
    candidates.push(path.resolve(process.env.DATA_DIR.trim()));
  }

  if (!process.env.VERCEL) {
    candidates.push(path.resolve(process.cwd(), 'data'));
  }

  candidates.push(path.join(os.tmpdir(), 'salon-imperial-data'));

  for (const dir of candidates) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next fallback directory
    }
  }

  return os.tmpdir();
}
