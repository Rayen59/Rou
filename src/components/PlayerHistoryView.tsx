import { useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../utils/api';
import {
  formatDateFr,
  formatMillimes,
  formatTND,
  type GameRoundRecord,
  type TransactionRecord,
  type User,
} from '../types/casino';

interface PlayerHistoryViewProps {
  user: User;
  token: string;
}

export function PlayerHistoryView({ user, token }: PlayerHistoryViewProps) {
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [rounds, setRounds] = useState<GameRoundRecord[]>([]);
  const [tab, setTab] = useState<'wins' | 'transactions'>('wins');
  const [loading, setLoading] = useState(true);

  async function loadHistory() {
    setLoading(true);
    try {
      const res = await apiFetch<{ transactions: TransactionRecord[]; gameRounds: GameRoundRecord[] }>(
        '/api/user/history',
        { token }
      );
      setTransactions(res.transactions);
      setRounds(res.gameRounds);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHistory();
  }, [token, user.balanceMillimes]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
            Portefeuille &amp; Historique Chiffré AES-256-GCM
          </p>
          <h2 className="font-display text-2xl font-extrabold text-[#0B0F19] mt-1">
            Compte de {user.username}
          </h2>
          <p className="text-xs font-bold text-[#334155] mt-1">{user.email}</p>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs font-extrabold text-[#334155]">Solde Disponible</div>
            <div className="text-2xl font-mono font-extrabold text-[#0B0F19] tabular-nums">
              {formatTND(user.balanceMillimes)}
            </div>
            <div className="text-xs font-mono font-bold text-[#0F5132] tabular-nums">
              {formatMillimes(user.balanceMillimes)}
            </div>
          </div>

          <button
            type="button"
            onClick={loadHistory}
            className="px-4 py-2.5 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-[#0B0F19] font-extrabold text-xs flex items-center gap-2 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Total Déposé (Admin)</div>
          <div className="text-xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {formatTND(user.totalDepositedMillimes)}
          </div>
        </div>
        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Total Misé</div>
          <div className="text-xl font-mono font-extrabold text-[#0B0F19] tabular-nums mt-1">
            {formatTND(user.totalWageredMillimes)}
          </div>
        </div>
        <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
          <div className="text-xs font-extrabold text-[#334155]">Total Gagné</div>
          <div className="text-xl font-mono font-extrabold text-[#0F5132] tabular-nums mt-1">
            {formatTND(user.totalWonMillimes)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E0D5] flex items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#F1EEE7] rounded-xl">
            <button
              type="button"
              onClick={() => setTab('wins')}
              className={`px-4 py-2 rounded-lg text-xs font-extrabold whitespace-nowrap ${
                tab === 'wins' ? 'bg-white text-[#0B0F19] shadow-sm' : 'text-[#475569]'
              }`}
            >
              Historique des Parties ({rounds.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('transactions')}
              className={`px-4 py-2 rounded-lg text-xs font-extrabold whitespace-nowrap ${
                tab === 'transactions' ? 'bg-white text-[#0B0F19] shadow-sm' : 'text-[#475569]'
              }`}
            >
              Transactions Financières ({transactions.length})
            </button>
          </div>
        </div>

        {tab === 'wins' ? (
          rounds.length === 0 ? (
            <div className="p-10 text-center text-sm font-bold text-[#334155]">
              Aucune partie jouée pour le moment. Lancez un jeu de Poker, Blackjack, Roulette ou Machine à Sous.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5] text-xs font-extrabold text-[#0B0F19]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Jeu</th>
                    <th className="py-3 px-4">Résultat / Combinaison</th>
                    <th className="py-3 px-4 text-right">Mise</th>
                    <th className="py-3 px-4 text-right">Gain</th>
                    <th className="py-3 px-4">Preuve Crypto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEAE0] text-xs font-bold text-[#0B0F19]">
                  {rounds.map((r) => (
                    <tr key={r.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-4 font-mono whitespace-nowrap">{formatDateFr(r.createdAt)}</td>
                      <td className="py-3 px-4 uppercase font-extrabold">{r.gameType}</td>
                      <td className="py-3 px-4">{r.winningItem}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatTND(r.betMillimes)}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums ${
                          r.payoutMillimes > 0 ? 'text-[#0F5132]' : 'text-[#475569]'
                        }`}
                      >
                        {r.payoutMillimes > 0 ? `+${formatTND(r.payoutMillimes)}` : '0,000 TND'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#334155]">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#0F5132]" />
                          {r.proofHash.slice(0, 12)}…
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : transactions.length === 0 ? (
          <div className="p-10 text-center text-sm font-bold text-[#334155]">
            Aucune transaction enregistrée. Solde initial : 0 millime.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5] text-xs font-extrabold text-[#0B0F19]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Détail</th>
                  <th className="py-3 px-4 text-right">Montant</th>
                  <th className="py-3 px-4 text-right">Solde Après</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEAE0] text-xs font-bold text-[#0B0F19]">
                {transactions.map((t) => {
                  const isCredit = t.type === 'admin_deposit' || t.type === 'game_win';
                  return (
                    <tr key={t.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-4 font-mono whitespace-nowrap">{formatDateFr(t.createdAt)}</td>
                      <td className="py-3 px-4 font-extrabold">{t.type}</td>
                      <td className="py-3 px-4">{t.summary}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums ${
                          isCredit ? 'text-[#0F5132]' : 'text-[#991B1B]'
                        }`}
                      >
                        {isCredit ? '+' : '-'}
                        {formatTND(t.amountMillimes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatTND(t.balanceAfterMillimes)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
