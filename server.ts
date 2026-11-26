import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  calculateBlackjackTotal,
  comparePokerHands,
  createShuffledDeck,
  evaluatePokerHand,
  spinRouletteServer,
  spinSlotsServer,
  type Card,
  type RouletteBetInput,
} from './server/casinoEngines.ts';
import { createProvablyFairProof, signSessionToken, verifySessionToken, type SessionClaims } from './server/cryptoVault.ts';
import {
  appendTransactionAtomic,
  authenticateUser,
  createUserAccount,
  deleteActiveGameState,
  getUserById,
  listAllUsers,
  listGameRounds,
  listTransactions,
  loadActiveGameState,
  recordGameRound,
  saveActiveGameState,
  verifyLedgerIntegrity,
} from './server/db.ts';

dotenv.config();

interface AuthenticatedRequest extends Request {
  auth?: SessionClaims;
}

interface PokerSessionState {
  deck: Card[];
  playerHand: Card[];
  croupierHand: Card[];
  betMillimes: number;
}

interface BlackjackSessionState {
  deck: Card[];
  playerHand: Card[];
  croupierHand: Card[];
  betMillimes: number;
}

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// ---------------- HYBRID REAL-TIME HUB (WEBSOCKET + SSE) ----------------

interface ClientSocket extends WebSocket {
  userId?: number;
  role?: 'user' | 'admin';
  isAlive?: boolean;
}

interface SseClient {
  res: Response;
  userId: number;
  role: 'user' | 'admin';
}

const connectedSockets = new Set<ClientSocket>();
const sseClients = new Set<SseClient>();

function getOnlineUserIds(): number[] {
  const ids = new Set<number>();
  for (const sock of connectedSockets) {
    if (sock.readyState === WebSocket.OPEN && typeof sock.userId === 'number') {
      ids.add(sock.userId);
    }
  }
  for (const client of sseClients) {
    ids.add(client.userId);
  }
  return [...ids];
}

function broadcastToAdmins(event: string, data: unknown): void {
  const timestamp = new Date().toISOString();
  const payload = JSON.stringify({ event, data, timestamp });
  for (const sock of connectedSockets) {
    if (sock.readyState === WebSocket.OPEN && sock.role === 'admin') {
      sock.send(payload);
    }
  }
  for (const client of sseClients) {
    if (client.role === 'admin') {
      client.res.write(`event: ${event}\ndata: ${payload}\n\n`);
    }
  }
}

function sendToUser(userId: number, event: string, data: unknown): void {
  const timestamp = new Date().toISOString();
  const payload = JSON.stringify({ event, data, timestamp });
  for (const sock of connectedSockets) {
    if (sock.readyState === WebSocket.OPEN && sock.userId === userId) {
      sock.send(payload);
    }
  }
  for (const client of sseClients) {
    if (client.userId === userId) {
      client.res.write(`event: ${event}\ndata: ${payload}\n\n`);
    }
  }
}

if (!process.env.VERCEL) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: ClientSocket, req) => {
    ws.isAlive = true;
    try {
      const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
      const token = url.searchParams.get('token');
      if (token) {
        const claims = verifySessionToken(token);
        if (claims) {
          ws.userId = claims.uid;
          ws.role = claims.role;
        }
      }
    } catch {
      // ignore malformed query
    }

    connectedSockets.add(ws);
    broadcastToAdmins('presence:update', { onlineUserIds: getOnlineUserIds() });

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const claims = verifySessionToken(msg.token);
          if (claims) {
            ws.userId = claims.uid;
            ws.role = claims.role;
            ws.send(JSON.stringify({ event: 'auth:ok', data: { userId: claims.uid, role: claims.role } }));
            broadcastToAdmins('presence:update', { onlineUserIds: getOnlineUserIds() });
          }
        }
      } catch {
        // ignore invalid frames
      }
    });

    ws.on('close', () => {
      connectedSockets.delete(ws);
      broadcastToAdmins('presence:update', { onlineUserIds: getOnlineUserIds() });
    });
  });

  setInterval(() => {
    for (const ws of connectedSockets) {
      if (ws.isAlive === false) {
        connectedSockets.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 25000);
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    nodeVersion: process.version,
    runtime: process.env.VERCEL ? 'vercel' : process.env.RENDER ? 'render' : 'node',
    realtime: {
      websocket: !process.env.VERCEL,
      sse: true,
    },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/stream', (req, res) => {
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const authHeader = req.headers.authorization;
  const rawToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;
  const claims = rawToken ? verifySessionToken(rawToken) : null;
  if (!claims) {
    res.status(401).json({ error: 'Authentification requise pour le flux temps réel.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const client: SseClient = { res, userId: claims.uid, role: claims.role };
  sseClients.add(client);
  res.write(`event: connected\ndata: ${JSON.stringify({ userId: claims.uid, role: claims.role })}\n\n`);
  broadcastToAdmins('presence:update', { onlineUserIds: getOnlineUserIds() });

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(client);
    broadcastToAdmins('presence:update', { onlineUserIds: getOnlineUserIds() });
  });
});

// ---------------- AUTH MIDDLEWARE ----------------

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const claims = verifySessionToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Session expirée ou invalide.' });
    return;
  }
  req.auth = claims;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'admin') {
    res.status(403).json({ error: 'Accès réservé à l’administrateur.' });
    return;
  }
  next();
}

