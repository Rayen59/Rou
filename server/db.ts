import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  computeLedgerHash,
  decryptPayload,
  encryptPayload,
  hashPassword,
  verifyPassword,
} from './cryptoVault.ts';
import { resolveWritableDataDir } from './runtimePaths.ts';

const DATA_DIR = resolveWritableDataDir();
const DB_PATH = path.join(DATA_DIR, 'casino_vault.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
    balance_millimes INTEGER NOT NULL DEFAULT 0,
    total_deposited_millimes INTEGER NOT NULL DEFAULT 0,
    total_wagered_millimes INTEGER NOT NULL DEFAULT 0,
    total_won_millimes INTEGER NOT NULL DEFAULT 0,
    encrypted_profile TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_active_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('admin_deposit', 'admin_debit', 'game_bet', 'game_win')),
    amount_millimes INTEGER NOT NULL,
    balance_after_millimes INTEGER NOT NULL,
    game_type TEXT,
    summary TEXT NOT NULL,
    encrypted_meta TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    record_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS game_rounds (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    game_type TEXT NOT NULL CHECK(game_type IN ('poker', 'blackjack', 'roulette', 'slots')),
    bet_millimes INTEGER NOT NULL,
    payout_millimes INTEGER NOT NULL,
    net_millimes INTEGER NOT NULL,
    is_win INTEGER NOT NULL DEFAULT 0,
    winning_item TEXT NOT NULL,
    proof_hash TEXT NOT NULL,
    encrypted_details TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS active_game_states (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    game_type TEXT NOT NULL,
    encrypted_state TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

export interface PublicUser {
  id: number;
  email: string;
  username: string;
  role: 'user' | 'admin';
  balanceMillimes: number;
  totalDepositedMillimes: number;
  totalWageredMillimes: number;
  totalWonMillimes: number;
  createdAt: string;
  lastActiveAt: string;
}

export interface TransactionRecord {
  id: string;
  userId: number;
  userEmail: string;
  username: string;
  type: 'admin_deposit' | 'admin_debit' | 'game_bet' | 'game_win';
  amountMillimes: number;
  balanceAfterMillimes: number;
  gameType: string | null;
  summary: string;
  meta: Record<string, unknown>;
  prevHash: string;
  recordHash: string;
  createdAt: string;
}

export interface GameRoundRecord {
  id: string;
  userId: number;
  userEmail: string;
  username: string;
  gameType: 'poker' | 'blackjack' | 'roulette' | 'slots';
  betMillimes: number;
  payoutMillimes: number;
  netMillimes: number;
  isWin: boolean;
  winningItem: string;
  proofHash: string;
  details: Record<string, unknown>;
  createdAt: string;
}

interface RawUserRow {
  id: number;
  email: string;
  username: string;
  password_hash: string;
  role: 'user' | 'admin';
  balance_millimes: number;
  total_deposited_millimes: number;
  total_wagered_millimes: number;
  total_won_millimes: number;
  encrypted_profile: string;
  created_at: string;
  last_active_at: string;
}

function mapUser(row: RawUserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    balanceMillimes: Number(row.balance_millimes),
    totalDepositedMillimes: Number(row.total_deposited_millimes),
    totalWageredMillimes: Number(row.total_wagered_millimes),
    totalWonMillimes: Number(row.total_won_millimes),
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at,
  };
}

export function bootstrapAdminAccount(): void {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin12@gmail.com').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_INITIAL_PASSWORD || 'nimda21';
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail) as { id: number } | undefined;
  if (!existing) {
    const now = new Date().toISOString();
    const pwdHash = hashPassword(adminPassword);
    const encProfile = encryptPayload({
      registeredVia: 'system_bootstrap',
      currency: 'TND_MILLIMES',
      clearance: 'SUPER_ADMIN',
    });
    db.prepare(`
      INSERT INTO users (
        email, username, password_hash, role,
        balance_millimes, total_deposited_millimes, total_wagered_millimes, total_won_millimes,
        encrypted_profile, created_at, last_active_at
      ) VALUES (?, ?, ?, 'admin', 0, 0, 0, 0, ?, ?, ?)
    `).run(adminEmail, 'Administrateur Principal', pwdHash, encProfile, now, now);
  }
}

