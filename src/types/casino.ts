export type UserRole = 'user' | 'admin';

export interface User {
  id: number;
  email: string;
  username: string;
  role: UserRole;
  balanceMillimes: number;
  totalDepositedMillimes: number;
  totalWageredMillimes: number;
  totalWonMillimes: number;
  createdAt: string;
  lastActiveAt: string;
}

export type Suit = '♠' | '♥' | '♦' | '♣';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';

export interface Card {
  suit: Suit;
  rank: Rank;
  value: number;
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

export interface GameAnalyticBucket {
  gameType: 'poker' | 'blackjack' | 'roulette' | 'slots';
  rounds: number;
  wins: number;
  totalBetMillimes: number;
  totalPayoutMillimes: number;
}

export interface IntegrityCheck {
  valid: boolean;
  totalChecked: number;
  brokenAtId: string | null;
  lastHash: string;
}

export type SlotSymbolId = 'SEVEN' | 'DIAMOND' | 'CROWN' | 'BAR' | 'EMERALD' | 'SPADE' | 'BELL' | 'CHERRY';

export interface SlotWinLine {
  lineIndex: number;
  symbol: SlotSymbolId;
  symbolLabel: string;
  count: number;
  payoutMillimes: number;
  coords: Array<[number, number]>;
}

export function formatMillimes(millimes: number): string {
  return `${Math.round(millimes).toLocaleString('fr-FR')} millimes`;
}

export function formatTND(millimes: number): string {
  const dinars = millimes / 1000;
  return `${dinars.toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`;
}

export function formatDateFr(iso: string): string {
  try {
    return new Date(iso).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}
