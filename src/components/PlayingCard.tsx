import type { Card } from '../types/casino';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  held?: boolean;
  onClick?: () => void;
  size?: 'sm' | 'md' | 'lg';
}

export function PlayingCard({ card, faceDown = false, held = false, onClick, size = 'md' }: PlayingCardProps) {
  const sizeClasses =
    size === 'sm'
      ? 'w-14 h-20 text-sm rounded-lg'
      : size === 'lg'
        ? 'w-22 h-32 text-xl rounded-xl'
        : 'w-18 h-26 sm:w-20 sm:h-28 text-lg rounded-xl';

  if (faceDown || !card) {
    return (
      <div
        className={`${sizeClasses} animate-card-deal relative select-none bg-[#1B2432] border-2 border-[#D4AF37] shadow-md flex items-center justify-center overflow-hidden`}
      >
        <div className="w-[82%] h-[84%] rounded-md border border-[#D4AF37]/60 bg-[#0F172A] flex items-center justify-center">
          <span className="font-display text-xs font-extrabold tracking-widest text-[#D4AF37]">SI</span>
        </div>
      </div>
    );
  }

  const isRed = card.suit === '♥' || card.suit === '♦';
  const colorClass = isRed ? 'text-[#C81E1E]' : 'text-[#0B0F19]';

  const interactiveClasses = onClick
    ? 'cursor-pointer hover:-translate-y-1.5 transition-transform duration-150'
    : '';
  const heldClasses = held
    ? 'ring-4 ring-[#D97706] -translate-y-2 border-[#D97706]'
    : 'border-[#D5CFC2]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`${sizeClasses} ${interactiveClasses} ${heldClasses} animate-card-deal relative select-none bg-white border-2 shadow-md flex flex-col justify-between p-1.5 sm:p-2 text-left disabled:cursor-default`}
    >
      <div className={`flex flex-col items-center leading-none font-extrabold ${colorClass}`}>
        <span className="text-sm sm:text-base font-extrabold">{card.rank}</span>
        <span className="text-xs sm:text-sm">{card.suit}</span>
      </div>

      <div className={`self-center text-2xl sm:text-3xl leading-none font-bold ${colorClass}`}>
        {card.suit}
      </div>

      <div className={`flex flex-col items-center leading-none font-extrabold rotate-180 ${colorClass}`}>
        <span className="text-sm sm:text-base font-extrabold">{card.rank}</span>
        <span className="text-xs sm:text-sm">{card.suit}</span>
      </div>

      {held && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#0B0F19] text-[#FDE68A] text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider whitespace-nowrap">
          GARDÉE
        </span>
      )}
    </button>
  );
}
