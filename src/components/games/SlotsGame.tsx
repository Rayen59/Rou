import { useState } from 'react';
import { Crown, Diamond, Gem, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { casinoSound } from '../../utils/sound';
import { formatMillimes, formatTND, type SlotSymbolId, type SlotWinLine, type User } from '../../types/casino';

interface SlotsGameProps {
  user: User | null;
  token: string | null;
  onUserUpdated: (user: User) => void;
  onRequireAuth: () => void;
}

const STAKES = [
  { label: '0,200 TND', value: 200 },
  { label: '0,500 TND', value: 500 },
  { label: '1,000 TND', value: 1000 },
  { label: '5,000 TND', value: 5000 },
  { label: '10,000 TND', value: 10000 },
  { label: '25,000 TND', value: 25000 },
];

const DEFAULT_GRID: SlotSymbolId[][] = [
  ['SEVEN', 'DIAMOND', 'CROWN'],
  ['DIAMOND', 'SEVEN', 'BAR'],
  ['CROWN', 'SEVEN', 'EMERALD'],
  ['BAR', 'SEVEN', 'BELL'],
  ['EMERALD', 'DIAMOND', 'SEVEN'],
];

function renderSymbol(id: SlotSymbolId) {
  switch (id) {
    case 'SEVEN':
      return (
        <div className="flex flex-col items-center">
          <span className="font-display text-2xl sm:text-3xl font-extrabold text-[#B45309] leading-none">777</span>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Impérial</span>
        </div>
      );
    case 'DIAMOND':
      return (
        <div className="flex flex-col items-center">
          <Diamond className="w-7 h-7 sm:w-8 sm:h-8 text-[#0284C7] fill-[#BAE6FD]" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Diamant</span>
        </div>
      );
    case 'CROWN':
      return (
        <div className="flex flex-col items-center">
          <Crown className="w-7 h-7 sm:w-8 sm:h-8 text-[#B45309] fill-[#FDE68A]" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Couronne</span>
        </div>
      );
    case 'BAR':
      return (
        <div className="flex flex-col items-center">
          <span className="px-2.5 py-1 rounded bg-[#0B0F19] text-[#FDE68A] font-mono text-xs font-extrabold tracking-widest">
            TND
          </span>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Lingot</span>
        </div>
      );
    case 'EMERALD':
      return (
        <div className="flex flex-col items-center">
          <Gem className="w-7 h-7 sm:w-8 sm:h-8 text-[#0F5132] fill-[#A7F3D0]" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Émeraude</span>
        </div>
      );
    case 'SPADE':
      return (
        <div className="flex flex-col items-center">
          <span className="text-3xl leading-none font-extrabold text-[#0B0F19]">♠</span>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">As Pique</span>
        </div>
      );
    case 'BELL':
      return (
        <div className="flex flex-col items-center">
          <Sparkles className="w-7 h-7 sm:w-8 sm:h-8 text-[#D97706] fill-[#FEF3C7]" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Cloche</span>
        </div>
      );
    case 'CHERRY':
      return (
        <div className="flex flex-col items-center">
          <span className="w-7 h-7 rounded-full bg-[#C81E1E] border-2 border-[#7F1D1D] inline-block" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B0F19] mt-1">Cerise</span>
        </div>
      );
  }
}

