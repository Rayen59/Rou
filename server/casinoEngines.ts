import crypto from 'node:crypto';
import { createProvablyFairProof } from './cryptoVault.ts';

export type Suit = '♠' | '♥' | '♦' | '♣';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';

export interface Card {
  suit: Suit;
  rank: Rank;
  value: number; // 2..14 for Poker
}

const SUITS: Suit[] = ['♠', '♥', '♦', '♣'];
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export function createShuffledDeck(numDecks = 1): Card[] {
  const deck: Card[] = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of SUITS) {
      for (let i = 0; i < RANKS.length; i++) {
        deck.push({ suit, rank: RANKS[i], value: i + 2 });
      }
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

// ---------------- POKER (5-Card Draw vs Croupier) ----------------

export interface PokerEvaluation {
  rankTier: number; // 9=Royal Flush .. 0=High Card
  label: string;
  multiplier: number;
  tieBreakers: number[];
}

export function evaluatePokerHand(cards: Card[]): PokerEvaluation {
  const sorted = [...cards].sort((a, b) => b.value - a.value);
  const values = sorted.map((c) => c.value);
  const suits = sorted.map((c) => c.suit);
  const isFlush = suits.every((s) => s === suits[0]);

  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  const uniqueVals = [...new Set(values)];
  let isStraight = false;
  let straightHigh = 0;
  if (uniqueVals.length === 5) {
    if (uniqueVals[0] - uniqueVals[4] === 4) {
      isStraight = true;
      straightHigh = uniqueVals[0];
    } else if (
      uniqueVals[0] === 14 &&
      uniqueVals[1] === 5 &&
      uniqueVals[2] === 4 &&
      uniqueVals[3] === 3 &&
      uniqueVals[4] === 2
    ) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  if (isFlush && isStraight && straightHigh === 14) {
    return { rankTier: 9, label: 'Quinte Flush Royale', multiplier: 100, tieBreakers: [14] };
  }
  if (isFlush && isStraight) {
    return { rankTier: 8, label: 'Quinte Flush', multiplier: 50, tieBreakers: [straightHigh] };
  }
  if (groups[0][1] === 4) {
    return { rankTier: 7, label: 'Carré', multiplier: 25, tieBreakers: [groups[0][0], groups[1][0]] };
  }
  if (groups[0][1] === 3 && groups[1][1] === 2) {
    return { rankTier: 6, label: 'Full', multiplier: 12, tieBreakers: [groups[0][0], groups[1][0]] };
  }
  if (isFlush) {
    return { rankTier: 5, label: 'Couleur', multiplier: 8, tieBreakers: values };
  }
  if (isStraight) {
    return { rankTier: 4, label: 'Quinte', multiplier: 6, tieBreakers: [straightHigh] };
  }
  if (groups[0][1] === 3) {
    return {
      rankTier: 3,
      label: 'Brelan',
      multiplier: 4,
      tieBreakers: [groups[0][0], groups[1][0], groups[2][0]],
    };
  }
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    return {
      rankTier: 2,
      label: 'Double Paire',
      multiplier: 3,
      tieBreakers: [groups[0][0], groups[1][0], groups[2][0]],
    };
  }
  if (groups[0][1] === 2) {
    return {
      rankTier: 1,
      label: 'Paire',
      multiplier: 2,
      tieBreakers: [groups[0][0], groups[1][0], groups[2][0], groups[3][0]],
    };
  }
  return { rankTier: 0, label: 'Carte Haute', multiplier: 2, tieBreakers: values };
}

export function comparePokerHands(a: PokerEvaluation, b: PokerEvaluation): number {
  if (a.rankTier !== b.rankTier) return a.rankTier - b.rankTier;
  const len = Math.max(a.tieBreakers.length, b.tieBreakers.length);
  for (let i = 0; i < len; i++) {
    const diff = (a.tieBreakers[i] ?? 0) - (b.tieBreakers[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// ---------------- BLACKJACK ----------------

export function calculateBlackjackTotal(hand: Card[]): { total: number; isSoft: boolean; isBlackjack: boolean } {
  let total = 0;
  let aces = 0;
  for (const card of hand) {
    if (card.rank === 'A') {
      total += 11;
      aces += 1;
    } else if (['K', 'Q', 'J', '10'].includes(card.rank)) {
      total += 10;
    } else {
      total += Number(card.rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return {
    total,
    isSoft: aces > 0,
    isBlackjack: hand.length === 2 && total === 21,
  };
}

// ---------------- ROULETTE EUROPÉENNE ----------------

export const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type RouletteBetType =
  | 'straight'
  | 'red'
  | 'black'
  | 'even'
  | 'odd'
  | 'low'
  | 'high'
  | 'dozen1'
  | 'dozen2'
  | 'dozen3'
  | 'col1'
  | 'col2'
  | 'col3';

export interface RouletteBetInput {
  type: RouletteBetType;
  number?: number;
  amountMillimes: number;
}

export function spinRouletteServer(bets: RouletteBetInput[]): {
  winningNumber: number;
  color: 'green' | 'red' | 'black';
  totalBetMillimes: number;
  totalPayoutMillimes: number;
  winningLabels: string[];
  proofHash: string;
} {
  const winningNumber = crypto.randomInt(0, 37);
  const color: 'green' | 'red' | 'black' =
    winningNumber === 0 ? 'green' : RED_NUMBERS.has(winningNumber) ? 'red' : 'black';

  let totalBetMillimes = 0;
  let totalPayoutMillimes = 0;
  const winningLabels: string[] = [];

  for (const bet of bets) {
    totalBetMillimes += bet.amountMillimes;
    let won = false;
    let multiplier = 0;
    let label = '';

    switch (bet.type) {
      case 'straight':
        if (typeof bet.number === 'number' && bet.number === winningNumber) {
          won = true;
          multiplier = 36;
          label = `Plein N° ${bet.number} (35:1)`;
        }
        break;
      case 'red':
        if (color === 'red') {
          won = true;
          multiplier = 2;
          label = 'Rouge (1:1)';
        }
        break;
      case 'black':
        if (color === 'black') {
          won = true;
          multiplier = 2;
          label = 'Noir (1:1)';
        }
        break;
      case 'even':
        if (winningNumber !== 0 && winningNumber % 2 === 0) {
          won = true;
          multiplier = 2;
          label = 'Pair (1:1)';
        }
        break;
      case 'odd':
        if (winningNumber !== 0 && winningNumber % 2 === 1) {
          won = true;
          multiplier = 2;
          label = 'Impair (1:1)';
        }
        break;
      case 'low':
        if (winningNumber >= 1 && winningNumber <= 18) {
          won = true;
          multiplier = 2;
          label = 'Manque 1-18 (1:1)';
        }
        break;
      case 'high':
        if (winningNumber >= 19 && winningNumber <= 36) {
          won = true;
          multiplier = 2;
          label = 'Passe 19-36 (1:1)';
        }
        break;
      case 'dozen1':
        if (winningNumber >= 1 && winningNumber <= 12) {
          won = true;
          multiplier = 3;
          label = '1ère Douzaine (2:1)';
        }
        break;
      case 'dozen2':
        if (winningNumber >= 13 && winningNumber <= 24) {
          won = true;
          multiplier = 3;
          label = '2ème Douzaine (2:1)';
        }
        break;
      case 'dozen3':
        if (winningNumber >= 25 && winningNumber <= 36) {
          won = true;
          multiplier = 3;
          label = '3ème Douzaine (2:1)';
        }
        break;
      case 'col1':
        if (winningNumber !== 0 && winningNumber % 3 === 1) {
          won = true;
          multiplier = 3;
          label = 'Colonne 1 (2:1)';
        }
        break;
      case 'col2':
        if (winningNumber !== 0 && winningNumber % 3 === 2) {
          won = true;
          multiplier = 3;
          label = 'Colonne 2 (2:1)';
        }
        break;
      case 'col3':
        if (winningNumber !== 0 && winningNumber % 3 === 0) {
          won = true;
          multiplier = 3;
          label = 'Colonne 3 (2:1)';
        }
        break;
    }

    if (won) {
      totalPayoutMillimes += bet.amountMillimes * multiplier;
      winningLabels.push(label);
    }
  }

  const proof = createProvablyFairProof('roulette', { winningNumber, color, totalPayoutMillimes });
  return {
    winningNumber,
    color,
    totalBetMillimes,
    totalPayoutMillimes,
    winningLabels,
    proofHash: proof.proofSignature,
  };
}

// ---------------- MACHINES À SOUS (5x3, 10 Paylines) ----------------

export type SlotSymbolId = 'SEVEN' | 'DIAMOND' | 'CROWN' | 'BAR' | 'EMERALD' | 'SPADE' | 'BELL' | 'CHERRY';

interface SlotSymbolDef {
  id: SlotSymbolId;
  label: string;
  weight: number;
  mult3: number;
  mult4: number;
  mult5: number;
}

export const SLOT_SYMBOLS: SlotSymbolDef[] = [
  { id: 'SEVEN', label: '777 Impérial', weight: 4, mult3: 15, mult4: 50, mult5: 150 },
  { id: 'DIAMOND', label: 'Diamant Royal', weight: 6, mult3: 10, mult4: 30, mult5: 90 },
  { id: 'CROWN', label: "Couronne d'Or", weight: 8, mult3: 7, mult4: 20, mult5: 60 },
  { id: 'BAR', label: 'Lingot TND', weight: 10, mult3: 5, mult4: 15, mult5: 40 },
  { id: 'EMERALD', label: 'Émeraude', weight: 14, mult3: 3, mult4: 8, mult5: 25 },
  { id: 'SPADE', label: 'As de Pique', weight: 16, mult3: 2.5, mult4: 6, mult5: 18 },
  { id: 'BELL', label: "Cloche d'Or", weight: 20, mult3: 2, mult4: 5, mult5: 12 },
  { id: 'CHERRY', label: 'Cerise Impériale', weight: 22, mult3: 1.5, mult4: 4, mult5: 10 },
];

const TOTAL_WEIGHT = SLOT_SYMBOLS.reduce((acc, s) => acc + s.weight, 0);

// 10 Paylines over 5 columns x 3 rows (row index 0..2 per column 0..4)
const PAYLINES: number[][] = [
  [1, 1, 1, 1, 1], // Ligne 1: Centre
  [0, 0, 0, 0, 0], // Ligne 2: Haut
  [2, 2, 2, 2, 2], // Ligne 3: Bas
  [0, 1, 2, 1, 0], // Ligne 4: V
  [2, 1, 0, 1, 2], // Ligne 5: V inversé
  [0, 0, 1, 2, 2], // Ligne 6: Diagonale desc
  [2, 2, 1, 0, 0], // Ligne 7: Diagonale mont
  [1, 0, 1, 2, 1], // Ligne 8: Zigzag A
  [1, 2, 1, 0, 1], // Ligne 9: Zigzag B
  [0, 1, 1, 1, 0], // Ligne 10: Arche
];

function drawSlotSymbol(): SlotSymbolId {
  let roll = crypto.randomInt(0, TOTAL_WEIGHT);
  for (const sym of SLOT_SYMBOLS) {
    if (roll < sym.weight) return sym.id;
    roll -= sym.weight;
  }
  return 'CHERRY';
}

export interface SlotWinLine {
  lineIndex: number;
  symbol: SlotSymbolId;
  symbolLabel: string;
  count: number;
  payoutMillimes: number;
  coords: Array<[number, number]>;
}

export function spinSlotsServer(betMillimes: number): {
  grid: SlotSymbolId[][]; // 5 columns, each length 3
  winningLines: SlotWinLine[];
  scatterCount: number;
  scatterBonusMillimes: number;
  totalPayoutMillimes: number;
  winningItem: string;
  proofHash: string;
} {
  const grid: SlotSymbolId[][] = [];
  let diamondCount = 0;
  for (let col = 0; col < 5; col++) {
    const reel: SlotSymbolId[] = [];
    for (let row = 0; row < 3; row++) {
      const sym = drawSlotSymbol();
      if (sym === 'DIAMOND') diamondCount++;
      reel.push(sym);
    }
    grid.push(reel);
  }

  const lineBet = betMillimes / 10;
  const winningLines: SlotWinLine[] = [];
  let totalPayoutMillimes = 0;

  for (let l = 0; l < PAYLINES.length; l++) {
    const pattern = PAYLINES[l];
    const first = grid[0][pattern[0]];
    let count = 1;
    for (let c = 1; c < 5; c++) {
      if (grid[c][pattern[c]] === first) {
        count++;
      } else {
        break;
      }
    }
    if (count >= 3) {
      const def = SLOT_SYMBOLS.find((s) => s.id === first)!;
      const mult = count === 5 ? def.mult5 : count === 4 ? def.mult4 : def.mult3;
      const linePayout = Math.round(lineBet * mult);
      totalPayoutMillimes += linePayout;
      winningLines.push({
        lineIndex: l + 1,
        symbol: first,
        symbolLabel: def.label,
        count,
        payoutMillimes: linePayout,
        coords: pattern.slice(0, count).map((r, c) => [c, r]),
      });
    }
  }

  let scatterBonusMillimes = 0;
  if (diamondCount >= 3) {
    const scatterMult = diamondCount >= 5 ? 25 : diamondCount === 4 ? 8 : 3;
    scatterBonusMillimes = Math.round(betMillimes * scatterMult);
    totalPayoutMillimes += scatterBonusMillimes;
  }

  const parts: string[] = [];
  for (const wl of winningLines) {
    parts.push(`Ligne ${wl.lineIndex}: ${wl.count}× ${wl.symbolLabel}`);
  }
  if (scatterBonusMillimes > 0) {
    parts.push(`Bonus Scatter ${diamondCount}× Diamant`);
  }

  const winningItem = parts.length > 0 ? parts.slice(0, 3).join(' · ') : 'Aucun alignement gagnant';
  const proof = createProvablyFairProof('slots', { grid, totalPayoutMillimes });

  return {
    grid,
    winningLines,
    scatterCount: diamondCount,
    scatterBonusMillimes,
    totalPayoutMillimes,
    winningItem,
    proofHash: proof.proofSignature,
  };
}