bootstrapAdminAccount();

export function createUserAccount(emailInput: string, usernameInput: string, passwordInput: string): PublicUser {
  const email = emailInput.toLowerCase().trim();
  const username = usernameInput.trim();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new Error('EMAIL_EXISTS');
  }
  const now = new Date().toISOString();
  const pwdHash = hashPassword(passwordInput);
  const encProfile = encryptPayload({
    registeredVia: 'web_signup',
    currency: 'TND_MILLIMES',
    initialBalanceMillimes: 0,
  });
  const result = db.prepare(`
    INSERT INTO users (
      email, username, password_hash, role,
      balance_millimes, total_deposited_millimes, total_wagered_millimes, total_won_millimes,
      encrypted_profile, created_at, last_active_at
    ) VALUES (?, ?, ?, 'user', 0, 0, 0, 0, ?, ?, ?)
  `).run(email, username, pwdHash, encProfile, now, now);

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid)) as unknown as RawUserRow;
  return mapUser(row);
}

export function authenticateUser(emailInput: string, passwordInput: string): PublicUser | null {
  const email = emailInput.toLowerCase().trim();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as unknown as RawUserRow | undefined;
  if (!row) return null;
  if (!verifyPassword(passwordInput, row.password_hash)) return null;
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, row.id);
  row.last_active_at = now;
  return mapUser(row);
}

export function getUserById(userId: number): PublicUser | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as RawUserRow | undefined;
  return row ? mapUser(row) : null;
}

export function listAllUsers(): PublicUser[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as unknown as RawUserRow[];
  return rows.map(mapUser);
}

function getLatestLedgerHash(): string {
  const row = db.prepare('SELECT record_hash FROM transactions ORDER BY rowid DESC LIMIT 1').get() as
    | { record_hash: string }
    | undefined;
  return row ? row.record_hash : 'GENESIS_SALON_IMPERIAL_2026';
}

