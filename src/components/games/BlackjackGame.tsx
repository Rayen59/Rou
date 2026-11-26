import { useState } from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { casinoSound } from '../../utils/sound';
import { formatMillimes, formatTND, type Card, type User } from '../../types/casino';
import { PlayingCard } from '../PlayingCard';

interface BlackjackGameProps {
  user: User | null;
  token: string | null;
  onUserUpdated: (user: User) => void;
  onRequireAuth: () => void;
}

const STAKES = [
  { label: '0,500 TND', value: 500 },
  { label: '1,000 TND', value: 1000 },
  { label: '5,000 TND', value: 5000 },
  { label: '10,000 TND', value: 10000 },
  { label: '50,000 TND', value: 50000 },
];

export function BlackjackGame({ user, token, onUserUpdated, onRequireAuth }: BlackjackGameProps) {
  const [betMillimes, setBetMillimes] = useState(1000);
  const [activeBet, setActiveBet] = useState(1000);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'playing' | 'settled'>('idle');
  const [playerHand, setPlayerHand] = useState<Card[]>([]);
  const [croupierHand, setCroupierHand] = useState<Card[]>([]);
  const [playerTotal, setPlayerTotal] = useState<number>(0);
  const [croupierTotal, setCroupierTotal] = useState<number | null>(null);
  const [outcomeInfo, setOutcomeInfo] = useState<{
    outcome: string;
    payoutMillimes: number;
    winningItem: string;
    proofHash: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDeal() {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        status: 'playing' | 'settled';
        roundId?: string;
        playerHand: Card[];
        croupierVisible?: Card[];
        croupierHand?: Card[];
        playerTotal: number;
        croupierTotal?: number;
        outcome?: string;
        payoutMillimes?: number;
        winningItem?: string;
        proofHash?: string;
        user: User;
      }>('/api/games/blackjack/deal', {
        method: 'POST',
        token,
        body: { betMillimes },
      });

      casinoSound.card();
      onUserUpdated(res.user);
      setActiveBet(betMillimes);
      setPlayerHand(res.playerHand);
      setPlayerTotal(res.playerTotal);

      if (res.status === 'settled') {
        setStatus('settled');
        setRoundId(null);
        setCroupierHand(res.croupierHand ?? []);
        setCroupierTotal(res.croupierTotal ?? null);
        setOutcomeInfo({
          outcome: res.outcome ?? 'lose',
          payoutMillimes: res.payoutMillimes ?? 0,
          winningItem: res.winningItem ?? '',
          proofHash: res.proofHash ?? '',
        });
        if ((res.payoutMillimes ?? 0) > 0) casinoSound.win();
        else casinoSound.lose();
      } else {
        setStatus('playing');
        setRoundId(res.roundId ?? null);
        setCroupierHand(res.croupierVisible ?? []);
        setCroupierTotal(null);
        setOutcomeInfo(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur Blackjack.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(action: 'hit' | 'stand' | 'double') {
    if (!roundId || !token) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        status: 'playing' | 'settled';
        roundId?: string;
        playerHand: Card[];
        croupierVisible?: Card[];
        croupierHand?: Card[];
        playerTotal: number;
        croupierTotal?: number;
        betMillimes?: number;
        outcome?: string;
        payoutMillimes?: number;
        winningItem?: string;
        proofHash?: string;
        user: User;
      }>('/api/games/blackjack/action', {
        method: 'POST',
        token,
        body: { roundId, action },
      });

      casinoSound.card();
      onUserUpdated(res.user);
      setPlayerHand(res.playerHand);
      setPlayerTotal(res.playerTotal);
      if (action === 'double') setActiveBet((b) => b * 2);

      if (res.status === 'settled') {
        setStatus('settled');
        setRoundId(null);
        setCroupierHand(res.croupierHand ?? []);
        setCroupierTotal(res.croupierTotal ?? null);
        setOutcomeInfo({
          outcome: res.outcome ?? 'lose',
          payoutMillimes: res.payoutMillimes ?? 0,
          winningItem: res.winningItem ?? '',
          proofHash: res.proofHash ?? '',
        });
        if ((res.payoutMillimes ?? 0) > 0) casinoSound.win();
        else casinoSound.lose();
      } else {
        setCroupierHand(res.croupierVisible ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur action Blackjack.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
            Sabot 6 Jeux · Blackjack Paie 3:2 · Croupier Tire jusqu’à 16
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19] mt-1">
            Blackjack Royal 21
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {STAKES.map((s) => (
            <button
              key={s.value}
              type="button"
              disabled={status === 'playing' || loading}
              onClick={() => {
                casinoSound.chip();
                setBetMillimes(s.value);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold font-mono tabular-nums border transition-colors whitespace-nowrap shrink-0 ${
                betMillimes === s.value
                  ? 'bg-[#0B0F19] text-white border-[#0B0F19]'
                  : 'bg-[#FAF8F4] text-[#0B0F19] border-[#D5CFC2] hover:bg-[#EFECE4]'
              } disabled:opacity-50`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm font-extrabold text-red-900">
          {error}
        </div>
      )}

      <div className="rounded-3xl bg-[#3B1F12] p-3 sm:p-4 shadow-xl border border-[#241109]">
        <div className="rounded-2xl bg-[#0B462B] border-2 border-[#D4AF37]/50 p-5 sm:p-8 space-y-8">
          {/* Croupier */}
          <div className="flex flex-col items-center space-y-3">
            <div className="flex items-center gap-3 text-xs font-extrabold uppercase tracking-widest text-[#FDE68A]">
              <span>Croupier</span>
              {croupierTotal !== null && (
                <>
                  <span>·</span>
                  <span className="bg-white text-[#0B0F19] px-2.5 py-0.5 rounded font-mono font-extrabold">
                    Total: {croupierTotal}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 min-h-[116px]">
              {status === 'idle' ? (
                <>
                  <PlayingCard faceDown />
                  <PlayingCard faceDown />
                </>
              ) : status === 'playing' ? (
                <>
                  {croupierHand[0] && <PlayingCard card={croupierHand[0]} />}
                  <PlayingCard faceDown />
                </>
              ) : (
                croupierHand.map((c, idx) => <PlayingCard key={`${c.rank}${c.suit}-${idx}`} card={c} />)
              )}
            </div>
          </div>

          {/* Center Result / Table Rule Banner */}
          <div className="border-y border-[#D4AF37]/30 py-3.5 px-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#083420]/70 rounded-xl">
            <div className="text-sm font-extrabold text-white">
              {status === 'idle' && `Placez votre mise (${formatTND(betMillimes)}) pour recevoir votre main.`}
              {status === 'playing' && `Mise en jeu: ${formatTND(activeBet)} — Choisissez Tirer, Rester ou Doubler.`}
              {status === 'settled' && outcomeInfo && (
                <span className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#FDE68A]" />
                  <span>{outcomeInfo.winningItem}</span>
                </span>
              )}
            </div>

            {outcomeInfo && (
              <div
                className={`px-4 py-1.5 rounded-lg font-mono text-sm font-extrabold tabular-nums whitespace-nowrap ${
                  outcomeInfo.payoutMillimes > activeBet
                    ? 'bg-[#FDE68A] text-[#0B0F19]'
                    : outcomeInfo.payoutMillimes === activeBet
                      ? 'bg-white text-[#0B0F19]'
                      : 'bg-[#1E293B] text-white'
                }`}
              >
                {outcomeInfo.payoutMillimes > 0
                  ? `+${formatMillimes(outcomeInfo.payoutMillimes)}`
                  : 'Main perdue'}
              </div>
            )}
          </div>

          {/* Player */}
          <div className="flex flex-col items-center space-y-3">
            <div className="flex flex-wrap items-center justify-center gap-3 min-h-[116px]">
              {status === 'idle' ? (
                <>
                  <PlayingCard faceDown />
                  <PlayingCard faceDown />
                </>
              ) : (
                playerHand.map((c, idx) => <PlayingCard key={`${c.rank}${c.suit}-${idx}`} card={c} />)
              )}
            </div>

            <div className="flex items-center gap-3 text-xs font-extrabold uppercase tracking-widest text-white">
              <span>Votre Main</span>
              {status !== 'idle' && (
                <>
                  <span>·</span>
                  <span className="bg-[#FDE68A] text-[#0B0F19] px-2.5 py-0.5 rounded font-mono font-extrabold">
                    Score: {playerTotal}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {(status === 'idle' || status === 'settled') && (
              <button
                type="button"
                disabled={loading}
                onClick={handleDeal}
                className="px-8 py-3.5 rounded-xl bg-[#FDE68A] hover:bg-[#FCD34D] text-[#0B0F19] font-extrabold text-sm shadow-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {status === 'settled' ? `Rejouer (${formatTND(betMillimes)})` : `Distribuer (${formatTND(betMillimes)})`}
              </button>
            )}

            {status === 'playing' && (
              <>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleAction('hit')}
                  className="px-7 py-3.5 rounded-xl bg-white hover:bg-[#F1EEE7] text-[#0B0F19] font-extrabold text-sm shadow-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Tirer (Hit)
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleAction('stand')}
                  className="px-7 py-3.5 rounded-xl bg-[#FDE68A] hover:bg-[#FCD34D] text-[#0B0F19] font-extrabold text-sm shadow-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Rester (Stand)
                </button>
                {playerHand.length === 2 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleAction('double')}
                    className="px-6 py-3.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white border border-[#D4AF37] font-extrabold text-sm shadow-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    Doubler (2×)
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {outcomeInfo?.proofHash && (
        <div className="bg-white border border-[#DED9CE] rounded-2xl p-4 flex items-center justify-between text-xs font-extrabold text-[#0B0F19]">
          <span>Règles: Blackjack 3:2 · Croupier reste sur 17</span>
          <span className="flex items-center gap-1.5 font-mono text-[#0F5132]">
            <ShieldCheck className="w-4 h-4" />
            Preuve: {outcomeInfo.proofHash}
          </span>
        </div>
      )}
    </div>
  );
}