export function SlotsGame({ user, token, onUserUpdated, onRequireAuth }: SlotsGameProps) {
  const [betMillimes, setBetMillimes] = useState(1000);
  const [grid, setGrid] = useState<SlotSymbolId[][]>(DEFAULT_GRID);
  const [spinning, setSpinning] = useState(false);
  const [spinNonce, setSpinNonce] = useState(0);
  const [winningLines, setWinningLines] = useState<SlotWinLine[]>([]);
  const [lastSpin, setLastSpin] = useState<{
    payoutMillimes: number;
    winningItem: string;
    scatterCount: number;
    scatterBonusMillimes: number;
    proofHash: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const highlightedCoords = new Set(
    winningLines.flatMap((line) => line.coords.map(([c, r]) => `${c}-${r}`))
  );

  async function handleSpin() {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (spinning) return;

    setError(null);
    setSpinning(true);
    setWinningLines([]);

    const tick = window.setInterval(() => casinoSound.spinTick(), 90);

    try {
      const res = await apiFetch<{
        grid: SlotSymbolId[][];
        winningLines: SlotWinLine[];
        scatterCount: number;
        scatterBonusMillimes: number;
        payoutMillimes: number;
        winningItem: string;
        proofHash: string;
        user: User;
      }>('/api/games/slots/spin', {
        method: 'POST',
        token,
        body: { betMillimes },
      });

      window.setTimeout(() => {
        window.clearInterval(tick);
        setGrid(res.grid);
        setSpinNonce((n) => n + 1);
        setWinningLines(res.winningLines);
        setLastSpin({
          payoutMillimes: res.payoutMillimes,
          winningItem: res.winningItem,
          scatterCount: res.scatterCount,
          scatterBonusMillimes: res.scatterBonusMillimes,
          proofHash: res.proofHash,
        });
        setSpinning(false);
        onUserUpdated(res.user);
        if (res.payoutMillimes > 0) casinoSound.win();
        else casinoSound.lose();
      }, 650);
    } catch (err) {
      window.clearInterval(tick);
      setSpinning(false);
      setError(err instanceof Error ? err.message : 'Erreur machine à sous.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
            5 Rouleaux · 10 Lignes de Paiement · Scatter Diamant jusqu’à 150×
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19] mt-1">
            Machine à Sous Impérial 777
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {STAKES.map((s) => (
            <button
              key={s.value}
              type="button"
              disabled={spinning}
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

      {/* Luxury Brass & Mahogany Cabinet */}
      <div className="rounded-3xl bg-[#1E1B18] p-4 sm:p-6 border-4 border-[#B45309] shadow-2xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#D4AF37]/30">
          <div className="font-display text-lg font-extrabold text-[#FDE68A] tracking-wide">
            FORTUNA IMPÉRIAL 777
          </div>
          <div className="text-xs font-extrabold font-mono text-white tabular-nums">
            10 LIGNES ACTIVES · MISE: {formatTND(betMillimes)}
          </div>
        </div>

        {/* 5x3 Reel Matrix */}
        <div className="grid grid-cols-5 gap-2 sm:gap-3 bg-[#0B0F19] p-3 sm:p-4 rounded-2xl border-2 border-[#D4AF37]/40">
          {grid.map((col, colIdx) => (
            <div key={`${colIdx}-${spinNonce}`} className="space-y-2 sm:space-y-3 animate-reel-drop">
              {col.map((sym, rowIdx) => {
                const isWinner = highlightedCoords.has(`${colIdx}-${rowIdx}`);
                return (
                  <div
                    key={rowIdx}
                    className={`h-22 sm:h-26 rounded-xl flex items-center justify-center border-2 transition-all ${
                      spinning
                        ? 'bg-[#EAE6DD] border-[#D4AF37]/40 opacity-75 animate-pulse'
                        : isWinner
                          ? 'bg-[#FEF3C7] border-[#D97706] ring-4 ring-[#FDE68A] scale-[1.02]'
                          : 'bg-white border-[#D6D1C7]'
                    }`}
                  >
                    {renderSymbol(sym)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Result & Spin Action */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#111827] rounded-2xl p-4 border border-[#D4AF37]/30">
          <div className="space-y-1">
            {lastSpin ? (
              <>
                <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                  <Trophy className="w-4 h-4 text-[#FDE68A]" />
                  <span>{lastSpin.winningItem}</span>
                </div>
                <div className="text-xs font-mono font-extrabold text-[#FDE68A] tabular-nums">
                  {lastSpin.payoutMillimes > 0
                    ? `GAIN TOTAL: +${formatMillimes(lastSpin.payoutMillimes)} (${formatTND(lastSpin.payoutMillimes)})`
                    : 'Tentez un nouveau tour pour décrocher le 777'}
                </div>
              </>
            ) : (
              <div className="text-sm font-extrabold text-white">
                Appuyez sur Lancer pour faire tourner les 5 rouleaux.
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={spinning}
            onClick={handleSpin}
            className="px-8 py-4 rounded-xl bg-[#FDE68A] hover:bg-[#FCD34D] text-[#0B0F19] font-extrabold text-base shadow-lg transition-transform active:scale-95 whitespace-nowrap disabled:opacity-50"
          >
            {spinning ? 'Rotation...' : `Lancer (${formatTND(betMillimes)})`}
          </button>
        </div>
      </div>

      {/* Paytable */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0B0F19]">Table des Paiements (Multiplicateurs par ligne)</h3>
          {lastSpin?.proofHash && (
            <span className="flex items-center gap-1.5 text-xs font-mono font-bold text-[#0F5132]">
              <ShieldCheck className="w-4 h-4" />
              Preuve: {lastSpin.proofHash}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-extrabold text-[#0B0F19]">
          <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5]">777 Impérial: 15× / 50× / 150×</div>
          <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5]">Diamant (Scatter): 10× / 30× / 90×</div>
          <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5]">Couronne d’Or: 7× / 20× / 60×</div>
          <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5]">Lingot TND: 5× / 15× / 40×</div>
        </div>
      </div>
    </div>
  );
}