export function appendTransactionAtomic(params: {
  userId: number;
  type: 'admin_deposit' | 'admin_debit' | 'game_bet' | 'game_win';
  amountMillimes: number;
  gameType?: string | null;
  summary: string;
  meta: Record<string, unknown>;
  updateStats?: {
    depositedDelta?: number;
    wageredDelta?: number;
    wonDelta?: number;
  };
}): { user: PublicUser; tx: TransactionRecord } {
  if (!Number.isInteger(params.amountMillimes) || params.amountMillimes <= 0) {
    throw new Error('INVALID_AMOUNT');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as unknown as RawUserRow | undefined;
    if (!userRow) {
      throw new Error('USER_NOT_FOUND');
    }

    const isCredit = params.type === 'admin_deposit' || params.type === 'game_win';
    const currentBal = Number(userRow.balance_millimes);
    const nextBal = isCredit ? currentBal + params.amountMillimes : currentBal - params.amountMillimes;

    if (nextBal < 0) {
      throw new Error('INSUFFICIENT_FUNDS');
    }

    const now = new Date().toISOString();
    const depDelta = params.updateStats?.depositedDelta ?? 0;
    const wagDelta = params.updateStats?.wageredDelta ?? 0;
    const wonDelta = params.updateStats?.wonDelta ?? 0;

    db.prepare(`
      UPDATE users
      SET balance_millimes = ?,
          total_deposited_millimes = total_deposited_millimes + ?,
          total_wagered_millimes = total_wagered_millimes + ?,
          total_won_millimes = total_won_millimes + ?,
          last_active_at = ?
      WHERE id = ?
    `).run(nextBal, depDelta, wagDelta, wonDelta, now, params.userId);

    const txId = `TX-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const prevHash = getLatestLedgerHash();
    const encryptedMeta = encryptPayload(params.meta);
    const recordHash = computeLedgerHash({
      prevHash,
      txId,
      userId: params.userId,
      type: params.type,
      amountMillimes: params.amountMillimes,
      balanceAfterMillimes: nextBal,
      createdAt: now,
      encryptedMeta,
    });

    db.prepare(`
      INSERT INTO transactions (
        id, user_id, type, amount_millimes, balance_after_millimes,
        game_type, summary, encrypted_meta, prev_hash, record_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txId,
      params.userId,
      params.type,
      params.amountMillimes,
      nextBal,
      params.gameType ?? null,
      params.summary,
      encryptedMeta,
      prevHash,
      recordHash,
      now
    );

    const updatedUserRow = db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as unknown as RawUserRow;
    db.exec('COMMIT');

    const user = mapUser(updatedUserRow);
    const tx: TransactionRecord = {
      id: txId,
      userId: user.id,
      userEmail: user.email,
      username: user.username,
      type: params.type,
      amountMillimes: params.amountMillimes,
      balanceAfterMillimes: nextBal,
      gameType: params.gameType ?? null,
      summary: params.summary,
      meta: params.meta,
      prevHash,
      recordHash,
      createdAt: now,
    };
    return { user, tx };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function recordGameRound(params: {
  userId: number;
  gameType: 'poker' | 'blackjack' | 'roulette' | 'slots';
  betMillimes: number;
  payoutMillimes: number;
  winningItem: string;
  proofHash: string;
  details: Record<string, unknown>;
}): GameRoundRecord {
  const id = `RND-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const netMillimes = params.payoutMillimes - params.betMillimes;
  const isWin = params.payoutMillimes > 0 ? 1 : 0;
  const encryptedDetails = encryptPayload(params.details);

  db.prepare(`
    INSERT INTO game_rounds (
      id, user_id, game_type, bet_millimes, payout_millimes, net_millimes,
      is_win, winning_item, proof_hash, encrypted_details, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.userId,
    params.gameType,
    params.betMillimes,
    params.payoutMillimes,
    netMillimes,
    isWin,
    params.winningItem,
    params.proofHash,
    encryptedDetails,
    now
  );

  const user = getUserById(params.userId)!;
  return {
    id,
    userId: params.userId,
    userEmail: user.email,
    username: user.username,
    gameType: params.gameType,
    betMillimes: params.betMillimes,
    payoutMillimes: params.payoutMillimes,
    netMillimes,
    isWin: isWin === 1,
    winningItem: params.winningItem,
    proofHash: params.proofHash,
    details: params.details,
    createdAt: now,
  };
}

export function listTransactions(userId?: number, limit = 200): TransactionRecord[] {
  const query = userId
    ? `SELECT t.*, u.email as user_email, u.username as username
       FROM transactions t JOIN users u ON t.user_id = u.id
       WHERE t.user_id = ? ORDER BY t.rowid DESC LIMIT ?`
    : `SELECT t.*, u.email as user_email, u.username as username
       FROM transactions t JOIN users u ON t.user_id = u.id
       ORDER BY t.rowid DESC LIMIT ?`;
  const rows = (userId ? db.prepare(query).all(userId, limit) : db.prepare(query).all(limit)) as Array<{
    id: string;
    user_id: number;
    user_email: string;
    username: string;
    type: TransactionRecord['type'];
    amount_millimes: number;
    balance_after_millimes: number;
    game_type: string | null;
    summary: string;
    encrypted_meta: string;
    prev_hash: string;
    record_hash: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email,
    username: r.username,
    type: r.type,
    amountMillimes: Number(r.amount_millimes),
    balanceAfterMillimes: Number(r.balance_after_millimes),
    gameType: r.game_type,
    summary: r.summary,
    meta: decryptPayload<Record<string, unknown>>(r.encrypted_meta),
    prevHash: r.prev_hash,
    recordHash: r.record_hash,
    createdAt: r.created_at,
  }));
}

