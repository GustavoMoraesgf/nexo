import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  AtSign,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { ApiError } from '../lib/api';
import { IOS_SHEET_SPRING } from '../components/motionConfig';
import { AUTH_PROFILE_COLORS, normalizeUsername } from '../shared/backend/auth';
import { useAppStore } from '../stores/useAppStore';

type AuthScreenMode = 'login' | 'create' | 'setup';

export function AuthProfilesPage() {
  const {
    needsAdminSetup,
    clientIp,
    clientDevice,
    isDark,
    setTheme,
    loginProfile,
    bootstrapAdmin,
    registerProfile,
    pushToast,
  } = useAppStore();

  const [mode, setMode] = useState<AuthScreenMode>('login');

  // Standard Login state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);

  // First-run Admin Setup state (only available when needsAdminSetup === true)
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Self-service create profile state
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [newBio, setNewBio] = useState('');
  const [newColor, setNewColor] = useState<string>(AUTH_PROFILE_COLORS[1]);
  const [newPassword, setNewPassword] = useState('');
  const [newConfirmPassword, setNewConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [disabledAccount, setDisabledAccount] = useState<{
    username: string;
    displayName: string;
    disabledAt: number | null;
    disabledReason: string | null;
  } | null>(null);

  const switchMode = (next: AuthScreenMode) => {
    setMode(next);
    setErrorMsg(null);
    setDisabledAccount(null);
    setShowPassword(false);
  };

  const handleDisplayNameChange = (val: string) => {
    setNewDisplayName(val);
    if (!usernameEdited) {
      setNewUsername(normalizeUsername(val));
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setDisabledAccount(null);

    const cleanedUser = normalizeUsername(loginUsername.replace(/^@+/, ''));
    if (cleanedUser.length < 2) {
      setErrorMsg('Informe um nome de usuário válido.');
      return;
    }
    if (!loginPassword) {
      setErrorMsg('Digite sua senha para entrar.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = await loginProfile({
        username: cleanedUser,
        password: loginPassword,
        rememberDevice,
      });
      pushToast({
        message: `Sessão iniciada como ${payload.user?.display_name || cleanedUser}.`,
        tone: 'success',
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NEEDS_SETUP' && needsAdminSetup) {
        setSetupPassword('');
        setSetupConfirm('');
        setMode('setup');
        setErrorMsg(null);
        return;
      }
      if (err instanceof ApiError && err.code === 'ACCOUNT_DISABLED') {
        const rawErr = (err.payload as { error?: { details?: Record<string, unknown> } } | undefined)?.error?.details;
        setDisabledAccount({
          username: String(rawErr?.username || cleanedUser),
          displayName: String(rawErr?.displayName || cleanedUser),
          disabledAt: typeof rawErr?.disabledAt === 'number' ? rawErr.disabledAt : null,
          disabledReason: typeof rawErr?.disabledReason === 'string' ? rawErr.disabledReason : null,
        });
        setErrorMsg(null);
        return;
      }
      setErrorMsg(err instanceof ApiError ? err.message : 'Usuário ou senha inválidos.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReactivateAccount = async () => {
    if (!disabledAccount || !loginPassword) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const payload = await loginProfile({
        username: disabledAccount.username,
        password: loginPassword,
        rememberDevice,
        reactivate: true,
      });
      setDisabledAccount(null);
      pushToast({
        message: `Conta reativada! Bem-vindo de volta, ${payload.user?.display_name || disabledAccount.displayName}.`,
        tone: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Não foi possível reativar a conta agora.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (setupPassword.length < 4) {
      setErrorMsg('Defina uma senha com pelo menos 4 caracteres.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = await bootstrapAdmin({
        password: setupPassword,
        rememberDevice,
      });
      pushToast({
        message: `Bem-vindo, ${payload.user?.display_name || 'Administrador'}! Senha inicial configurada.`,
        tone: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Não foi possível concluir a configuração.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = newDisplayName.trim();
    const cleanedUser = normalizeUsername(newUsername.replace(/^@+/, '') || trimmedName);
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
      <main className="w-full max-w-md mx-auto my-auto py-8">
        <motion.div
          key={`auth-card-${mode}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={IOS_SHEET_SPRING}
          className="rounded-[28px] liquid-glass p-6 sm:p-7 space-y-6 border border-[var(--border-hairline)] shadow-xl"
        >
          {/* Mode Switcher Tabs: Entrar / Criar novo perfil */}
          <div
            role="tablist"
            aria-label="Modo de acesso"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'login'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Entrar</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'create'}
              onClick={() => switchMode('create')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'create'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Criar novo perfil</span>
            </button>
          </div>

          {needsAdminSetup && mode !== 'setup' && (
            <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 p-3.5 flex items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-[var(--accent)] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Primeiro acesso de administração
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Defina a senha inicial do administrador para liberar o painel de controle.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchMode('setup')}
                className="px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-[11px] shrink-0"
              >
                Configurar
              </button>
            </div>
          )}

          {mode === 'login' && (
            <div className="space-y-5">
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">
                  Entrar na plataforma
                </h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Digite seu usuário e senha para acessar seus estudos, simulados, redações e metas individuais.
                </p>
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label htmlFor="login-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Usuário
                  </label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-username"
                      type="text"
                      required
                      autoFocus
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      placeholder="seu.usuario"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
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

                <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
                  />
                  <span className="space-y-0.5">
                    <span className="block font-medium text-[var(--text-primary)]">
                      Manter conectado neste dispositivo
                    </span>
                    <span className="block text-[11px] text-[var(--text-tertiary)]">
                      {clientDevice || 'Navegador'}
                      {clientIp ? ` · IP ${clientIp}` : ''} — continua conectado ao reabrir o site.
                    </span>
                  </span>
                </label>

                {disabledAccount && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-[var(--accent-soft)]/70 border border-[var(--accent)]/40 p-4 space-y-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-display font-bold text-sm text-[var(--text-primary)] flex items-center gap-1.5">
                        <RotateCcw className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span>Reativar conta de {disabledAccount.displayName}?</span>
                      </div>
                      <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                        Seu perfil <span className="font-mono">@{disabledAccount.username}</span> foi desativado
                        {disabledAccount.disabledAt
                          ? ` em ${new Intl.DateTimeFormat('pt-BR').format(new Date(disabledAccount.disabledAt))}`
                          : ''}
                        {disabledAccount.disabledReason ? ` (${disabledAccount.disabledReason})` : ''}. Seus estudos,
                        redações e simulados continuam salvos intactos.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleReactivateAccount()}
                        className="flex-1 py-2 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-95 disabled:opacity-60 min-h-[38px]"
                      >
                        {submitting ? 'Reativando...' : 'Reativar minha conta'}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setDisabledAccount(null)}
                        className="px-3.5 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--surface-2)] min-h-[38px]"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <div role="alert" className="rounded-xl bg-[var(--semantic-error)]/12 border border-[var(--semantic-error)]/40 px-3.5 py-2.5 text-xs text-[var(--semantic-error)] font-medium">
                    {errorMsg}
                  </div>
                )}

                {!disabledAccount && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity min-h-[44px]"
                  >
                    <span>{submitting ? 'Entrando...' : 'Entrar'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </form>

              <div className="pt-2 border-t border-[var(--border-hairline)]/60 text-center text-xs text-[var(--text-secondary)]">
                Ainda não tem conta?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('create')}
                  className="font-semibold text-[var(--accent)] hover:underline"
                >
                  Criar novo perfil
                </button>
              </div>
            </div>
          )}

          {mode === 'setup' && (
            <div className="space-y-5">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                  <KeyRound className="w-3.5 h-3.5" /> Configuração inicial
                </div>
                <h1 className="text-xl font-display font-bold tracking-tight">
                  Definir senha do administrador
                </h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Este passo ocorre apenas uma vez para proteger o perfil administrador da plataforma.
                </p>
              </div>

              <form onSubmit={handleSetupSubmit} className="space-y-4">
                <div>
                  <label htmlFor="setup-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Nova senha de administrador
                  </label>
                  <div className="relative">
                    <input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      autoComplete="new-password"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="Mínimo 4 caracteres"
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

                <div>
                  <label htmlFor="setup-confirm" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Confirmar senha
                  </label>
                  <input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="Repita a senha"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
                  />
                </div>

                {errorMsg && (
                  <div role="alert" className="rounded-xl bg-[var(--semantic-error)]/12 border border-[var(--semantic-error)]/40 px-3.5 py-2.5 text-xs text-[var(--semantic-error)] font-medium">
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="px-4 py-2.5 rounded-full border border-[var(--border-hairline)] text-xs font-semibold hover:bg-[var(--surface-2)]"
                  >
                    Voltar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity min-h-[42px]"
                  >
                    <span>{submitting ? 'Salvando...' : 'Salvar e entrar'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          )}

          {mode === 'create' && (
            <div className="space-y-5">
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">
                  Criar novo perfil
                </h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Crie sua conta para ter cronograma, redações, simulados e histórico 100% separados dos demais usuários.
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
                      placeholder="Ex.: Ana Luísa"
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
                        placeholder="ana.luisa"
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
                          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-transform ${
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
                      Manter conectado neste dispositivo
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
                  className="w-full py-2.5 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity min-h-[44px]"
                >
                  <span>{submitting ? 'Criando perfil...' : 'Criar perfil e entrar'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="pt-2 border-t border-[var(--border-hairline)]/60 text-center text-xs text-[var(--text-secondary)]">
                Já tem um perfil cadastrado?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-[var(--accent)] hover:underline"
                >
                  Fazer login
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </main>

      {/* Footer note */}
      <footer className="w-full max-w-5xl mx-auto text-center text-[11px] text-[var(--text-tertiary)]">
        Nexo · Cada perfil armazena seus estudos em ambiente isolado.
      </footer>
    </div>
  );
}
