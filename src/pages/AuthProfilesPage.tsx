import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
} from 'lucide-react';
import { ApiError } from '../lib/api';
import { TactileBackButton } from '../components/MotionPrimitives';
import { IOS_ICON_SPRING, IOS_SHEET_SPRING } from '../components/motionConfig';
import { AUTH_PROFILE_COLORS, normalizeUsername } from '../shared/backend/auth';
import { useAppStore } from '../stores/useAppStore';
import type { UserProfilePublic } from '../shared/types';

type AuthScreenMode = 'select' | 'unlock' | 'create';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'N';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatLastAccess(ts: number | null): string {
  if (!ts) return 'Nunca acessado';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return 'Acesso recente';
  }
}

export function AuthProfilesPage() {
  const {
    profiles,
    clientIp,
    clientDevice,
    isDark,
    setTheme,
    loginProfile,
    bootstrapAdmin,
    registerProfile,
    pushToast,
  } = useAppStore();

  const [mode, setMode] = useState<AuthScreenMode>('select');
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(null);

  // Unlock / Bootstrap state
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Self-service create profile state
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [newBio, setNewBio] = useState('');
  const [newColor, setNewColor] = useState<string>(AUTH_PROFILE_COLORS[1]);
  const [newPassword, setNewPassword] = useState('');
  const [newConfirmPassword, setNewConfirmPassword] = useState('');

  const selectedProfile: UserProfilePublic | null = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? null,
    [profiles, selectedProfileId]
  );

  useEffect(() => {
    if (mode === 'unlock' && selectedProfileId !== null && !selectedProfile) {
      setMode('select');
      setSelectedProfileId(null);
    }
  }, [mode, selectedProfileId, selectedProfile]);

  const openProfile = (profile: UserProfilePublic) => {
    setSelectedProfileId(profile.id);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setRememberDevice(true);
    setErrorMsg(null);
    setMode('unlock');
  };

  const openCreateMode = () => {
    setNewDisplayName('');
    setNewUsername('');
    setUsernameEdited(false);
    setNewBio('');
    setNewColor(AUTH_PROFILE_COLORS[1]);
    setNewPassword('');
    setNewConfirmPassword('');
    setShowPassword(false);
    setRememberDevice(true);
    setErrorMsg(null);
    setMode('create');
  };

  const handleDisplayNameChange = (val: string) => {
    setNewDisplayName(val);
    if (!usernameEdited) {
      setNewUsername(normalizeUsername(val));
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfile) return;
    setErrorMsg(null);

    if (selectedProfile.needs_setup) {
      if (password.length < 4) {
        setErrorMsg('Defina uma senha com pelo menos 4 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('As senhas digitadas não coincidem.');
        return;
      }
      setSubmitting(true);
      try {
        await bootstrapAdmin({
          profileId: selectedProfile.id,
          password,
          rememberDevice,
        });
        pushToast({
          message: `Bem-vindo, ${selectedProfile.display_name}! Senha de administrador configurada.`,
          tone: 'success',
        });
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : 'Não foi possível concluir a configuração.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setErrorMsg('Digite sua senha para entrar.');
      return;
    }

    setSubmitting(true);
    try {
      await loginProfile({
        profileId: selectedProfile.id,
        password,
        rememberDevice,
      });
      pushToast({
        message: `Sessão iniciada como ${selectedProfile.display_name}.`,
        tone: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Senha inválida ou erro ao conectar.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedName = newDisplayName.trim();
    const cleanedUser = normalizeUsername(newUsername || trimmedName);
    if (trimmedName.length < 2) {
      setErrorMsg('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    if (cleanedUser.length < 2) {
      setErrorMsg('Escolha um usuário de login válido (letras ou números).');
      return;
    }
    if (newPassword.length < 4) {
      setErrorMsg('A senha deve ter pelo menos 4 caracteres.');
      return;
    }
    if (newPassword !== newConfirmPassword) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerProfile({
        displayName: trimmedName,
        username: cleanedUser,
        password: newPassword,
        avatarColor: newColor,
        bio: newBio.trim() || null,
        rememberDevice,
      });
      pushToast({
        message: `Perfil "${res.user?.display_name || trimmedName}" criado com ambiente próprio!`,
        tone: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Erro ao criar novo perfil.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen text-[var(--text-primary)] flex flex-col justify-between px-4 py-6 sm:px-8">
      {/* Top Bar */}
      <header className="w-full max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center font-display font-bold text-lg shadow-lg">
            N
          </div>
          <div>
            <div className="text-base font-display font-bold tracking-tight leading-tight">Nexo</div>
            <div className="text-xs text-[var(--text-tertiary)]">Plataforma individual de estudos</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {(clientDevice || clientIp) && (
            <div className="hidden sm:flex items-center gap-2 text-xs text-[var(--text-secondary)] px-3 py-1.5 rounded-full liquid-glass">
              <Laptop className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>
                {clientDevice || 'Navegador'}
                {clientIp ? ` · IP ${clientIp}` : ''}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-5xl mx-auto my-auto py-8">
        {mode === 'select' && (
          <motion.div
            key="auth-select"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={IOS_SHEET_SPRING}
            className="space-y-8"
          >
            <div className="text-center max-w-xl mx-auto space-y-2">
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight">
                Quem vai estudar agora?
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                Cada perfil possui seu próprio painel, cronograma semanal, simulados, redações, revisões e metas totalmente isolados.
              </p>
            </div>

            {/* Create New Profile Card (First visible option at the top) */}
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.005 }}
              whileTap={{ scale: 0.99 }}
              transition={IOS_ICON_SPRING}
              onClick={openCreateMode}
              className="w-full group text-left rounded-[22px] border border-dashed border-[var(--border-hairline)] hover:border-[var(--accent)] bg-[var(--surface-1)]/55 hover:bg-[var(--surface-2)]/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <UserPlus className="w-6 h-6" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h2 className="text-base sm:text-lg font-display font-semibold group-hover:text-[var(--accent)] transition-colors">
                    Criar novo perfil
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Crie uma conta própria com dados, simulados e cronograma separados dos demais usuários.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] shrink-0">
                Começar cadastro <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </motion.button>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {profiles.map((profile) => {
                const isAdmin = profile.role === 'admin';
                return (
                  <motion.button
                    key={profile.id}
                    type="button"
                    whileHover={{ y: -3, scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    transition={IOS_ICON_SPRING}
                    onClick={() => openProfile(profile)}
                    className="group text-left rounded-[22px] liquid-glass p-5 border border-[var(--border-hairline)] hover:border-[var(--accent)]/60 transition-colors flex flex-col justify-between gap-4 min-h-[164px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className="w-14 h-14 rounded-2xl flex items-center justify-center text-white font-display font-bold text-xl shadow-md shrink-0"
                        style={{ backgroundColor: profile.avatar_color || '#FF7A1F' }}
                      >
                        {getInitials(profile.display_name)}
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                        {isAdmin ? (
                          <>
                            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                            <span>Administrador</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                            <span>Perfil pessoal</span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-lg font-display font-semibold truncate group-hover:text-[var(--accent)] transition-colors">
                          {profile.display_name}
                        </h2>
                        <ArrowRight className="w-4 h-4 text-[var(--text-tertiary)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>
                      <div className="text-xs text-[var(--text-tertiary)] font-mono">@{profile.username}</div>
                      {profile.bio && (
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-1 pt-0.5">{profile.bio}</p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[var(--border-hairline)]/60 flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                      {profile.needs_setup ? (
                        <span className="text-[var(--accent)] font-semibold inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> Primeiro acesso · Definir senha
                        </span>
                      ) : (
                        <span>Último acesso: {formatLastAccess(profile.last_login_at)}</span>
                      )}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        )}

        {mode === 'unlock' && selectedProfile && (
          <motion.div
            key={`auth-unlock-${selectedProfile.id}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={IOS_SHEET_SPRING}
            className="max-w-md mx-auto rounded-[26px] liquid-glass p-6 sm:p-7 space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <TactileBackButton
                onClick={() => {
                  setMode('select');
                  setErrorMsg(null);
                }}
                label="Voltar aos perfis"
                ariaLabel="Voltar para seleção de perfis"
                variant="arrow"
                className="px-3 py-1.5 text-xs font-medium bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
              />
              {selectedProfile.role === 'admin' && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]">
                  <ShieldCheck className="w-4 h-4" /> Administrador
                </span>
              )}
            </div>

            <div className="flex items-center gap-4 pt-1">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl shadow-md shrink-0"
                style={{ backgroundColor: selectedProfile.avatar_color || '#FF7A1F' }}
              >
                {getInitials(selectedProfile.display_name)}
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-display font-bold truncate">{selectedProfile.display_name}</h1>
                <div className="text-xs text-[var(--text-tertiary)] font-mono">@{selectedProfile.username}</div>
                {selectedProfile.bio && (
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">{selectedProfile.bio}</p>
                )}
              </div>
            </div>

            {selectedProfile.needs_setup && (
              <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 p-3.5 text-xs space-y-1">
                <div className="font-semibold text-[var(--accent)] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" /> Configuração inicial de senha
                </div>
                <p className="text-[var(--text-secondary)]">
                  Defina a senha de administrador deste perfil. Ela será necessária para entrar e gerenciar os outros usuários.
                </p>
              </div>
            )}

            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div>
                <label htmlFor="auth-unlock-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {selectedProfile.needs_setup ? 'Nova senha de administrador' : 'Senha do perfil'}
                </label>
                <div className="relative">
                  <input
                    id="auth-unlock-password"
                    type={showPassword ? 'text' : 'password'}
                    autoFocus
                    autoComplete={selectedProfile.needs_setup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={selectedProfile.needs_setup ? 'Mínimo 4 caracteres' : 'Digite sua senha'}
                    className="w-full pl-3.5 pr-11 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {selectedProfile.needs_setup && (
                <div>
                  <label htmlFor="auth-unlock-confirm" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Confirmar senha
                  </label>
                  <input
                    id="auth-unlock-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
                />
                <span className="space-y-0.5">
                  <span className="block font-medium text-[var(--text-primary)]">
                    Manter conectado neste dispositivo (registrar navegador e IP)
                  </span>
                  <span className="block text-[11px] text-[var(--text-tertiary)]">
                    {clientDevice || 'Navegador'}
                    {clientIp ? ` · IP ${clientIp}` : ''} — evita pedir login ao reabrir o site.
                  </span>
                </span>
              </label>

              {errorMsg && (
                <div role="alert" className="rounded-xl bg-[var(--semantic-error)]/12 border border-[var(--semantic-error)]/40 px-3.5 py-2.5 text-xs text-[var(--semantic-error)] font-medium">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity min-h-[42px]"
              >
                {submitting
                  ? 'Conectando...'
                  : selectedProfile.needs_setup
                    ? 'Salvar senha e entrar'
                    : 'Entrar no perfil'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}

        {mode === 'create' && (
          <motion.div
            key="auth-create"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={IOS_SHEET_SPRING}
            className="max-w-lg mx-auto rounded-[26px] liquid-glass p-6 sm:p-7 space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <TactileBackButton
                onClick={() => {
                  setMode('select');
                  setErrorMsg(null);
                }}
                label="Voltar aos perfis"
                ariaLabel="Voltar para seleção de perfis"
                variant="arrow"
                className="px-3 py-1.5 text-xs font-medium bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
              />
              <span className="text-xs text-[var(--text-tertiary)]">Ambiente 100% individual</span>
            </div>

            <div>
              <h1 className="text-xl font-display font-bold">Criar novo perfil de estudos</h1>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Seus dados, redações, simulados e cronograma ficarão salvos separadamente neste perfil.
              </p>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-display-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Nome de exibição
                  </label>
                  <input
                    id="reg-display-name"
                    type="text"
                    required
                    autoFocus
                    maxLength={40}
                    value={newDisplayName}
                    onChange={(e) => handleDisplayNameChange(e.target.value)}
                    placeholder="Ex.: Maria Clara"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Usuário de login
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-tertiary)] font-mono">@</span>
                    <input
                      id="reg-username"
                      type="text"
                      required
                      maxLength={32}
                      value={newUsername}
                      onChange={(e) => {
                        setUsernameEdited(true);
                        setNewUsername(e.target.value);
                      }}
                      placeholder="maria.clara"
                      className="w-full pl-7 pr-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="reg-bio" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Objetivo / foco (opcional)
                </label>
                <input
                  id="reg-bio"
                  type="text"
                  maxLength={120}
                  value={newBio}
                  onChange={(e) => setNewBio(e.target.value)}
                  placeholder="Ex.: Medicina ENEM 2026"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-2">Cor do perfil</span>
                <div className="flex flex-wrap gap-2">
                  {AUTH_PROFILE_COLORS.map((hex) => {
                    const selected = newColor === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Selecionar cor ${hex}`}
                        aria-pressed={selected}
                        onClick={() => setNewColor(hex)}
                        className={`w-9 h-9 rounded-xl flex items-center justify-center transition-transform ${
                          selected ? 'scale-110 ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-1)]' : 'opacity-85 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: hex }}
                      >
                        {selected && <Check className="w-4 h-4 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Senha
                  </label>
                  <div className="relative">
                    <input
                      id="reg-pass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Mínimo 4 caracteres"
                      className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="reg-confirm" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Confirmar senha
                  </label>
                  <input
                    id="reg-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={newConfirmPassword}
                    onChange={(e) => setNewConfirmPassword(e.target.value)}
                    placeholder="Repita a senha"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
                />
                <span className="space-y-0.5">
                  <span className="block font-medium text-[var(--text-primary)]">
                    Manter conectado neste dispositivo (registrar navegador e IP)
                  </span>
                  <span className="block text-[11px] text-[var(--text-tertiary)]">
                    {clientDevice || 'Navegador'}
                    {clientIp ? ` · IP ${clientIp}` : ''}
                  </span>
                </span>
              </label>

              {errorMsg && (
                <div role="alert" className="rounded-xl bg-[var(--semantic-error)]/12 border border-[var(--semantic-error)]/40 px-3.5 py-2.5 text-xs text-[var(--semantic-error)] font-medium">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity min-h-[42px]"
              >
                {submitting ? 'Criando perfil...' : 'Criar perfil e entrar'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </main>

      {/* Footer note */}
      <footer className="w-full max-w-5xl mx-auto text-center text-[11px] text-[var(--text-tertiary)]">
        Nexo · Cada perfil armazena seus estudos em base isolada.
      </footer>
    </div>
  );
}
