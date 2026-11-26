import { useState } from 'react';
import { RefreshCw, ShieldCheck, Trophy } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { casinoSound } from '../../utils/sound';
import { formatMillimes, formatTND, type Card, type User } from '../../types/casino';
import { PlayingCard } from '../PlayingCard';

interface PokerGameProps {
  user: User | null;
  token: string | null;
  onUserUpdated: (user: User) => void;
  onRequireAuth: () => void;
}

interface PokerEval {
  rankTier: number;
  label: string;
  multiplier: number;
}

const STAKES = [
  { label: '0,500 TND', value: 500 },
  { label: '1,000 TND', value: 1000 },
  { label: '5,000 TND', value: 5000 },
  { label: '10,000 TND', value: 10000 },
  { label: '25,000 TND', value: 25000 },
];

export function PokerGame({ user, token, onUserUpdated, onRequireAuth }: PokerGameProps) {
  const [betMillimes, setBetMillimes] = useState(1000);
  const [phase, setPhase] = useState<'idle' | 'holding' | 'settled'>('idle');
  const [roundId, setRoundId] = useState<string | null>(null);
  const [playerHand, setPlayerHand] = useState<Card[]>([]);
  const [croupierHand, setCroupierHand] = useState<Card[]>([]);
  const [heldIndices, setHeldIndices] = useState<number[]>([]);
  const [playerEval, setPlayerEval] = useState<PokerEval | null>(null);
  const [croupierEval, setCroupierEval] = useState<PokerEval | null>(null);
  const [resultInfo, setResultInfo] = useState<{
    outcome: 'win' | 'push' | 'lose';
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
        roundId: string;
        playerHand: Card[];
        playerEval: PokerEval;
        user: User;
      }>('/api/games/poker/deal', {
        method: 'POST',
        token,
        body: { betMillimes },
      });
      casinoSound.card();
      onUserUpdated(res.user);
      setRoundId(res.roundId);
      setPlayerHand(res.playerHand);
      setCroupierHand([]);
      setHeldIndices([]);
      setPlayerEval(res.playerEval);
      setCroupierEval(null);
      setResultInfo(null);
      setPhase('holding');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur Poker.');
    } finally {
      setLoading(false);
    }
  }

  function toggleHold(idx: number) {
    if (phase !== 'holding') return;
    casinoSound.chip();
    setHeldIndices((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]));
  }

  async function handleDraw(doubleBet = false) {
    if (!roundId || !token) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        playerHand: Card[];
        croupierHand: Card[];
        playerEval: PokerEval;
        croupierEval: PokerEval;
        outcome: 'win' | 'push' | 'lose';
        payoutMillimes: number;
        winningItem: string;
        proofHash: string;
        user: User;
      }>('/api/games/poker/draw', {
        method: 'POST',
        token,
        body: { roundId, holdIndices: heldIndices, doubleBet },
      });
      onUserUpdated(res.user);
      setPlayerHand(res.playerHand);
      setCroupierHand(res.croupierHand);
      setPlayerEval(res.playerEval);
      setCroupierEval(res.croupierEval);
      setResultInfo({
        outcome: res.outcome,
        payoutMillimes: res.payoutMillimes,
        winningItem: res.winningItem,
        proofHash: res.proofHash,
      });
      setPhase('settled');
      if (res.outcome === 'win') casinoSound.win();
      else if (res.outcome === 'lose') casinoSound.lose();
      else casinoSound.card();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du tirage.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
            Poker 5-Card Draw vs Croupier · Barème jusqu’à 100×
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19] mt-1">
            Salon Poker Impérial
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {STAKES.map((s) => (
            <button
              key={s.value}
              type="button"
              disabled={phase === 'holding' || loading}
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

      {/* Green Felt Table */}
      <div className="rounded-3xl bg-[#3B1F12] p-3 sm:p-4 shadow-xl border border-[#241109]">
        <div className="rounded-2xl bg-[#0B462B] border-2 border-[#D4AF37]/50 p-5 sm:p-8 space-y-8">
          {/* Croupier Zone */}
          <div className="flex flex-col items-center space-y-3">
            <div className="flex items-center gap-3 text-xs font-extrabold uppercase tracking-widest text-[#FDE68A]">
              <span>Main du Croupier</span>
              {croupierEval && (
                <>
                  <span>·</span>
                  <span className="bg-white text-[#0B0F19] px-2.5 py-0.5 rounded font-extrabold">
                    {croupierEval.label}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 min-h-[116px]">
              {phase === 'idle' ? (
                Array.from({ length: 5 }).map((_, i) => <PlayingCard key={i} faceDown />)
              ) : phase === 'holding' ? (
                Array.from({ length: 5 }).map((_, i) => <PlayingCard key={i} faceDown />)
              ) : (
                croupierHand.map((card, i) => <PlayingCard key={`${card.rank}${card.suit}-${i}`} card={card} />)
              )}
            </div>
          </div>

          {/* Center Status Strip */}
          <div className="border-y border-[#D4AF37]/30 py-3.5 px-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#083420]/70 rounded-xl">
            <div className="text-sm font-extrabold text-white">
              {phase === 'idle' && `Sélectionnez votre mise (${formatTND(betMillimes)}) puis cliquez sur Distribuer.`}
              {phase === 'holding' && 'Cliquez sur les cartes que vous souhaitez GARDER, puis cliquez sur Tirer.'}
              {phase === 'settled' && resultInfo && (
                <span className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#FDE68A]" />
                  <span>{resultInfo.winningItem}</span>
                </span>
              )}
            </div>

            {resultInfo && (
              <div
                className={`px-4 py-1.5 rounded-lg font-mono text-sm font-extrabold tabular-nums whitespace-nowrap ${
                  resultInfo.outcome === 'win'
                    ? 'bg-[#FDE68A] text-[#0B0F19]'
                    : resultInfo.outcome === 'push'
                      ? 'bg-white text-[#0B0F19]'
                      : 'bg-[#1E293B] text-white'
                }`}
              >
                {resultInfo.payoutMillimes > 0
                  ? `+${formatMillimes(resultInfo.payoutMillimes)}`
                  : 'Mise perdue'}
              </div>
            )}
          </div>

          {/* Player Zone */}
          <div className="flex flex-col items-center space-y-4">
            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 min-h-[116px]">
              {playerHand.length === 0
                ? Array.from({ length: 5 }).map((_, i) => <PlayingCard key={i} faceDown />)
                : playerHand.map((card, i) => (
                    <PlayingCard
                      key={`${card.rank}${card.suit}-${i}`}
                      card={card}
                      held={heldIndices.includes(i)}
                      onClick={phase === 'holding' ? () => toggleHold(i) : undefined}
                    />
                  ))}
            </div>

            <div className="flex items-center gap-3 text-xs font-extrabold uppercase tracking-widest text-white">
              <span>Votre Main</span>
              {playerEval && (
                <>
                  <span>·</span>
                  <span className="bg-[#FDE68A] text-[#0B0F19] px-2.5 py-0.5 rounded font-extrabold">
                    {playerEval.label}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {(phase === 'idle' || phase === 'settled') && (
              <button
                type="button"
                disabled={loading}
                onClick={handleDeal}
                className="px-7 py-3.5 rounded-xl bg-[#FDE68A] hover:bg-[#FCD34D] text-[#0B0F19] font-extrabold text-sm shadow-lg transition-colors flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{phase === 'settled' ? 'Nouvelle Donne' : `Distribuer (${formatTND(betMillimes)})`}</span>
              </button>
            )}

            {phase === 'holding' && (
              <>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDraw(false)}
                  className="px-7 py-3.5 rounded-xl bg-white hover:bg-[#F1EEE7] text-[#0B0F19] font-extrabold text-sm shadow-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Tirer les cartes ({5 - heldIndices.length} remplacées)
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDraw(true)}
                  className="px-6 py-3.5 rounded-xl bg-[#FDE68A] hover:bg-[#FCD34D] text-[#0B0F19] font-extrabold text-sm shadow-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Doubler &amp; Tirer (+{formatTND(betMillimes)})
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Payout & Proof Footer */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-extrabold text-[#0B0F19]">
          <span>Quinte Royale: 100×</span>
          <span>Quinte Flush: 50×</span>
          <span>Carré: 25×</span>
          <span>Full: 12×</span>
          <span>Couleur: 8×</span>
          <span>Quinte: 6×</span>
          <span>Brelan: 4×</span>
          <span>Double Paire: 3×</span>
          <span>Paire+: 2×</span>
        </div>

        {resultInfo && (
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#0F5132]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Preuve: {resultInfo.proofHash}</span>
          </div>
        )}
      </div>
    </div>
  );
}