// ---------------- AUTH ROUTES ----------------

app.post('/api/auth/register', (req, res) => {
  try {
    const { email, username, password } = req.body as {
      email?: unknown;
      username?: unknown;
      password?: unknown;
    };
    if (
      typeof email !== 'string' ||
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      !email.includes('@') ||
      username.trim().length < 2 ||
      password.length < 4
    ) {
      res.status(400).json({ error: 'Email valide, pseudo (2+ car.) et mot de passe (4+ car.) requis.' });
      return;
    }
    const user = createUserAccount(email, username, password);
    const token = signSessionToken({ uid: user.id, email: user.email, role: user.role });
    broadcastToAdmins('user:registered', { user });
    res.status(201).json({ user, token });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({ error: 'Un compte existe déjà avec cet email.' });
      return;
    }
    res.status(500).json({ error: 'Erreur lors de la création du compte.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body as { email?: unknown; password?: unknown };
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Email et mot de passe requis.' });
    return;
  }
  const user = authenticateUser(email, password);
  if (!user) {
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }
  const token = signSessionToken({ uid: user.id, email: user.email, role: user.role });
  broadcastToAdmins('user:updated', { user });
  res.json({ user, token });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = getUserById(req.auth!.uid);
  if (!user) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  res.json({ user });
});

app.get('/api/user/history', requireAuth, (req: AuthenticatedRequest, res) => {
  const transactions = listTransactions(req.auth!.uid, 100);
  const gameRounds = listGameRounds(req.auth!.uid, 100);
  res.json({ transactions, gameRounds });
});

// ---------------- HELPER TO SETTLE & BROADCAST ----------------

function settleGameResult(params: {
  userId: number;
  gameType: 'poker' | 'blackjack' | 'roulette' | 'slots';
  betMillimes: number;
  payoutMillimes: number;
  winningItem: string;
  proofHash: string;
  details: Record<string, unknown>;
}) {
  let latestUser = getUserById(params.userId)!;
  if (params.payoutMillimes > 0) {
    const winRes = appendTransactionAtomic({
      userId: params.userId,
      type: 'game_win',
      amountMillimes: params.payoutMillimes,
      gameType: params.gameType,
      summary: `Gain ${params.gameType.toUpperCase()} — ${params.winningItem}`,
      meta: {
        betMillimes: params.betMillimes,
        payoutMillimes: params.payoutMillimes,
        winningItem: params.winningItem,
        proofHash: params.proofHash,
      },
      updateStats: { wonDelta: params.payoutMillimes },
    });
    latestUser = winRes.user;
    broadcastToAdmins('tx:created', { tx: winRes.tx });
  }

  const round = recordGameRound(params);
  broadcastToAdmins('game:settled', { round, user: latestUser });
  broadcastToAdmins('user:updated', { user: latestUser });
  sendToUser(params.userId, 'balance:updated', { user: latestUser });

  return { user: latestUser, round };
}

// ---------------- GAME 1: POKER (5-CARD DRAW VS CROUPIER) ----------------

app.post('/api/games/poker/deal', requireAuth, (req: AuthenticatedRequest, res) => {
  const { betMillimes } = req.body as { betMillimes?: unknown };
  if (typeof betMillimes !== 'number' || !Number.isInteger(betMillimes) || betMillimes < 100 || betMillimes > 500000) {
    res.status(400).json({ error: 'Mise invalide (100 à 500 000 millimes).' });
    return;
  }
  try {
    const betRes = appendTransactionAtomic({
      userId: req.auth!.uid,
      type: 'game_bet',
      amountMillimes: betMillimes,
      gameType: 'poker',
      summary: `Mise Poker 5-Draw (${(betMillimes / 1000).toFixed(3)} TND)`,
      meta: { betMillimes },
      updateStats: { wageredDelta: betMillimes },
    });

    const deck = createShuffledDeck(1);
    const playerHand = deck.splice(0, 5);
    const croupierHand = deck.splice(0, 5);
    const roundId = `PKR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const state: PokerSessionState = { deck, playerHand, croupierHand, betMillimes };
    saveActiveGameState(roundId, req.auth!.uid, 'poker', state);

    broadcastToAdmins('tx:created', { tx: betRes.tx });
    broadcastToAdmins('user:updated', { user: betRes.user });

    res.json({
      roundId,
      playerHand,
      playerEval: evaluatePokerHand(playerHand),
      betMillimes,
      user: betRes.user,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
      res.status(400).json({ error: 'Solde insuffisant. Demandez un dépôt à l’administrateur.' });
      return;
    }
    res.status(500).json({ error: 'Impossible de distribuer la partie de Poker.' });
  }
});

app.post('/api/games/poker/draw', requireAuth, (req: AuthenticatedRequest, res) => {
  const { roundId, holdIndices, doubleBet } = req.body as {
    roundId?: unknown;
    holdIndices?: unknown;
    doubleBet?: unknown;
  };
  if (typeof roundId !== 'string') {
    res.status(400).json({ error: 'Identifiant de partie invalide.' });
    return;
  }
  const state = loadActiveGameState<PokerSessionState>(roundId, req.auth!.uid);
  if (!state) {
    res.status(404).json({ error: 'Partie Poker introuvable ou déjà terminée.' });
    return;
  }

  let totalBet = state.betMillimes;
  try {
    if (doubleBet === true) {
      const extraBetRes = appendTransactionAtomic({
        userId: req.auth!.uid,
        type: 'game_bet',
        amountMillimes: state.betMillimes,
        gameType: 'poker',
        summary: `Relance Poker (${(state.betMillimes / 1000).toFixed(3)} TND)`,
        meta: { roundId, extraBet: state.betMillimes },
        updateStats: { wageredDelta: state.betMillimes },
      });
      totalBet += state.betMillimes;
      broadcastToAdmins('tx:created', { tx: extraBetRes.tx });
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
      res.status(400).json({ error: 'Solde insuffisant pour doubler la mise.' });
      return;
    }
    res.status(500).json({ error: 'Erreur lors de la relance.' });
    return;
  }

  const held = new Set<number>(
    Array.isArray(holdIndices) ? holdIndices.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 5) : []
  );

  const finalPlayerHand = state.playerHand.map((card, idx) => (held.has(idx) ? card : state.deck.shift()!));
  const playerEval = evaluatePokerHand(finalPlayerHand);
  const croupierEval = evaluatePokerHand(state.croupierHand);
  const cmp = comparePokerHands(playerEval, croupierEval);

  let payoutMillimes = 0;
  let outcome: 'win' | 'push' | 'lose' = 'lose';
  let winningItem = `Croupier (${croupierEval.label}) bat Joueur (${playerEval.label})`;

  if (cmp > 0) {
    outcome = 'win';
    payoutMillimes = totalBet * playerEval.multiplier;
    winningItem = `${playerEval.label} (${playerEval.multiplier}×) vs ${croupierEval.label}`;
  } else if (cmp === 0) {
    outcome = 'push';
    payoutMillimes = totalBet;
    winningItem = `Égalité — ${playerEval.label}`;
  }

  deleteActiveGameState(roundId);
  const proof = createProvablyFairProof('poker', { finalPlayerHand, croupierHand: state.croupierHand, payoutMillimes });
  const settled = settleGameResult({
    userId: req.auth!.uid,
    gameType: 'poker',
    betMillimes: totalBet,
    payoutMillimes,
    winningItem,
    proofHash: proof.proofSignature,
    details: {
      playerHand: finalPlayerHand,
      croupierHand: state.croupierHand,
      playerRank: playerEval.label,
      croupierRank: croupierEval.label,
      outcome,
    },
  });

  res.json({
    playerHand: finalPlayerHand,
    croupierHand: state.croupierHand,
    playerEval,
    croupierEval,
    outcome,
    betMillimes: totalBet,
    payoutMillimes,
    winningItem,
    proofHash: proof.proofSignature,
    user: settled.user,
  });
});

// ---------------- GAME 2: BLACKJACK ROYAL ----------------

app.post('/api/games/blackjack/deal', requireAuth, (req: AuthenticatedRequest, res) => {
  const { betMillimes } = req.body as { betMillimes?: unknown };
  if (typeof betMillimes !== 'number' || !Number.isInteger(betMillimes) || betMillimes < 100 || betMillimes > 500000) {
    res.status(400).json({ error: 'Mise invalide (100 à 500 000 millimes).' });
    return;
  }

  try {
    const betRes = appendTransactionAtomic({
      userId: req.auth!.uid,
      type: 'game_bet',
      amountMillimes: betMillimes,
      gameType: 'blackjack',
      summary: `Mise Blackjack (${(betMillimes / 1000).toFixed(3)} TND)`,
      meta: { betMillimes },
      updateStats: { wageredDelta: betMillimes },
    });

    const deck = createShuffledDeck(6);
    const playerHand = [deck.shift()!, deck.shift()!];
    const croupierHand = [deck.shift()!, deck.shift()!];

    const pStat = calculateBlackjackTotal(playerHand);
    const cStat = calculateBlackjackTotal(croupierHand);

    broadcastToAdmins('tx:created', { tx: betRes.tx });
    broadcastToAdmins('user:updated', { user: betRes.user });

    if (pStat.isBlackjack || cStat.isBlackjack) {
      let payoutMillimes = 0;
      let outcome: 'blackjack' | 'push' | 'lose' = 'lose';
      let winningItem = 'Croupier Blackjack Naturel';

      if (pStat.isBlackjack && !cStat.isBlackjack) {
        outcome = 'blackjack';
        payoutMillimes = Math.round(betMillimes * 2.5);
        winningItem = 'Blackjack Naturel (3:2)';
      } else if (pStat.isBlackjack && cStat.isBlackjack) {
        outcome = 'push';
        payoutMillimes = betMillimes;
        winningItem = 'Égalité Double Blackjack';
      }

      const proof = createProvablyFairProof('blackjack', { playerHand, croupierHand, payoutMillimes });
      const settled = settleGameResult({
        userId: req.auth!.uid,
        gameType: 'blackjack',
        betMillimes,
        payoutMillimes,
        winningItem,
        proofHash: proof.proofSignature,
        details: { playerHand, croupierHand, playerTotal: pStat.total, croupierTotal: cStat.total, outcome },
      });

      res.json({
        status: 'settled',
        outcome,
        playerHand,
        croupierHand,
        playerTotal: pStat.total,
        croupierTotal: cStat.total,
        payoutMillimes,
        winningItem,
        proofHash: proof.proofSignature,
        user: settled.user,
      });
      return;
    }

    const roundId = `BJK-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const state: BlackjackSessionState = { deck, playerHand, croupierHand, betMillimes };
    saveActiveGameState(roundId, req.auth!.uid, 'blackjack', state);

    res.json({
      status: 'playing',
      roundId,
      playerHand,
      croupierVisible: [croupierHand[0]],
      playerTotal: pStat.total,
      betMillimes,
      user: betRes.user,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
      res.status(400).json({ error: 'Solde insuffisant. Demandez un dépôt à l’administrateur.' });
      return;
    }
    res.status(500).json({ error: 'Erreur lors de la distribution Blackjack.' });
  }
});

app.post('/api/games/blackjack/action', requireAuth, (req: AuthenticatedRequest, res) => {
  const { roundId, action } = req.body as { roundId?: unknown; action?: unknown };
  if (typeof roundId !== 'string' || (action !== 'hit' && action !== 'stand' && action !== 'double')) {
    res.status(400).json({ error: 'Action Blackjack invalide.' });
    return;
  }

  const state = loadActiveGameState<BlackjackSessionState>(roundId, req.auth!.uid);
  if (!state) {
    res.status(404).json({ error: 'Main de Blackjack introuvable ou terminée.' });
    return;
  }

  if (action === 'double') {
    if (state.playerHand.length !== 2) {
      res.status(400).json({ error: 'Doubler est uniquement possible avec 2 cartes.' });
      return;
    }
    try {
      const extra = appendTransactionAtomic({
        userId: req.auth!.uid,
        type: 'game_bet',
        amountMillimes: state.betMillimes,
        gameType: 'blackjack',
        summary: `Double Down Blackjack (${(state.betMillimes / 1000).toFixed(3)} TND)`,
        meta: { roundId, extraBet: state.betMillimes },
        updateStats: { wageredDelta: state.betMillimes },
      });
      state.betMillimes *= 2;
      broadcastToAdmins('tx:created', { tx: extra.tx });
    } catch (err) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
        res.status(400).json({ error: 'Solde insuffisant pour doubler.' });
        return;
      }
      res.status(500).json({ error: 'Erreur lors du Double Down.' });
      return;
    }
  }

  if (action === 'hit' || action === 'double') {
    state.playerHand.push(state.deck.shift()!);
  }

  const pStat = calculateBlackjackTotal(state.playerHand);

  if (pStat.total > 21) {
    deleteActiveGameState(roundId);
    const proof = createProvablyFairProof('blackjack', {
      playerHand: state.playerHand,
      croupierHand: state.croupierHand,
      outcome: 'bust',
    });
    const settled = settleGameResult({
      userId: req.auth!.uid,
      gameType: 'blackjack',
      betMillimes: state.betMillimes,
      payoutMillimes: 0,
      winningItem: `Dépassement (${pStat.total})`,
      proofHash: proof.proofSignature,
      details: {
        playerHand: state.playerHand,
        croupierHand: state.croupierHand,
        playerTotal: pStat.total,
        croupierTotal: calculateBlackjackTotal(state.croupierHand).total,
        outcome: 'bust',
      },
    });
    res.json({
      status: 'settled',
      outcome: 'lose',
      playerHand: state.playerHand,
      croupierHand: state.croupierHand,
      playerTotal: pStat.total,
      croupierTotal: calculateBlackjackTotal(state.croupierHand).total,
      payoutMillimes: 0,
      winningItem: `Dépassement (${pStat.total})`,
      proofHash: proof.proofSignature,
      user: settled.user,
    });
    return;
  }

  if (action === 'stand' || action === 'double' || pStat.total === 21) {
    while (calculateBlackjackTotal(state.croupierHand).total < 17) {
      state.croupierHand.push(state.deck.shift()!);
    }
    const cStat = calculateBlackjackTotal(state.croupierHand);
    let payoutMillimes = 0;
    let outcome: 'win' | 'push' | 'lose' = 'lose';
    let winningItem = `Croupier ${cStat.total} vs Joueur ${pStat.total}`;

    if (cStat.total > 21 || pStat.total > cStat.total) {
      outcome = 'win';
      payoutMillimes = state.betMillimes * 2;
      winningItem =
        cStat.total > 21
          ? `Croupier Bust (${cStat.total}) — Victoire Joueur ${pStat.total}`
          : `Victoire ${pStat.total} contre ${cStat.total}`;
    } else if (pStat.total === cStat.total) {
      outcome = 'push';
      payoutMillimes = state.betMillimes;
      winningItem = `Égalité ${pStat.total} partout`;
    }

    deleteActiveGameState(roundId);
    const proof = createProvablyFairProof('blackjack', {
      playerHand: state.playerHand,
      croupierHand: state.croupierHand,
      payoutMillimes,
    });
    const settled = settleGameResult({
      userId: req.auth!.uid,
      gameType: 'blackjack',
      betMillimes: state.betMillimes,
      payoutMillimes,
      winningItem,
      proofHash: proof.proofSignature,
      details: {
        playerHand: state.playerHand,
        croupierHand: state.croupierHand,
        playerTotal: pStat.total,
        croupierTotal: cStat.total,
        outcome,
      },
    });

    res.json({
      status: 'settled',
      outcome,
      playerHand: state.playerHand,
      croupierHand: state.croupierHand,
      playerTotal: pStat.total,
      croupierTotal: cStat.total,
      payoutMillimes,
      winningItem,
      proofHash: proof.proofSignature,
      user: settled.user,
    });
    return;
  }

  saveActiveGameState(roundId, req.auth!.uid, 'blackjack', state);
  const currentUser = getUserById(req.auth!.uid)!;
  res.json({
    status: 'playing',
    roundId,
    playerHand: state.playerHand,
    croupierVisible: [state.croupierHand[0]],
    playerTotal: pStat.total,
    betMillimes: state.betMillimes,
    user: currentUser,
  });
});

