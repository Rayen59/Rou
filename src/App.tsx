import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  History,
  LogOut,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wallet,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { LiveCasinoLounge } from './components/LiveCasinoLounge';
import { PlayerHistoryView } from './components/PlayerHistoryView';
import { BlackjackGame } from './components/games/BlackjackGame';
import { PokerGame } from './components/games/PokerGame';
import { RouletteGame } from './components/games/RouletteGame';
import { SlotsGame } from './components/games/SlotsGame';
import { formatMillimes, formatTND, type User } from './types/casino';
import { casinoSound } from './utils/sound';

type ViewId = 'lobby' | 'poker' | 'blackjack' | 'roulette' | 'slots' | 'live' | 'history' | 'admin';

const GAME_CARDS = [
  {
    id: 'poker' as ViewId,
    title: 'Poker 5-Card Draw',
    kicker: 'Table Privée · Multiplicateur jusqu’à 100×',
    desc: 'Affrontez le croupier avec tirage stratégique, sélection des cartes gardées et relance sécurisée.',
    img: '/src/assets/images/game_poker_table_1795682627785.jpg',
    cta: 'Jouer au Poker',
  },
  {
    id: 'blackjack' as ViewId,
    title: 'Blackjack Royal 21',
    kicker: 'Sabot 6 Jeux · Paiement 3:2',
    desc: 'Tirer, Rester ou Doubler face au croupier avec tirage automatique et preuve cryptographique.',
    img: '/src/assets/images/game_blackjack_table_1795682628392.jpg',
    cta: 'Jouer au Blackjack',
  },
  {
    id: 'roulette' as ViewId,
    title: 'Roulette Européenne',
    kicker: 'Cylindre 37 Numéros · Plein 35:1',
    desc: 'Tapis complet 0–36, Rouge/Noir, Pair/Impair, Douzaines et Colonnes avec bille animée haute précision.',
    img: '/src/assets/images/game_roulette_wheel_1795682628685.jpg',
    cta: 'Jouer à la Roulette',
  },
  {
    id: 'slots' as ViewId,
    title: 'Machines à Sous 777',
    kicker: '5 Rouleaux · 10 Lignes · Scatter Diamant',
    desc: 'Alignements multi-lignes, bonus Scatter et combinaisons 777 Impérial jusqu’à 150× votre mise.',
    img: '/src/assets/images/game_slots_cabinet_1795682628525.jpg',
    cta: 'Lancer les Rouleaux',
  },
];

function ResilientImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`${className ?? ''} bg-gradient-to-br from-[#0B462B] to-[#0B0F19] flex items-center justify-center p-6 text-center`}
      >
        <span className="font-display text-base font-extrabold text-[#FDE68A]">{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export default function App() {
  const [view, setView] = useState<ViewId>('lobby');
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [muted, setMuted] = useState(false);
  const [balanceNotice, setBalanceNotice] = useState<string | null>(null);

  // Hybrid Real-Time Sync for logged-in players (WebSocket + SSE + Auto Balance Sync)
  useEffect(() => {
    if (!token || !user || user.role === 'admin') return;

    let unmounted = false;
    let sse: EventSource | null = null;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(wsUrl);

    function applyUpdatedUser(updated: User) {
      setUser((prev) => {
        if (prev && updated.balanceMillimes > prev.balanceMillimes) {
          const delta = updated.balanceMillimes - prev.balanceMillimes;
          setBalanceNotice(`Votre compte vient d’être crédité de +${formatTND(delta)} (${formatMillimes(delta)}).`);
          casinoSound.win();
        }
        return updated;
      });
    }

    async function syncBalanceFromServer() {
      if (unmounted || !token) return;
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { user?: User };
          if (data.user && !unmounted) {
            applyUpdatedUser(data.user);
          }
        }
      } catch {
        // ignore transient network errors
      }
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as { event: string; data: { user?: User } };
        if (msg.event === 'balance:updated' && msg.data?.user) {
          applyUpdatedUser(msg.data.user);
        }
      } catch {
        // ignore invalid frames
      }
    };

    ws.onclose = () => {
      if (unmounted) return;
      sse = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
      sse.addEventListener('balance:updated', (e) => {
        try {
          const parsed = JSON.parse((e as MessageEvent).data) as { data?: { user?: User } };
          if (parsed.data?.user) applyUpdatedUser(parsed.data.user);
        } catch {
          // ignore
        }
      });
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncBalanceFromServer();
      }
    }, 6000);

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        syncBalanceFromServer();
      }
    };
    window.addEventListener('focus', onFocus);

    return () => {
      unmounted = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      ws.close();
      sse?.close();
    };
  }, [token, user?.id, user?.role]);

  function openAuth(mode: 'login' | 'register') {
    setAuthMode(mode);
    setAuthModalOpen(true);
  }

  function handleAuthenticated(authedUser: User, authedToken: string) {
    setUser(authedUser);
    setToken(authedToken);
    setBalanceNotice(null);
    if (authedUser.role === 'admin') {
      setView('admin');
    }
  }

  function handleLogout() {
    setUser(null);
    setToken(null);
    setBalanceNotice(null);
    if (view === 'admin' || view === 'history') {
      setView('lobby');
    }
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    casinoSound.muted = next;
  }

  const isGameWorkspace = view === 'poker' || view === 'blackjack' || view === 'roulette' || view === 'slots' || view === 'live';

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4EF] text-[#0B0F19]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#DED9CE]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-18 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark (single line) */}
          <button
            type="button"
            onClick={() => setView('lobby')}
            className="font-display text-xl font-extrabold tracking-tight text-[#0B0F19] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Salon Impérial
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden lg:flex items-center gap-7 text-sm font-extrabold text-[#334155]">
            <button
              type="button"
              onClick={() => setView('lobby')}
              className={`hover:text-[#0B0F19] transition-colors whitespace-nowrap shrink-0 ${
                view === 'lobby' ? 'text-[#0B0F19] underline underline-offset-8 decoration-2' : ''
              }`}
            >
              Salon
            </button>
            <button
              type="button"
              onClick={() => setView('poker')}
              className={`hover:text-[#0B0F19] transition-colors whitespace-nowrap shrink-0 ${
                view === 'poker' || view === 'blackjack' ? 'text-[#0B0F19] underline underline-offset-8 decoration-2' : ''
              }`}
            >
              Poker &amp; Blackjack
            </button>
            <button
              type="button"
              onClick={() => setView('roulette')}
              className={`hover:text-[#0B0F19] transition-colors whitespace-nowrap shrink-0 ${
                view === 'roulette' || view === 'slots' ? 'text-[#0B0F19] underline underline-offset-8 decoration-2' : ''
              }`}
            >
              Roulette &amp; Slots
            </button>
            <button
              type="button"
              onClick={() => setView('live')}
              className={`hover:text-[#0B0F19] transition-colors whitespace-nowrap shrink-0 ${
                view === 'live' ? 'text-[#0B0F19] underline underline-offset-8 decoration-2' : ''
              }`}
            >
              Casino Live
            </button>
            {user?.role === 'admin' ? (
              <button
                type="button"
                onClick={() => setView('admin')}
                className={`hover:text-[#0B0F19] transition-colors whitespace-nowrap shrink-0 ${
                  view === 'admin' ? 'text-[#0F5132] underline underline-offset-8 decoration-2' : 'text-[#0F5132]'
                }`}
              >
                Console Admin
              </button>
            ) : (
              <button
                type="button"
                onClick={() => (user ? setView('history') : openAuth('login'))}
                className={`hover:text-[#0B0F19] transition-colors whitespace-nowrap shrink-0 ${
                  view === 'history' ? 'text-[#0B0F19] underline underline-offset-8 decoration-2' : ''
                }`}
              >
                Mon Compte
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="px-4 py-2 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white text-xs font-extrabold flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <span className="font-mono tabular-nums">{formatTND(user.balanceMillimes)}</span>
                <span aria-hidden="true">·</span>
                <span>Déconnexion</span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="px-5 py-2.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                Connexion / Compte
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Wallet & Game Switcher Bar (when logged in or inside game views) */}
      {(user || isGameWorkspace) && (
        <div className="bg-[#FAF8F4] border-b border-[#DED9CE]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
            {/* Quick Table Switcher */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'poker', label: 'Poker' },
                  { id: 'blackjack', label: 'Blackjack' },
                  { id: 'roulette', label: 'Roulette' },
                  { id: 'slots', label: 'Machines 777' },
                  { id: 'live', label: 'Live MyBet216' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold whitespace-nowrap transition-colors ${
                    view === item.id
                      ? 'bg-[#0B0F19] text-white'
                      : 'bg-white border border-[#DED9CE] text-[#0B0F19] hover:bg-[#EFECE4]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Wallet & Audio Control */}
            <div className="flex flex-wrap items-center gap-4">
              {user && (
                <div className="flex items-center gap-3 text-xs font-extrabold text-[#0B0F19]">
                  <Wallet className="w-4 h-4 text-[#0F5132]" />
                  <span>{user.username}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-sm font-extrabold text-[#0F5132] tabular-nums">
                    {formatTND(user.balanceMillimes)} ({formatMillimes(user.balanceMillimes)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setView('history')}
                    className="inline-flex items-center gap-1 text-[#0B0F19] underline hover:text-[#0F5132] whitespace-nowrap"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Historique</span>
                  </button>
                  {user.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => setView('admin')}
                      className="px-3 py-1 rounded-lg bg-[#0F5132] text-white font-extrabold whitespace-nowrap"
                    >
                      Console Admin
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Activer le son' : 'Couper le son'}
                className="p-2 rounded-lg border border-[#DED9CE] bg-white hover:bg-[#EFECE4] text-[#0B0F19]"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-Time Deposit Notification */}
      {balanceNotice && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-8 pt-4">
          <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-sm font-extrabold text-[#064E3B] flex items-center justify-between gap-4">
            <span>{balanceNotice}</span>
            <button
              type="button"
              onClick={() => setBalanceNotice(null)}
              className="text-xs font-extrabold underline whitespace-nowrap"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-8">
        {view === 'lobby' && (
          <div className="space-y-12">
            {/* Hero 2-Column Split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-[#DED9CE] rounded-3xl overflow-hidden shadow-sm">
              <div className="lg:col-span-6 p-8 sm:p-12 flex flex-col justify-between space-y-8">
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-[#0F5132]">
                    <span>Chiffrement AES-256-GCM</span>
                    <span aria-hidden="true">·</span>
                    <span>Dinars &amp; Millimes (TND)</span>
                    <span aria-hidden="true">·</span>
                    <span>Temps Réel WebSocket</span>
                  </div>

                  <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-[#0B0F19] leading-tight text-balance">
                    Casino Privé Haute Sécurité &amp; Tables en Direct
                  </h1>

                  <p className="text-base font-bold text-[#334155] leading-relaxed max-w-xl">
                    Jouez au Poker 5-Draw, Blackjack Royal, Roulette Européenne et Machines à Sous 777 avec tirages cryptographiques vérifiés. Démarrez avec un compte à 0 millime et gérez vos fonds en Dinars en temps réel.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3.5">
                  {user ? (
                    <button
                      type="button"
                      onClick={() => setView('poker')}
                      className="px-6 py-3.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-sm flex items-center gap-2 whitespace-nowrap"
                    >
                      <span>Entrer dans la Salle de Jeux</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openAuth('register')}
                        className="px-6 py-3.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-sm flex items-center gap-2 whitespace-nowrap"
                      >
                        <span>Créer un Compte (0 millime)</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openAuth('login')}
                        className="px-6 py-3.5 rounded-xl border border-[#CFCAC0] bg-[#FAF8F4] hover:bg-[#EFECE4] text-[#0B0F19] font-extrabold text-sm whitespace-nowrap"
                      >
                        Connexion Membre / Admin
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6 min-h-[320px] lg:min-h-[440px]">
                <ResilientImage
                  src="/src/assets/images/casino_hero_lounge_1795682627746.jpg"
                  alt="Salon Impérial Casino Lounge"
                  className="w-full h-full object-cover"
                />
              </div>
            </section>

            {/* 4-Column Proof / Architecture Strip */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
                <div className="text-xs font-extrabold text-[#0F5132]">Sécurité Bancaire</div>
                <div className="text-lg font-extrabold text-[#0B0F19] mt-1">AES-256-GCM &amp; scrypt</div>
                <p className="text-xs font-bold text-[#334155] mt-1">
                  Chaîne SHA-256 infalsifiable sur chaque transaction et preuve HMAC par tirage.
                </p>
              </div>
              <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
                <div className="text-xs font-extrabold text-[#0F5132]">Devise Tunisienne</div>
                <div className="text-lg font-extrabold text-[#0B0F19] mt-1">1 TND = 1 000 millimes</div>
                <p className="text-xs font-bold text-[#334155] mt-1">
                  Nouveau compte initialisé à 0 millime. Dépôts en Dinars crédités en direct par l’admin.
                </p>
              </div>
              <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
                <div className="text-xs font-extrabold text-[#0F5132]">Supervision Temps Réel</div>
                <div className="text-lg font-extrabold text-[#0B0F19] mt-1">WebSocket Administrateur</div>
                <p className="text-xs font-bold text-[#334155] mt-1">
                  Suivi instantané des inscrits, gains détaillés, rapports analytiques et exports CSV/JSON.
                </p>
              </div>
              <div className="bg-white border border-[#DED9CE] rounded-2xl p-5">
                <div className="text-xs font-extrabold text-[#0F5132]">Vidéo Live MyBet216</div>
                <div className="text-lg font-extrabold text-[#0B0F19] mt-1">Croupiers en Direct</div>
                <p className="text-xs font-bold text-[#334155] mt-1">
                  Portail intégré vers les tables vidéo officielles MyBet216 Live Casino.
                </p>
              </div>
            </section>

            {/* 4 Casino Games Grid */}
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
                    Salles de Jeux Certifiées
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19] mt-1">
                    Tables &amp; Machines de Prestige
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setView('live')}
                  className="text-sm font-extrabold text-[#0B0F19] underline underline-offset-4 hover:text-[#0F5132] whitespace-nowrap"
                >
                  Accéder au Casino Live MyBet216 →
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {GAME_CARDS.map((game) => (
                  <div
                    key={game.id}
                    className="bg-white border border-[#DED9CE] rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:border-[#0B0F19] transition-colors"
                  >
                    <div>
                      <div className="aspect-[4/3] overflow-hidden bg-[#1E293B]">
                        <ResilientImage
                          src={game.img}
                          alt={game.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-5 space-y-2">
                        <div className="text-xs font-extrabold text-[#0F5132]">{game.kicker}</div>
                        <h3 className="font-display text-xl font-extrabold text-[#0B0F19]">{game.title}</h3>
                        <p className="text-xs font-bold text-[#334155] leading-relaxed">{game.desc}</p>
                      </div>
                    </div>

                    <div className="px-5 pb-5">
                      <button
                        type="button"
                        onClick={() => setView(game.id)}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-xs flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <span>{game.cta}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Live Casino MyBet216 Spotlight */}
            <section className="bg-white border border-[#DED9CE] rounded-3xl p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
                  Diffusion Vidéo en Direct · MyBet216
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B0F19]">
                  Rejoignez les Tables Vidéo Live sur MyBet216
                </h2>
                <p className="text-sm font-bold text-[#334155]">
                  Accédez au flux officiel des croupiers en direct directement depuis notre salon intégré ou dans un onglet sécurisé : https://mybet216.com/live-casino
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setView('live')}
                  className="px-6 py-3.5 rounded-xl bg-[#0F5132] hover:bg-[#064E3B] text-white font-extrabold text-sm whitespace-nowrap"
                >
                  Ouvrir l’Espace Live
                </button>
                <a
                  href="https://mybet216.com/live-casino"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-6 py-3.5 rounded-xl border border-[#0B0F19] bg-white hover:bg-[#FAF8F4] text-[#0B0F19] font-extrabold text-sm flex items-center gap-2 whitespace-nowrap"
                >
                  <span>Lien Direct MyBet216</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </section>
          </div>
        )}

        {view === 'poker' && (
          <PokerGame
            user={user}
            token={token}
            onUserUpdated={setUser}
            onRequireAuth={() => openAuth('login')}
          />
        )}

        {view === 'blackjack' && (
          <BlackjackGame
            user={user}
            token={token}
            onUserUpdated={setUser}
            onRequireAuth={() => openAuth('login')}
          />
        )}

        {view === 'roulette' && (
          <RouletteGame
            user={user}
            token={token}
            onUserUpdated={setUser}
            onRequireAuth={() => openAuth('login')}
          />
        )}

        {view === 'slots' && (
          <SlotsGame
            user={user}
            token={token}
            onUserUpdated={setUser}
            onRequireAuth={() => openAuth('login')}
          />
        )}

        {view === 'live' && <LiveCasinoLounge />}

        {view === 'history' && user && token && <PlayerHistoryView user={user} token={token} />}

        {view === 'admin' && user?.role === 'admin' && token && (
          <AdminDashboard token={token} currentAdmin={user} onAdminBalanceSync={setUser} />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="bg-white border-t border-[#DED9CE] mt-12">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-extrabold text-[#334155]">
          <div className="flex items-center gap-2 text-[#0B0F19]">
            <ShieldCheck className="w-4 h-4 text-[#0F5132]" />
            <span>Salon Impérial Casino · Cryptage AES-256-GCM · Solde initial 0 millime</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => setView('poker')} className="hover:text-[#0B0F19]">
              Poker
            </button>
            <button type="button" onClick={() => setView('blackjack')} className="hover:text-[#0B0F19]">
              Blackjack
            </button>
            <button type="button" onClick={() => setView('roulette')} className="hover:text-[#0B0F19]">
              Roulette
            </button>
            <button type="button" onClick={() => setView('slots')} className="hover:text-[#0B0F19]">
              Machines 777
            </button>
            <a
              href="https://mybet216.com/live-casino"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#0B0F19]"
            >
              MyBet216 Live
            </a>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialMode={authMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
