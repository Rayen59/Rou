import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { User } from '../types/casino';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: User, token: string) => void;
}

export function AuthModal({ open, initialMode = 'login', onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/register', {
          method: 'POST',
          body: { email, username, password },
        });
        onAuthenticated(res.user, res.token);
      } else {
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        onAuthenticated(res.user, res.token);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0F19]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#D8D3C8] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#E7E3DA] bg-[#FAF8F4]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0F5132]" />
            <h2 className="font-display text-lg font-extrabold text-[#0B0F19]">
              {mode === 'login' ? 'Connexion Sécurisée' : 'Créer un Compte Joueur'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-[#0B0F19] hover:bg-[#ECE8DF] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1EEE7] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 px-3 rounded-lg text-sm font-extrabold transition-colors whitespace-nowrap ${
                mode === 'login' ? 'bg-white text-[#0B0F19] shadow-sm' : 'text-[#475569] hover:text-[#0B0F19]'
              }`}
            >
              Se connecter
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 px-3 rounded-lg text-sm font-extrabold transition-colors whitespace-nowrap ${
                mode === 'register' ? 'bg-white text-[#0B0F19] shadow-sm' : 'text-[#475569] hover:text-[#0B0F19]'
              }`}
            >
              Nouveau compte
            </button>
          </div>

          {mode === 'register' && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E2DED5] text-xs font-bold text-[#0B0F19] leading-relaxed">
              Tout nouveau compte démarre avec un solde vérifié de <span className="font-mono font-extrabold text-[#0F5132]">0 millime (0,000 TND)</span>. L’administrateur peut créditer votre compte en Dinars en temps réel.
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm font-bold text-red-900">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-extrabold uppercase tracking-wide text-[#0B0F19] mb-1.5">
                Adresse Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nom@exemple.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CFCAC0] bg-white text-[#0B0F19] font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wide text-[#0B0F19] mb-1.5">
                  Nom du joueur (Pseudo)
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ex: Youssef Tunis"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CFCAC0] bg-white text-[#0B0F19] font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-extrabold uppercase tracking-wide text-[#0B0F19] mb-1.5">
                Mot de passe
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CFCAC0] bg-white text-[#0B0F19] font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {mode === 'login' ? <Lock className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              <span>{loading ? 'Chiffrement en cours...' : mode === 'login' ? 'Accéder au Salon' : 'Créer mon Compte (0 millime)'}</span>
            </button>
          </form>

          <p className="text-[11px] font-bold text-[#334155] text-center">
            Hachage scrypt · Coffre-fort AES-256-GCM · Jetons HMAC-SHA256
          </p>
        </div>
      </div>
    </div>
  );
}
