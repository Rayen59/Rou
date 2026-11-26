import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Coins,
  Download,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import {
  formatDateFr,
  formatMillimes,
  formatTND,
  type GameAnalyticBucket,
  type GameRoundRecord,
  type IntegrityCheck,
  type TransactionRecord,
  type User,
} from '../types/casino';

interface AdminDashboardProps {
  token: string;
  currentAdmin: User;
  onAdminBalanceSync?: (user: User) => void;
}

type AdminTab = 'overview' | 'users' | 'wins' | 'transactions' | 'analytics';

export function AdminDashboard({ token, currentAdmin, onAdminBalanceSync }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<User[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [gameRounds, setGameRounds] = useState<GameRoundRecord[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<number[]>([]);
  const [integrity, setIntegrity] = useState<IntegrityCheck | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  // Deposit Form State
  const [selectedUserId, setSelectedUserId] = useState<number | ''>('');
  const [amountDinars, setAmountDinars] = useState('50');
  const [txMode, setTxMode] = useState<'deposit' | 'debit'>('deposit');
  const [note, setNote] = useState('Dépôt caisse Salon Impérial');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [gameFilter, setGameFilter] = useState<string>('all');
  const [onlyWins, setOnlyWins] = useState(false);

  async function fetchOverview(silent = false) {
    if (!silent) setLoading(true);
    try {
      const data = await apiFetch<{
        users: User[];
        transactions: TransactionRecord[];
        gameRounds: GameRoundRecord[];
        onlineUserIds: number[];
        integrity: IntegrityCheck;
      }>('/api/admin/overview', { token });

      setUsers(data.users);
      setTransactions(data.transactions);
      setGameRounds(data.gameRounds);
      setOnlineUserIds(data.onlineUserIds);
      setIntegrity(data.integrity);
      if (selectedUserId === '' && data.users.length > 0) {
        const firstPlayer = data.users.find((u) => u.role === 'user') ?? data.users[0];
        setSelectedUserId(firstPlayer.id);
      }
    } catch (err) {
      if (!silent) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Erreur chargement console admin.',
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    fetchOverview(false);
  }, [token]);

  // Hybrid Real-Time Engine: WebSocket primary + SSE fallback + Automatic Reconciliation
  useEffect(() => {
    let socket: WebSocket | null = null;
    let sse: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;
    let wsFailedCount = 0;

    function handleIncomingEvent(eventName: string, data: Record<string, unknown>) {
      if (eventName === 'presence:update' && Array.isArray(data.onlineUserIds)) {
        setOnlineUserIds(data.onlineUserIds as number[]);
      } else if (eventName === 'user:registered' && data.user) {
        const newUser = data.user as User;
        setUsers((prev) => (prev.some((u) => u.id === newUser.id) ? prev : [newUser, ...prev]));
      } else if (eventName === 'user:updated' && data.user) {
        const updated = data.user as User;
        setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
        if (updated.id === currentAdmin.id && onAdminBalanceSync) {
          onAdminBalanceSync(updated);
        }
      } else if (eventName === 'tx:created' && data.tx) {
        const tx = data.tx as TransactionRecord;
        setTransactions((prev) => (prev.some((t) => t.id === tx.id) ? prev : [tx, ...prev].slice(0, 300)));
      } else if (eventName === 'game:settled' && data.round) {
        const round = data.round as GameRoundRecord;
        setGameRounds((prev) => (prev.some((r) => r.id === round.id) ? prev : [round, ...prev].slice(0, 300)));
      }
    }

    function connectSseFallback() {
      if (unmounted || sse) return;
      const streamUrl = `/api/stream?token=${encodeURIComponent(token)}`;
      sse = new EventSource(streamUrl);
      sse.onopen = () => {
        if (!unmounted) setWsConnected(true);
      };
      for (const evt of ['presence:update', 'user:registered', 'user:updated', 'tx:created', 'game:settled']) {
        sse.addEventListener(evt, (e) => {
          try {
            const parsed = JSON.parse((e as MessageEvent).data) as { event: string; data: Record<string, unknown> };
            handleIncomingEvent(parsed.event || evt, parsed.data || {});
          } catch {
            // ignore malformed SSE frame
          }
        });
      }
      sse.onerror = () => {
        if (!unmounted) setWsConnected(false);
      };
    }

    function connectWs() {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        if (!unmounted) {
          wsFailedCount = 0;
          setWsConnected(true);
        }
      };

      socket.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        wsFailedCount += 1;
        if (wsFailedCount >= 2) {
          connectSseFallback();
        } else {
          reconnectTimer = window.setTimeout(connectWs, 2000);
        }
      };

      socket.onerror = () => {
        socket?.close();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { event: string; data: Record<string, unknown> };
          handleIncomingEvent(msg.event, msg.data);
        } catch {
          // ignore malformed messages
        }
      };
    }

    connectWs();

    // Automatic background sync (essential on serverless/Vercel & guarantees 100% live accuracy)
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchOverview(true);
      }
    }, 5000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchOverview(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      unmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      socket?.close();
      sse?.close();
    };
  }, [token]);

  async function handleDepositSubmit(e: FormEvent) {
    e.preventDefault();
    if (selectedUserId === '') return;
    const parsedDinars = Number(amountDinars.replace(',', '.'));
    if (!Number.isFinite(parsedDinars) || parsedDinars <= 0) {
      setFeedback({ type: 'err', text: 'Veuillez saisir un montant valide en Dinars (ex: 50).' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: User; tx: TransactionRecord }>('/api/admin/deposit', {
        method: 'POST',
        token,
        body: {
          targetUserId: Number(selectedUserId),
          amountDinars: parsedDinars,
          mode: txMode,
          note,
        },
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setTransactions((prev) => (prev.some((t) => t.id === res.tx.id) ? prev : [res.tx, ...prev]));
      if (res.user.id === currentAdmin.id && onAdminBalanceSync) {
        onAdminBalanceSync(res.user);
      }
      setFeedback({
        type: 'ok',
        text: `${txMode === 'deposit' ? 'Crédit' : 'Débit'} appliqué à ${res.user.username} (${res.user.email}) — Nouveau solde : ${formatTND(res.user.balanceMillimes)} (${formatMillimes(res.user.balanceMillimes)})`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur opération.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyIntegrity() {
    const res = await apiFetch<IntegrityCheck>('/api/admin/audit-verify', { token });
    setIntegrity(res);
    setFeedback({
      type: res.valid ? 'ok' : 'err',
      text: res.valid
        ? `Audit cryptographique validé : ${res.totalChecked} transactions vérifiées (AES-256-GCM + SHA-256).`
        : `Anomalie détectée à la transaction ${res.brokenAtId}.`,
    });
  }

  async function handleExport(format: 'csv' | 'json', scope: 'all' | 'users' | 'transactions' | 'wins') {
    const res = await fetch(`/api/admin/export?format=${format}&scope=${scope}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `salon-imperial-${scope}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const metrics = useMemo(() => {
    const totalLiquidity = users.reduce((s, u) => s + u.balanceMillimes, 0);
    const totalDeposited = users.reduce((s, u) => s + u.totalDepositedMillimes, 0);
    const totalWagered = users.reduce((s, u) => s + u.totalWageredMillimes, 0);
    const totalWon = users.reduce((s, u) => s + u.totalWonMillimes, 0);
    const ggr = totalWagered - totalWon;
    return { totalLiquidity, totalDeposited, totalWagered, totalWon, ggr };
  }, [users]);

  const analyticsByGame = useMemo<GameAnalyticBucket[]>(() => {
    const map: Record<GameAnalyticBucket['gameType'], GameAnalyticBucket> = {
      poker: { gameType: 'poker', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
      blackjack: { gameType: 'blackjack', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
      roulette: { gameType: 'roulette', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
      slots: { gameType: 'slots', rounds: 0, wins: 0, totalBetMillimes: 0, totalPayoutMillimes: 0 },
    };
    for (const r of gameRounds) {
      const b = map[r.gameType];
      if (b) {
        b.rounds += 1;
        if (r.isWin) b.wins += 1;
        b.totalBetMillimes += r.betMillimes;
        b.totalPayoutMillimes += r.payoutMillimes;
      }
    }
    return Object.values(map);
  }, [gameRounds]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)
    );
  }, [users, searchTerm]);

  const filteredRounds = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return gameRounds.filter((r) => {
      if (gameFilter !== 'all' && r.gameType !== gameFilter) return false;
      if (onlyWins && !r.isWin) return false;
      if (
        q &&
        !r.userEmail.toLowerCase().includes(q) &&
        !r.username.toLowerCase().includes(q) &&
        !r.winningItem.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [gameRounds, gameFilter, onlyWins, searchTerm]);

  const filteredTransactions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (t) =>
        t.userEmail.toLowerCase().includes(q) ||
        t.username.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q)
    );
  }, [transactions, searchTerm]);

  const previewMillimes = Math.max(0, Math.round((Number(amountDinars.replace(',', '.')) || 0) * 1000));

  return (
    <div className="space-y-6">
      {/* Top Admin Header */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3 text-xs font-extrabold">
            <span className="text-[#0F5132] uppercase tracking-wider">Console Administrateur Bancaire</span>
            <span aria-hidden="true">·</span>
            <span className={wsConnected ? 'text-[#0F5132]' : 'text-[#B45309]'}>
              {wsConnected ? 'Temps réel actif (WebSocket / SSE)' : 'Synchronisation auto active'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#0B0F19]">{onlineUserIds.length} connecté(s)</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19]">
            Gestion Financière, Utilisateurs &amp; Audit
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fetchOverview(false)}
            className="px-4 py-2.5 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-[#0B0F19] font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            type="button"
            onClick={handleVerifyIntegrity}
            className="px-4 py-2.5 rounded-xl border border-[#0F5132] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#064E3B] font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Vérifier SHA-256</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('csv', 'wins')}
            className="px-4 py-2.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Exporter Gains CSV</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('json', 'all')}
            className="px-4 py-2.5 rounded-xl border border-[#0B0F19] bg-white hover:bg-[#FAF8F4] text-[#0B0F19] font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Audit JSON</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Comptes Inscrits</div>
          <div className="text-2xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {users.length}
          </div>
          <div className="text-xs font-bold text-[#0F5132] mt-1">{onlineUserIds.length} actif(s) en direct</div>
        </div>

        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Soldes Joueurs Totaux</div>
          <div className="text-xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {formatTND(metrics.totalLiquidity)}
          </div>
          <div className="text-xs font-mono font-bold text-[#334155] tabular-nums mt-1">
            {formatMillimes(metrics.totalLiquidity)}
          </div>
        </div>

        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Total Injecté (Dinars)</div>
          <div className="text-xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {formatTND(metrics.totalDeposited)}
          </div>
          <div className="text-xs font-bold text-[#334155] mt-1">Dépôts administrateur</div>
        </div>

        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Volume Misé / Gains</div>
          <div className="text-xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {formatTND(metrics.totalWagered)}
          </div>
          <div className="text-xs font-mono font-bold text-[#0F5132] tabular-nums mt-1">
            Reversé: {formatTND(metrics.totalWon)}
          </div>
        </div>

        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Produit Brut (GGR) &amp; Chaîne</div>
          <div className="text-xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {formatTND(metrics.ggr)}
          </div>
          <div className="text-xs font-extrabold text-[#0F5132] mt-1 flex items-center gap-1">
            {integrity?.valid !== false ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Intégrité SHA-256 OK</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-3.5 h-3.5 text-red-700" />
                <span className="text-red-700">Alerte Chaîne</span>
              </>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm font-extrabold ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#064E3B]'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Navigation Tabs + Global Search */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F1EEE7] rounded-xl">
          {(
            [
              { id: 'overview', label: 'Caisse & Temps Réel', icon: Coins },
              { id: 'users', label: `Utilisateurs (${users.length})`, icon: Users },
              { id: 'wins', label: `Gains & Parties (${gameRounds.length})`, icon: Activity },
              { id: 'transactions', label: `Transactions (${transactions.length})`, icon: TrendingUp },
              { id: 'analytics', label: 'Rapports & Exports', icon: BarChart3 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id ? 'bg-white text-[#0B0F19] shadow-sm' : 'text-[#475569] hover:text-[#0B0F19]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filtrer email, pseudo, gain..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] text-xs font-bold text-[#0B0F19] focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
          />
        </div>
      </div>

      {/* TAB 1: CAISSE & REAL-TIME DEPOSIT + LIVE STREAM */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Deposit Money in Dinars Form */}
          <div className="xl:col-span-5 bg-white border border-[#DED9CE] rounded-2xl p-6 space-y-5">
            <div>
              <h3 className="text-lg font-extrabold text-[#0B0F19]">
                Installer des Dinars (TND) dans un Compte
              </h3>
              <p className="text-xs font-bold text-[#334155] mt-1">
                Crédit instantané converti en millimes (1 TND = 1 000 millimes) et journalisé dans le grand livre crypté.
              </p>
            </div>

            <form onSubmit={handleDepositSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wide text-[#0B0F19] mb-1.5">
                  Compte Utilisateur Cible
                </label>
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(Number(e.target.value))}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CFCAC0] bg-white text-sm font-extrabold text-[#0B0F19] focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.username} ({u.email}) — Solde: {formatTND(u.balanceMillimes)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-[#F1EEE7] rounded-xl">
                <button
                  type="button"
                  onClick={() => setTxMode('deposit')}
                  className={`py-2 rounded-lg text-xs font-extrabold ${
                    txMode === 'deposit' ? 'bg-[#0F5132] text-white' : 'text-[#0B0F19]'
                  }`}
                >
                  Créditer (+ Dinars)
                </button>
                <button
                  type="button"
                  onClick={() => setTxMode('debit')}
                  className={`py-2 rounded-lg text-xs font-extrabold ${
                    txMode === 'debit' ? 'bg-[#991B1B] text-white' : 'text-[#0B0F19]'
                  }`}
                >
                  Débiter (- Dinars)
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-extrabold uppercase tracking-wide text-[#0B0F19]">
                    Montant en Dinars (TND)
                  </label>
                  <span className="text-xs font-mono font-extrabold text-[#0F5132] tabular-nums">
                    = {formatMillimes(previewMillimes)}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amountDinars}
                  onChange={(e) => setAmountDinars(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CFCAC0] bg-white text-base font-mono font-extrabold text-[#0B0F19] focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['10', '25', '50', '100', '250', '500'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmountDinars(preset)}
                      className="px-2.5 py-1 rounded-lg bg-[#FAF8F4] hover:bg-[#EFECE4] border border-[#D5CFC2] text-xs font-mono font-extrabold text-[#0B0F19]"
                    >
                      {preset} TND
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wide text-[#0B0F19] mb-1.5">
                  Référence / Note d’opération
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CFCAC0] bg-white text-sm font-bold text-[#0B0F19] focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || selectedUserId === ''}
                className="w-full py-3.5 px-4 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-sm transition-colors disabled:opacity-50"
              >
                {submitting
                  ? 'Chiffrement & Exécution...'
                  : txMode === 'deposit'
                    ? `Installer ${amountDinars || 0} TND (${formatMillimes(previewMillimes)})`
                    : `Retirer ${amountDinars || 0} TND (${formatMillimes(previewMillimes)})`}
              </button>
            </form>
          </div>

          {/* Real-Time Winning Outcomes & Live Ledger */}
          <div className="xl:col-span-7 bg-white border border-[#DED9CE] rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5E0D5] flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#0B0F19]">
                  Flux en Temps Réel — Gains &amp; Résultats Joueurs
                </h3>
                <p className="text-xs font-bold text-[#334155]">
                  Mise à jour instantanée des combinaisons gagnantes sur tous les comptes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('wins')}
                className="text-xs font-extrabold text-[#0F5132] hover:underline whitespace-nowrap"
              >
                Tout voir →
              </button>
            </div>

            {gameRounds.length === 0 ? (
              <div className="p-10 text-center text-sm font-bold text-[#334155]">
                En attente de parties en direct. Dès qu’un joueur lance un jeu, le résultat et les gains apparaîtront ici en temps réel.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5] text-xs font-extrabold text-[#0B0F19]">
                      <th className="py-3 px-4">Joueur</th>
                      <th className="py-3 px-4">Jeu</th>
                      <th className="py-3 px-4">Chose Gagnante / Issue</th>
                      <th className="py-3 px-4 text-right">Gain</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEEAE0] text-xs font-bold text-[#0B0F19]">
                    {gameRounds.slice(0, 12).map((r) => (
                      <tr key={r.id} className="hover:bg-[#FAF8F4]">
                        <td className="py-3 px-4">
                          <div className="font-extrabold text-[#0B0F19]">{r.username}</div>
                          <div className="text-[11px] text-[#334155]">{r.userEmail}</div>
                        </td>
                        <td className="py-3 px-4 uppercase font-extrabold">{r.gameType}</td>
                        <td className="py-3 px-4">{r.winningItem}</td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                            r.payoutMillimes > 0 ? 'text-[#0F5132]' : 'text-[#475569]'
                          }`}
                        >
                          {r.payoutMillimes > 0 ? `+${formatTND(r.payoutMillimes)}` : `-${formatTND(r.betMillimes)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ALL REGISTERED USERS IN REAL TIME */}
      {tab === 'users' && (
        <div className="bg-white border border-[#DED9CE] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-[#0B0F19]">
              Comptes Inscrits en Temps Réel ({filteredUsers.length})
            </h3>
            <button
              type="button"
              onClick={() => handleExport('csv', 'users')}
              className="px-3.5 py-2 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-xs font-extrabold text-[#0B0F19] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exporter Utilisateurs CSV</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5] text-xs font-extrabold text-[#0B0F19]">
                  <th className="py-3 px-4">Utilisateur</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Solde (TND / Millimes)</th>
                  <th className="py-3 px-4 text-right">Déposé</th>
                  <th className="py-3 px-4 text-right">Misé</th>
                  <th className="py-3 px-4 text-right">Gagné</th>
                  <th className="py-3 px-4">Inscription</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEAE0] text-xs font-bold text-[#0B0F19]">
                {filteredUsers.map((u) => {
                  const isOnline = onlineUserIds.includes(u.id);
                  return (
                    <tr key={u.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-4">
                        <div className="font-extrabold text-[#0B0F19]">
                          {u.username} {u.role === 'admin' ? '· ADMIN' : ''}
                        </div>
                        <div className="text-[11px] text-[#334155]">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={isOnline ? 'text-[#0F5132] font-extrabold' : 'text-[#475569]'}>
                          {isOnline ? 'En ligne' : 'Hors ligne'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-extrabold text-[#0B0F19]">{formatTND(u.balanceMillimes)}</div>
                        <div className="text-[11px] text-[#0F5132]">{formatMillimes(u.balanceMillimes)}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatTND(u.totalDepositedMillimes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatTND(u.totalWageredMillimes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-[#0F5132] tabular-nums whitespace-nowrap">
                        {formatTND(u.totalWonMillimes)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                        {formatDateFr(u.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUserId(u.id);
                            setTab('overview');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-[#1E293B] text-white text-xs font-extrabold"
                        >
                          Créditer TND
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WINNING ITEMS & GAME ROUNDS */}
      {tab === 'wins' && (
        <div className="bg-white border border-[#DED9CE] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-base font-extrabold text-[#0B0F19]">
                Historique des Parties &amp; Gains ({filteredRounds.length})
              </h3>
              <select
                value={gameFilter}
                onChange={(e) => setGameFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[#CFCAC0] bg-[#FAF8F4] text-xs font-extrabold text-[#0B0F19]"
              >
                <option value="all">Tous les jeux</option>
                <option value="poker">Poker</option>
                <option value="blackjack">Blackjack</option>
                <option value="roulette">Roulette</option>
                <option value="slots">Machines à Sous</option>
              </select>
              <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B0F19] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWins}
                  onChange={(e) => setOnlyWins(e.target.checked)}
                  className="rounded"
                />
                <span>Gains uniquement</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => handleExport('csv', 'wins')}
              className="px-3.5 py-2 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-xs font-extrabold text-[#0B0F19] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exporter CSV</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5] text-xs font-extrabold text-[#0B0F19]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Joueur</th>
                  <th className="py-3 px-4">Jeu</th>
                  <th className="py-3 px-4">Choses Gagnantes / Résultat</th>
                  <th className="py-3 px-4 text-right">Mise</th>
                  <th className="py-3 px-4 text-right">Gain Reversé</th>
                  <th className="py-3 px-4">Preuve Crypto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEAE0] text-xs font-bold text-[#0B0F19]">
                {filteredRounds.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FAF8F4]">
                    <td className="py-3 px-4 font-mono whitespace-nowrap">{formatDateFr(r.createdAt)}</td>
                    <td className="py-3 px-4">
                      <div className="font-extrabold">{r.username}</div>
                      <div className="text-[11px] text-[#334155]">{r.userEmail}</div>
                    </td>
                    <td className="py-3 px-4 uppercase font-extrabold">{r.gameType}</td>
                    <td className="py-3 px-4 font-extrabold">{r.winningItem}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatTND(r.betMillimes)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                        r.payoutMillimes > 0 ? 'text-[#0F5132]' : 'text-[#475569]'
                      }`}
                    >
                      {r.payoutMillimes > 0 ? `+${formatTND(r.payoutMillimes)}` : '0,000 TND'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#334155]">
                      {r.proofHash.slice(0, 14)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: FULL FINANCIAL TRANSACTIONS */}
      {tab === 'transactions' && (
        <div className="bg-white border border-[#DED9CE] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-[#0B0F19]">
              Grand Livre Financier Chiffré ({filteredTransactions.length})
            </h3>
            <button
              type="button"
              onClick={() => handleExport('csv', 'transactions')}
              className="px-3.5 py-2 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-xs font-extrabold text-[#0B0F19] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exporter Transactions CSV</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5] text-xs font-extrabold text-[#0B0F19]">
                  <th className="py-3 px-4">ID &amp; Date</th>
                  <th className="py-3 px-4">Compte</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Résumé</th>
                  <th className="py-3 px-4 text-right">Montant</th>
                  <th className="py-3 px-4 text-right">Solde Après</th>
                  <th className="py-3 px-4">Hash Chaîne SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEAE0] text-xs font-bold text-[#0B0F19]">
                {filteredTransactions.map((t) => {
                  const isCredit = t.type === 'admin_deposit' || t.type === 'game_win';
                  return (
                    <tr key={t.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <div className="font-extrabold">{t.id}</div>
                        <div className="text-[11px] text-[#334155]">{formatDateFr(t.createdAt)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-extrabold">{t.username}</div>
                        <div className="text-[11px] text-[#334155]">{t.userEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-extrabold">{t.type}</td>
                      <td className="py-3 px-4">{t.summary}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                          isCredit ? 'text-[#0F5132]' : 'text-[#991B1B]'
                        }`}
                      >
                        {isCredit ? '+' : '-'}
                        {formatTND(t.amountMillimes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatTND(t.balanceAfterMillimes)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#334155]">
                        {t.recordHash.slice(0, 14)}…
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: ANALYTICS & EXPORTS */}
      {tab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-[#DED9CE] rounded-2xl p-6 space-y-5">
            <div>
              <h3 className="text-lg font-extrabold text-[#0B0F19]">
                Rapport Analytique par Jeu (Volume, Gains &amp; RTP)
              </h3>
              <p className="text-xs font-bold text-[#334155] mt-1">
                Performance financière consolidée sur les mises en Dinars / Millimes
              </p>
            </div>

            <div className="space-y-4">
              {analyticsByGame.map((bucket) => {
                const maxVol = Math.max(...analyticsByGame.map((b) => b.totalBetMillimes), 1);
                const barWidth = Math.max(4, Math.round((bucket.totalBetMillimes / maxVol) * 100));
                const rtp =
                  bucket.totalBetMillimes > 0
                    ? ((bucket.totalPayoutMillimes / bucket.totalBetMillimes) * 100).toFixed(1)
                    : '0.0';
                const ggr = bucket.totalBetMillimes - bucket.totalPayoutMillimes;

                return (
                  <div key={bucket.gameType} className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-extrabold text-[#0B0F19]">
                      <span className="uppercase">{bucket.gameType}</span>
                      <span className="font-mono tabular-nums text-xs">
                        {bucket.rounds} parties · {bucket.wins} gagnantes · RTP {rtp}%
                      </span>
                    </div>
                    <div className="w-full h-3 rounded-full bg-[#E5E0D5] overflow-hidden">
                      <div className="h-full bg-[#0F5132]" style={{ width: `${barWidth}%` }} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between text-xs font-mono font-bold text-[#334155] tabular-nums">
                      <span>Misé: {formatTND(bucket.totalBetMillimes)}</span>
                      <span>Reversé: {formatTND(bucket.totalPayoutMillimes)}</span>
                      <span className={ggr >= 0 ? 'text-[#0F5132] font-extrabold' : 'text-[#991B1B] font-extrabold'}>
                        GGR: {formatTND(ggr)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-[#DED9CE] rounded-2xl p-6 space-y-5">
            <div>
              <h3 className="text-lg font-extrabold text-[#0B0F19]">
                Exportation des Données &amp; Sécurité
              </h3>
              <p className="text-xs font-bold text-[#334155] mt-1">
                Téléchargez les registres complets compatibles Excel (UTF-8) ou JSON auditable.
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleExport('csv', 'users')}
                className="w-full py-3 px-4 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-left text-xs font-extrabold text-[#0B0F19] flex items-center justify-between"
              >
                <span>Exporter Liste des Utilisateurs &amp; Soldes (CSV)</span>
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleExport('csv', 'transactions')}
                className="w-full py-3 px-4 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-left text-xs font-extrabold text-[#0B0F19] flex items-center justify-between"
              >
                <span>Exporter Grand Livre Transactions (CSV)</span>
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleExport('csv', 'wins')}
                className="w-full py-3 px-4 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-left text-xs font-extrabold text-[#0B0F19] flex items-center justify-between"
              >
                <span>Exporter Historique des Gains &amp; Parties (CSV)</span>
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleExport('json', 'all')}
                className="w-full py-3 px-4 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-left text-xs font-extrabold text-white flex items-center justify-between"
              >
                <span>Télécharger Rapport Audit Complet + Preuves (JSON)</span>
                <Download className="w-4 h-4" />
              </button>
            </div>

            {integrity && (
              <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] space-y-1 text-xs font-bold text-[#064E3B]">
                <div className="font-extrabold">Statut du Coffre-Fort Cryptographique</div>
                <div>Transactions auditées : {integrity.totalChecked}</div>
                <div className="font-mono break-all text-[11px]">
                  Dernier Hash SHA-256 : {integrity.lastHash}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
