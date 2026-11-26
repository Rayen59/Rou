import { useState } from 'react';
import { ExternalLink, MonitorPlay, Radio, ShieldCheck } from 'lucide-react';

const MYBET_LIVE_URL = 'https://mybet216.com/live-casino';

const LIVE_TABLES = [
  {
    name: 'Roulette Live VIP',
    studio: 'Studio HD · Croupier en Direct',
    limits: '0,500 TND — 5 000 TND',
  },
  {
    name: 'Blackjack Salon Privé',
    studio: '7 Places · Diffusion Temps Réel',
    limits: '5,000 TND — 10 000 TND',
  },
  {
    name: 'Baccarat & Speed Tables',
    studio: 'Multi-caméras · Sans latence',
    limits: '1,000 TND — 15 000 TND',
  },
  {
    name: 'Casino Hold’em Live',
    studio: 'Table Officielle MyBet216',
    limits: '1,000 TND — 5 000 TND',
  },
];

export function LiveCasinoLounge() {
  const [showEmbed, setShowEmbed] = useState(true);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-[#DED9CE] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
            <Radio className="w-4 h-4" />
            <span>Flux Vidéo Live Officiel · MyBet216</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19]">
            Casino Live — Tables en Direct
          </h2>
          <p className="text-sm font-bold text-[#334155]">
            Accès direct aux tables vidéo avec croupiers réels via{' '}
            <span className="font-mono text-[#0B0F19] font-extrabold">{MYBET_LIVE_URL}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowEmbed((v) => !v)}
            className="px-4 py-2.5 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-[#0B0F19] font-extrabold text-sm flex items-center gap-2 whitespace-nowrap"
          >
            <MonitorPlay className="w-4 h-4" />
            <span>{showEmbed ? 'Masquer l’aperçu intégré' : 'Afficher l’aperçu intégré'}</span>
          </button>

          <a
            href={MYBET_LIVE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-sm flex items-center gap-2 whitespace-nowrap shadow-sm"
          >
            <span>Ouvrir MyBet216 Live</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Live Video Portal */}
      {showEmbed && (
        <div className="bg-white border border-[#DED9CE] rounded-2xl overflow-hidden shadow-sm">
          <div className="px-5 py-3 bg-[#FAF8F4] border-b border-[#E5E0D5] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-extrabold text-[#0B0F19]">
            <span>Portail Vidéo MyBet216 Live Casino</span>
            <span className="text-[#334155]">
              Si votre navigateur restreint l’affichage intégré (X-Frame), utilisez le bouton « Ouvrir MyBet216 Live » ci-dessus.
            </span>
          </div>
          <div className="relative w-full h-[540px] bg-[#0B0F19]">
            <iframe
              src={MYBET_LIVE_URL}
              title="MyBet216 Live Casino"
              className="w-full h-full border-0"
              allow="autoplay; fullscreen; encrypted-media"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}

      {/* Tables Directory */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {LIVE_TABLES.map((t) => (
          <a
            key={t.name}
            href={MYBET_LIVE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="group bg-white border border-[#DED9CE] hover:border-[#0B0F19] rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors"
          >
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-[#0F5132]">{t.studio}</div>
              <h3 className="text-lg font-extrabold text-[#0B0F19] group-hover:underline">{t.name}</h3>
              <div className="text-xs font-mono font-bold text-[#334155]">{t.limits}</div>
            </div>
            <div className="flex items-center justify-between text-xs font-extrabold text-[#0B0F19] pt-3 border-t border-[#EEEAE0]">
              <span>Rejoindre le flux vidéo</span>
              <ExternalLink className="w-4 h-4" />
            </div>
          </a>
        ))}
      </div>

      <div className="bg-white border border-[#DED9CE] rounded-2xl p-4 flex items-center gap-3 text-xs font-extrabold text-[#0B0F19]">
        <ShieldCheck className="w-4 h-4 text-[#0F5132] shrink-0" />
        <span>
          Lien officiel vérifié : https://mybet216.com/live-casino — Ouverture sécurisée avec protection noopener noreferrer.
        </span>
      </div>
    </div>
  );
}