export function listGameRounds(userId?: number, limit = 200): GameRoundRecord[] {
  const query = userId
    ? `SELECT g.*, u.email as user_email, u.username as username
       FROM game_rounds g JOIN users u ON g.user_id = u.id
       WHERE g.user_id = ? ORDER BY g.rowid DESC LIMIT ?`
    : `SELECT g.*, u.email as user_email, u.username as username
       FROM game_rounds g JOIN users u ON g.user_id = u.id
       ORDER BY g.rowid DESC LIMIT ?`;
  const rows = (userId ? db.prepare(query).all(userId, limit) : db.prepare(query).all(limit)) as Array<{
    id: string;
    user_id: number;
    user_email: string;
    username: string;
    game_type: GameRoundRecord['gameType'];
    bet_millimes: number;
    payout_millimes: number;
    net_millimes: number;
    is_win: number;
    winning_item: string;
    proof_hash: string;
    encrypted_details: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email,
    username: r.username,
    gameType: r.game_type,
    betMillimes: Number(r.bet_millimes),
    payoutMillimes: Number(r.payout_millimes),
    netMillimes: Number(r.net_millimes),
    isWin: r.is_win === 1,
    winningItem: r.winning_item,
    proofHash: r.proof_hash,
    details: decryptPayload<Record<string, unknown>>(r.encrypted_details),
    createdAt: r.created_at,
  }));
}

export function verifyLedgerIntegrity(): {
  valid: boolean;
  totalChecked: number;
  brokenAtId: string | null;
  lastHash: string;
} {
  const rows = db.prepare('SELECT * FROM transactions ORDER BY rowid ASC').all() as Array<{
    id: string;
    user_id: number;
    type: string;
    amount_millimes: number;
    balance_after_millimes: number;
    encrypted_meta: string;
    prev_hash: string;
    record_hash: string;
    created_at: string;
  }>;

  let expectedPrev = 'GENESIS_SALON_IMPERIAL_2026';
  for (const r of rows) {
    try {
      decryptPayload(r.encrypted_meta);
    } catch {
      return { valid: false, totalChecked: rows.length, brokenAtId: r.id, lastHash: r.record_hash };
    }
    const recomputed = computeLedgerHash({
      prevHash: expectedPrev,
      txId: r.id,
      userId: r.user_id,
      type: r.type,
      amountMillimes: Number(r.amount_millimes),
      balanceAfterMillimes: Number(r.balance_after_millimes),
      createdAt: r.created_at,
      encryptedMeta: r.encrypted_meta,
    });
    if (r.prev_hash !== expectedPrev || r.record_hash !== recomputed) {
      return { valid: false, totalChecked: rows.length, brokenAtId: r.id, lastHash: r.record_hash };
    }
    expectedPrev = r.record_hash;
  }

  return { valid: true, totalChecked: rows.length, brokenAtId: null, lastHash: expectedPrev };
}

export function saveActiveGameState(id: string, userId: number, gameType: string, state: unknown): void {
  const now = new Date().toISOString();
  const enc = encryptPayload(state);
  db.prepare(`
    INSERT INTO active_game_states (id, user_id, game_type, encrypted_state, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET encrypted_state = excluded.encrypted_state, updated_at = excluded.updated_at
  `).run(id, userId, gameType, enc, now, now);
}

export function loadActiveGameState<T>(id: string, userId: number): T | null {
  const row = db
    .prepare('SELECT encrypted_state FROM active_game_states WHERE id = ? AND user_id = ?')
    .get(id, userId) as { encrypted_state: string } | undefined;
  if (!row) return null;
  return decryptPayload<T>(row.encrypted_state);
}

export function deleteActiveGameState(id: string): void {
  db.prepare('DELETE FROM active_game_states WHERE id = ?').run(id);
}
