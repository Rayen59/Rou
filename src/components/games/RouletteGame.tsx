import { useMemo, useState } from 'react';
import { RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { casinoSound } from '../../utils/sound';
import { formatMillimes, formatTND, type User } from '../../types/casino';

interface RouletteGameProps {
  user: User | null;
  token: string | null;
  onUserUpdated: (user: User) => void;
  onRequireAuth: () => void;
}

type BetType =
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

interface PlacedBet {
  key: string;
  type: BetType;
  number?: number;
  label: string;
  amountMillimes: number;
}

const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29,
  7, 28, 12, 35, 3, 26,
];

const RED_SET = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const CHIPS = [
  { label: '0,2', value: 200, bg: 'bg-slate-800 text-white border-slate-400' },
  { label: '0,5', value: 500, bg: 'bg-red-700 text-white border-red-300' },
  { label: '1 DT', value: 1000, bg: 'bg-emerald-800 text-white border-emerald-300' },
  { label: '5 DT', value: 5000, bg: 'bg-amber-600 text-white border-amber-200' },
  { label: '10 DT', value: 10000, bg: 'bg-stone-900 text-[#FDE68A] border-[#FDE68A]' },
];

export function RouletteGame({ user, token, onUserUpdated, onRequireAuth }: RouletteGameProps) {
  const [selectedChip, setSelectedChip] = useState(1000);
  const [bets, setBets] = useState<PlacedBet[]>([]);
  const [lastBets, setLastBets] = useState<PlacedBet[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [wheelAngle, setWheelAngle] = useState(0);
  const [recentNumbers, setRecentNumbers] = useState<Array<{ num: number; color: 'green' | 'red' | 'black' }>>([]);
  const [lastResult, setLastResult] = useState<{
    winningNumber: number;
    color: 'green' | 'red' | 'black';
    payoutMillimes: number;
    winningItem: string;
    proofHash: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const totalStake = useMemo(() => bets.reduce((s, b) => s + b.amountMillimes, 0), [bets]);

  function addBet(type: BetType, label: string, number?: number) {
    if (spinning) return;
    casinoSound.chip();
    const key = type === 'straight' ? `straight-${number}` : type;
    setBets((prev) => {
      const idx = prev.findIndex((b) => b.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], amountMillimes: next[idx].amountMillimes + selectedChip };
        return next;
      }
      return [...prev, { key, type, number, label, amountMillimes: selectedChip }];
    });
  }

  function getBetAmount(key: string): number {
    return bets.find((b) => b.key === key)?.amountMillimes ?? 0;
  }

  async function handleSpin() {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (bets.length === 0) {
      setError('Placez au moins un jeton sur le tapis.');
      return;
    }
    setError(null);
    setSpinning(true);
    setLastBets(bets);

    const tickInterval = window.setInterval(() => casinoSound.spinTick(), 130);

    try {
      const res = await apiFetch<{
        winningNumber: number;
        color: 'green' | 'red' | 'black';
        payoutMillimes: number;
        winningItem: string;
        proofHash: string;
        user: User;
      }>('/api/games/roulette/spin', {
        method: 'POST',
        token,
        body: {
          bets: bets.map((b) => ({ type: b.type, number: b.number, amountMillimes: b.amountMillimes })),
        },
      });

      const pocketIndex = WHEEL_ORDER.indexOf(res.winningNumber);
      const pocketStep = 360 / 37;
      const targetAngle = 360 - pocketIndex * pocketStep;
      setWheelAngle((prev) => prev + 1440 + ((targetAngle - (prev % 360) + 360) % 360));

      window.setTimeout(() => {
        window.clearInterval(tickInterval);
        setSpinning(false);
        onUserUpdated(res.user);
        setLastResult({
          winningNumber: res.winningNumber,
          color: res.color,
          payoutMillimes: res.payoutMillimes,
          winningItem: res.winningItem,
          proofHash: res.proofHash,
        });
        setRecentNumbers((prev) => [{ num: res.winningNumber, color: res.color }, ...prev].slice(0, 12));
        if (res.payoutMillimes > 0) casinoSound.win();
        else casinoSound.lose();
      }, 2100);
    } catch (err) {
      window.clearInterval(tickInterval);
      setSpinning(false);
      setError(err instanceof Error ? err.message : 'Erreur roulette.');
    }
  }

  // Table rows: 3 rows of 12 numbers (top row: 3,6..36; mid: 2,5..35; bot: 1,4..34)
  const tableRows = [
    Array.from({ length: 12 }, (_, c) => (c + 1) * 3),
    Array.from({ length: 12 }, (_, c) => c * 3 + 2),
    Array.from({ length: 12 }, (_, c) => c * 3 + 1),
  ];

  return (
    <div className="space-y-6">
      {/* Header & Chip selector */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
            Cylindre Européen 37 Numéros · Plein 35:1 · Douzaines 2:1
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19] mt-1">
            Roulette Européenne Pro
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-extrabold text-[#0B0F19] mr-1">Jeton:</span>
          {CHIPS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => {
                casinoSound.chip();
                setSelectedChip(c.value);
              }}
              className={`w-12 h-12 rounded-full border-2 font-mono text-[11px] font-extrabold flex items-center justify-center shadow-sm transition-transform ${c.bg} ${
                selectedChip === c.value ? 'scale-110 ring-4 ring-[#D97706]' : 'opacity-85 hover:opacity-100'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm font-extrabold text-red-900">
          {error}
        </div>
      )}

      {/* Main Wheel + Table Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* SVG Precision Wheel */}
        <div className="xl:col-span-4 rounded-3xl bg-[#3B1F12] p-3 border border-[#241109] shadow-xl flex flex-col justify-between">
          <div className="rounded-2xl bg-[#093A23] border-2 border-[#D4AF37]/50 p-5 flex flex-col items-center justify-center flex-1 space-y-5">
            <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
              {/* Top Ball Indicator Marker */}
              <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 w-4 h-4 rounded-full bg-white border-2 border-[#0B0F19] shadow-md" />

              <svg
                viewBox="0 0 260 260"
                className="w-full h-full drop-shadow-2xl"
                style={{
                  transform: `rotate(${wheelAngle}deg)`,
                  transition: spinning ? 'transform 2s cubic-bezier(0.12, 0.85, 0.18, 1)' : 'none',
                }}
              >
                <circle cx="130" cy="130" r="126" fill="#4A2511" stroke="#D4AF37" strokeWidth="4" />
                {WHEEL_ORDER.map((num, idx) => {
                  const anglePer = (2 * Math.PI) / 37;
                  const startAngle = idx * anglePer - Math.PI / 2 - anglePer / 2;
                  const endAngle = startAngle + anglePer;
                  const rOuter = 116;
                  const rInner = 64;
                  const x1 = 130 + rOuter * Math.cos(startAngle);
                  const y1 = 130 + rOuter * Math.sin(startAngle);
                  const x2 = 130 + rOuter * Math.cos(endAngle);
                  const y2 = 130 + rOuter * Math.sin(endAngle);
                  const x3 = 130 + rInner * Math.cos(endAngle);
                  const y3 = 130 + rInner * Math.sin(endAngle);
                  const x4 = 130 + rInner * Math.cos(startAngle);
                  const y4 = 130 + rInner * Math.sin(startAngle);

                  const fill = num === 0 ? '#0F7B45' : RED_SET.has(num) ? '#B91C1C' : '#111827';
                  const midAngle = (startAngle + endAngle) / 2;
                  const tx = 130 + 96 * Math.cos(midAngle);
                  const ty = 130 + 96 * Math.sin(midAngle);
                  const deg = (midAngle * 180) / Math.PI + 90;

                  return (
                    <g key={num}>
                      <path
                        d={`M ${x1} ${y1} A ${rOuter} ${rOuter} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${rInner} ${rInner} 0 0 0 ${x4} ${y4} Z`}
                        fill={fill}
                        stroke="#D4AF37"
                        strokeWidth="0.9"
                      />
                      <text
                        x={tx}
                        y={ty}
                        fill="#FFFFFF"
                        fontSize="7.5"
                        fontWeight="800"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={`rotate(${deg}, ${tx}, ${ty})`}
                      >
                        {num}
                      </text>
                    </g>
                  );
                })}
                <circle cx="130" cy="130" r="62" fill="#2A150A" stroke="#D4AF37" strokeWidth="3" />
                <circle cx="130" cy="130" r="22" fill="#D4AF37" />
                <circle cx="130" cy="130" r="9" fill="#4A2511" />
              </svg>
            </div>

            {/* Result Pill-Free Display */}
            <div className="w-full bg-white rounded-xl p-3.5 text-center border border-[#DED9CE]">
              {lastResult ? (
                <div className="space-y-1">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#334155]">
                    Numéro Sorti
                  </div>
                  <div className="text-lg font-extrabold text-[#0B0F19] font-mono tabular-nums">
                    N° {lastResult.winningNumber}{' '}
                    {lastResult.color === 'green' ? 'Vert' : lastResult.color === 'red' ? 'Rouge' : 'Noir'} ·{' '}
                    {lastResult.payoutMillimes > 0
                      ? `+${formatMillimes(lastResult.payoutMillimes)}`
                      : 'Aucun gain'}
                  </div>
                </div>
              ) : (
                <div className="text-sm font-extrabold text-[#0B0F19]">
                  {spinning ? 'La bille tourne...' : 'Prêt pour le lancer'}
                </div>
              )}
            </div>

            {recentNumbers.length > 0 && (
              <div className="w-full flex items-center justify-center flex-wrap gap-1.5">
                {recentNumbers.map((item, i) => (
                  <span
                    key={i}
                    className={`w-7 h-7 rounded-md font-mono text-xs font-extrabold text-white flex items-center justify-center ${
                      item.color === 'green'
                        ? 'bg-[#0F7B45]'
                        : item.color === 'red'
                          ? 'bg-[#B91C1C]'
                          : 'bg-[#111827]'
                    }`}
                  >
                    {item.num}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Felt Betting Board */}
        <div className="xl:col-span-8 rounded-3xl bg-[#3B1F12] p-3 border border-[#241109] shadow-xl flex flex-col justify-between">
          <div className="rounded-2xl bg-[#0B462B] border-2 border-[#D4AF37]/50 p-4 sm:p-6 space-y-4">
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[620px] space-y-2">
                {/* 0 + Numbers Grid + Columns */}
                <div className="grid grid-cols-14 gap-1.5">
                  {/* Zero Cell */}
                  <button
                    type="button"
                    onClick={() => addBet('straight', 'Plein 0', 0)}
                    className="col-span-1 row-span-3 rounded-lg bg-[#0F7B45] hover:bg-[#15803D] border border-[#D4AF37]/60 text-white font-extrabold text-lg flex flex-col items-center justify-center relative min-h-[132px]"
                  >
                    <span>0</span>
                    {getBetAmount('straight-0') > 0 && (
                      <span className="mt-1 bg-[#FDE68A] text-[#0B0F19] font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded">
                        {(getBetAmount('straight-0') / 1000).toFixed(1)}
                      </span>
                    )}
                  </button>

                  {/* 1..36 */}
                  <div className="col-span-12 grid grid-rows-3 gap-1.5">
                    {tableRows.map((row, rIdx) => (
                      <div key={rIdx} className="grid grid-cols-12 gap-1.5">
                        {row.map((num) => {
                          const isRed = RED_SET.has(num);
                          const amt = getBetAmount(`straight-${num}`);
                          return (
                            <button
                              key={num}
                              type="button"
                              onClick={() => addBet('straight', `Plein ${num}`, num)}
                              className={`h-11 rounded-md border border-[#D4AF37]/40 text-white font-extrabold text-sm flex flex-col items-center justify-center relative transition-transform active:scale-95 ${
                                isRed ? 'bg-[#B91C1C] hover:bg-[#DC2626]' : 'bg-[#111827] hover:bg-[#1F2937]'
                              }`}
                            >
                              <span>{num}</span>
                              {amt > 0 && (
                                <span className="absolute -top-1.5 -right-1.5 bg-[#FDE68A] text-[#0B0F19] font-mono text-[9px] font-extrabold px-1 rounded shadow">
                                  {(amt / 1000).toFixed(1)}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>

                  {/* 3 Columns */}
                  <div className="col-span-1 grid grid-rows-3 gap-1.5">
                    {(['col3', 'col2', 'col1'] as BetType[]).map((colKey, idx) => {
                      const amt = getBetAmount(colKey);
                      return (
                        <button
                          key={colKey}
                          type="button"
                          onClick={() => addBet(colKey, `Colonne ${3 - idx}`)}
                          className="h-11 rounded-md bg-[#083420] hover:bg-[#0D5333] border border-[#D4AF37]/50 text-[#FDE68A] font-extrabold text-xs flex flex-col items-center justify-center relative"
                        >
                          <span>2:1</span>
                          {amt > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 bg-[#FDE68A] text-[#0B0F19] font-mono text-[9px] font-extrabold px-1 rounded">
                              {(amt / 1000).toFixed(1)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dozens */}
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { key: 'dozen1' as BetType, label: '1ère Douzaine (1–12)' },
                    { key: 'dozen2' as BetType, label: '2ème Douzaine (13–24)' },
                    { key: 'dozen3' as BetType, label: '3ème Douzaine (25–36)' },
                  ].map((d) => {
                    const amt = getBetAmount(d.key);
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => addBet(d.key, d.label)}
                        className="py-2.5 rounded-lg bg-[#083420] hover:bg-[#0D5333] border border-[#D4AF37]/50 text-white font-extrabold text-xs flex items-center justify-center gap-2"
                      >
                        <span>{d.label}</span>
                        {amt > 0 && (
                          <span className="bg-[#FDE68A] text-[#0B0F19] font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded">
                            {formatTND(amt)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Even-money bets */}
                <div className="grid grid-cols-6 gap-2">
                  {[
                    { key: 'low' as BetType, label: '1 à 18', bg: 'bg-[#083420]' },
                    { key: 'even' as BetType, label: 'PAIR', bg: 'bg-[#083420]' },
                    { key: 'red' as BetType, label: 'ROUGE', bg: 'bg-[#B91C1C]' },
                    { key: 'black' as BetType, label: 'NOIR', bg: 'bg-[#111827]' },
                    { key: 'odd' as BetType, label: 'IMPAIR', bg: 'bg-[#083420]' },
                    { key: 'high' as BetType, label: '19 à 36', bg: 'bg-[#083420]' },
                  ].map((b) => {
                    const amt = getBetAmount(b.key);
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => addBet(b.key, b.label)}
                        className={`py-3 rounded-lg ${b.bg} hover:opacity-90 border border-[#D4AF37]/50 text-white font-extrabold text-xs flex flex-col items-center justify-center relative`}
                      >
                        <span>{b.label}</span>
                        {amt > 0 && (
                          <span className="mt-1 bg-[#FDE68A] text-[#0B0F19] font-mono text-[10px] font-extrabold px-1.5 rounded">
                            {(amt / 1000).toFixed(1)} DT
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Action Footer inside Felt */}
            <div className="pt-3 border-t border-[#D4AF37]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-extrabold text-white font-mono tabular-nums">
                Mise totale: <span className="text-[#FDE68A]">{formatTND(totalStake)}</span> ({formatMillimes(totalStake)})
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={spinning || lastBets.length === 0}
                  onClick={() => {
                    casinoSound.chip();
                    setBets(lastBets);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Remiser</span>
                </button>
                <button
                  type="button"
                  disabled={spinning || bets.length === 0}
                  onClick={() => setBets([])}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Effacer</span>
                </button>
                <button
                  type="button"
                  disabled={spinning || bets.length === 0}
                  onClick={handleSpin}
                  className="px-7 py-3 rounded-xl bg-[#FDE68A] hover:bg-[#FCD34D] text-[#0B0F19] font-extrabold text-sm shadow-lg whitespace-nowrap disabled:opacity-50"
                >
                  {spinning ? 'Rotation en cours...' : 'Lancer la Bille'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {lastResult?.proofHash && (
        <div className="bg-white border border-[#DED9CE] rounded-2xl p-4 flex items-center justify-between text-xs font-extrabold text-[#0B0F19]">
          <span>{lastResult.winningItem}</span>
          <span className="flex items-center gap-1.5 font-mono text-[#0F5132]">
            <ShieldCheck className="w-4 h-4" />
            Preuve: {lastResult.proofHash}
          </span>
        </div>
      )}
    </div>
  );
}