// ---------------- GAME 3: ROULETTE EUROPÉENNE ----------------

app.post('/api/games/roulette/spin', requireAuth, (req: AuthenticatedRequest, res) => {
  const { bets } = req.body as { bets?: unknown };
  if (!Array.isArray(bets) || bets.length === 0 || bets.length > 40) {
    res.status(400).json({ error: 'Placez au moins un jeton sur la table de roulette.' });
    return;
  }

  const validTypes = new Set([
    'straight',
    'red',
    'black',
    'even',
    'odd',
    'low',
    'high',
    'dozen1',
    'dozen2',
    'dozen3',
    'col1',
    'col2',
    'col3',
  ]);

  const parsedBets: RouletteBetInput[] = [];
  let totalBetMillimes = 0;

  for (const b of bets) {
    if (!b || typeof b !== 'object') {
      res.status(400).json({ error: 'Format de mise invalide.' });
      return;
    }
    const candidate = b as { type?: unknown; number?: unknown; amountMillimes?: unknown };
    if (typeof candidate.type !== 'string' || !validTypes.has(candidate.type)) {
      res.status(400).json({ error: 'Type de pari roulette invalide.' });
      return;
    }
    if (
      typeof candidate.amountMillimes !== 'number' ||
      !Number.isInteger(candidate.amountMillimes) ||
      candidate.amountMillimes < 100 ||
      candidate.amountMillimes > 500000
    ) {
      res.status(400).json({ error: 'Montant de jeton invalide (min 100 millimes).' });
      return;
    }
    if (candidate.type === 'straight') {
      if (typeof candidate.number !== 'number' || !Number.isInteger(candidate.number) || candidate.number < 0 || candidate.number > 36) {
        res.status(400).json({ error: 'Numéro plein invalide (0 à 36).' });
        return;
      }
    }
    totalBetMillimes += candidate.amountMillimes;
    parsedBets.push({
      type: candidate.type as RouletteBetInput['type'],
      number: typeof candidate.number === 'number' ? candidate.number : undefined,
      amountMillimes: candidate.amountMillimes,
    });
  }

  try {
    const betRes = appendTransactionAtomic({
      userId: req.auth!.uid,
      type: 'game_bet',
      amountMillimes: totalBetMillimes,
      gameType: 'roulette',
      summary: `Mise Roulette Européenne (${parsedBets.length} position${parsedBets.length > 1 ? 's' : ''})`,
      meta: { bets: parsedBets, totalBetMillimes },
      updateStats: { wageredDelta: totalBetMillimes },
    });

    broadcastToAdmins('tx:created', { tx: betRes.tx });

    const spin = spinRouletteServer(parsedBets);
    const colorFr = spin.color === 'green' ? 'Vert' : spin.color === 'red' ? 'Rouge' : 'Noir';
    const winningItem =
      spin.winningLabels.length > 0
        ? `N° ${spin.winningNumber} ${colorFr} · ${spin.winningLabels.slice(0, 2).join(', ')}`
        : `N° ${spin.winningNumber} ${colorFr} (Sans gain)`;

    const settled = settleGameResult({
      userId: req.auth!.uid,
      gameType: 'roulette',
      betMillimes: totalBetMillimes,
      payoutMillimes: spin.totalPayoutMillimes,
      winningItem,
      proofHash: spin.proofHash,
      details: {
        winningNumber: spin.winningNumber,
        color: spin.color,
        bets: parsedBets,
        winningLabels: spin.winningLabels,
      },
    });

    res.json({
      winningNumber: spin.winningNumber,
      color: spin.color,
      totalBetMillimes,
      payoutMillimes: spin.totalPayoutMillimes,
      winningLabels: spin.winningLabels,
      winningItem,
      proofHash: spin.proofHash,
      user: settled.user,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
      res.status(400).json({ error: 'Solde insuffisant. Demandez un dépôt à l’administrateur.' });
      return;
    }
    res.status(500).json({ error: 'Erreur lors du tirage de la roulette.' });
  }
});

// ---------------- GAME 4: MACHINES À SOUS ----------------

app.post('/api/games/slots/spin', requireAuth, (req: AuthenticatedRequest, res) => {
  const { betMillimes } = req.body as { betMillimes?: unknown };
  if (typeof betMillimes !== 'number' || !Number.isInteger(betMillimes) || betMillimes < 200 || betMillimes > 200000) {
    res.status(400).json({ error: 'Mise invalide (200 à 200 000 millimes).' });
    return;
  }

  try {
    const betRes = appendTransactionAtomic({
      userId: req.auth!.uid,
      type: 'game_bet',
      amountMillimes: betMillimes,
      gameType: 'slots',
      summary: `Spin Impérial 777 (${(betMillimes / 1000).toFixed(3)} TND)`,
      meta: { betMillimes },
      updateStats: { wageredDelta: betMillimes },
    });

    broadcastToAdmins('tx:created', { tx: betRes.tx });

    const spin = spinSlotsServer(betMillimes);
    const settled = settleGameResult({
      userId: req.auth!.uid,
      gameType: 'slots',
      betMillimes,
      payoutMillimes: spin.totalPayoutMillimes,
      winningItem: spin.winningItem,
      proofHash: spin.proofHash,
      details: {
        grid: spin.grid,
        winningLines: spin.winningLines,
        scatterCount: spin.scatterCount,
        scatterBonusMillimes: spin.scatterBonusMillimes,
      },
    });

    res.json({
      grid: spin.grid,
      winningLines: spin.winningLines,
      scatterCount: spin.scatterCount,
      scatterBonusMillimes: spin.scatterBonusMillimes,
      payoutMillimes: spin.totalPayoutMillimes,
      winningItem: spin.winningItem,
      proofHash: spin.proofHash,
      user: settled.user,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
      res.status(400).json({ error: 'Solde insuffisant. Demandez un dépôt à l’administrateur.' });
      return;
    }
    res.status(500).json({ error: 'Erreur lors de la rotation des rouleaux.' });
  }
});

// ---------------- ADMIN ROUTES ----------------

app.get('/api/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  const users = listAllUsers();
  const transactions = listTransactions(undefined, 250);
  const gameRounds = listGameRounds(undefined, 250);
  const integrity = verifyLedgerIntegrity();

  const gameStatsMap: Record<
    string,
    { gameType: string; rounds: number; wins: number; totalBetMillimes: number; totalPayoutMillimes: number }
  > = {
    poker: { gameType: 'poker', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
    blackjack: { gameType: 'blackjack', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
    roulette: { gameType: 'roulette', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
    slots: { gameType: 'slots', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
  };

  for (const rnd of gameRounds) {
    const bucket = gameStatsMap[rnd.gameType];
    if (bucket) {
      bucket.rounds += 1;
      if (rnd.isWin) bucket.wins += 1;
      bucket.totalBetMillimes += rnd.betMillimes;
      bucket.totalPayoutMillimes += rnd.payoutMillimes;
    }
  }

  res.json({
    users,
    transactions,
    gameRounds,
    onlineUserIds: getOnlineUserIds(),
    integrity,
    analytics: Object.values(gameStatsMap),
  });
});

app.post('/api/admin/deposit', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const { targetUserId, amountDinars, mode, note } = req.body as {
    targetUserId?: unknown;
    amountDinars?: unknown;
    mode?: unknown;
    note?: unknown;
  };

  if (typeof targetUserId !== 'number' || !Number.isInteger(targetUserId)) {
    res.status(400).json({ error: 'Utilisateur cible invalide.' });
    return;
  }
  if (typeof amountDinars !== 'number' || !Number.isFinite(amountDinars) || amountDinars <= 0 || amountDinars > 1000000) {
    res.status(400).json({ error: 'Montant en Dinars invalide (entre 0.001 et 1 000 000 TND).' });
    return;
  }

  const txMode: 'admin_deposit' | 'admin_debit' = mode === 'debit' ? 'admin_debit' : 'admin_deposit';
  const amountMillimes = Math.round(amountDinars * 1000);
  if (amountMillimes <= 0) {
    res.status(400).json({ error: 'Le montant doit être au moins 1 millime.' });
    return;
  }

  const cleanNote = typeof note === 'string' && note.trim().length > 0 ? note.trim().slice(0, 140) : 'Crédit Administrateur';

  try {
    const result = appendTransactionAtomic({
      userId: targetUserId,
      type: txMode,
      amountMillimes,
      gameType: null,
      summary:
        txMode === 'admin_deposit'
          ? `Dépôt Admin +${(amountMillimes / 1000).toFixed(3)} TND — ${cleanNote}`
          : `Retrait Admin -${(amountMillimes / 1000).toFixed(3)} TND — ${cleanNote}`,
      meta: {
        adminId: req.auth!.uid,
        adminEmail: req.auth!.email,
        amountDinars,
        amountMillimes,
        note: cleanNote,
      },
      updateStats: txMode === 'admin_deposit' ? { depositedDelta: amountMillimes } : undefined,
    });

    sendToUser(targetUserId, 'balance:updated', { user: result.user });
    broadcastToAdmins('tx:created', { tx: result.tx });
    broadcastToAdmins('user:updated', { user: result.user });

    res.json({ user: result.user, tx: result.tx });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_FUNDS') {
      res.status(400).json({ error: 'Le solde de l’utilisateur est insuffisant pour ce débit.' });
      return;
    }
    if (err instanceof Error && err.message === 'USER_NOT_FOUND') {
      res.status(404).json({ error: 'Compte utilisateur introuvable.' });
      return;
    }
    res.status(500).json({ error: 'Erreur lors de la mise à jour du solde.' });
  }
});

app.get('/api/admin/audit-verify', requireAuth, requireAdmin, (_req, res) => {
  res.json(verifyLedgerIntegrity());
});

app.get('/api/admin/export', requireAuth, requireAdmin, (req, res) => {
  const format = req.query.format === 'json' ? 'json' : 'csv';
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';

  const users = listAllUsers();
  const transactions = listTransactions(undefined, 1000);
  const gameRounds = listGameRounds(undefined, 1000);
  const integrity = verifyLedgerIntegrity();

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      integrity,
      users: scope === 'all' || scope === 'users' ? users : undefined,
      transactions: scope === 'all' || scope === 'transactions' ? transactions : undefined,
      gameRounds: scope === 'all' || scope === 'wins' ? gameRounds : undefined,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="salon-imperial-audit-${scope}.json"`);
    res.send(JSON.stringify(payload, null, 2));
    return;
  }

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    if (/[",\n;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  let lines: string[] = [];
  if (scope === 'users') {
    lines.push('ID,Email,Pseudo,Role,Solde_Millimes,Solde_TND,Depose_Millimes,Mise_Millimes,Gagne_Millimes,Inscription,Derniere_Activite');
    for (const u of users) {
      lines.push(
        [
          u.id,
          u.email,
          u.username,
          u.role,
          u.balanceMillimes,
          (u.balanceMillimes / 1000).toFixed(3),
          u.totalDepositedMillimes,
          u.totalWageredMillimes,
          u.totalWonMillimes,
          u.createdAt,
          u.lastActiveAt,
        ]
          .map(escapeCsv)
          .join(',')
      );
    }
  } else if (scope === 'wins') {
    lines.push('ID_Partie,Date,Email_Joueur,Pseudo,Jeu,Mise_Millimes,Gain_Millimes,Net_Millimes,Resultat_Gagnant,Preuve_Crypto');
    for (const r of gameRounds) {
      lines.push(
        [
          r.id,
          r.createdAt,
          r.userEmail,
          r.username,
          r.gameType,
          r.betMillimes,
          r.payoutMillimes,
          r.netMillimes,
          r.winningItem,
          r.proofHash,
        ]
          .map(escapeCsv)
          .join(',')
      );
    }
  } else {
    lines.push('ID_Tx,Date,Email_Joueur,Type,Jeu,Montant_Millimes,Solde_Apres_Millimes,Resume,Hash_Chaine');
    for (const t of transactions) {
      lines.push(
        [
          t.id,
          t.createdAt,
          t.userEmail,
          t.type,
          t.gameType ?? '-',
          t.amountMillimes,
          t.balanceAfterMillimes,
          t.summary,
          t.recordHash,
        ]
          .map(escapeCsv)
          .join(',')
      );
    }
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="salon-imperial-${scope}.csv"`);
  res.send('\uFEFF' + lines.join('\n'));
});

// ---------------- VITE / STATIC SERVING ----------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Salon Impérial Casino server running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export { app };
export default app;

