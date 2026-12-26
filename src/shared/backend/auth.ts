import { sha256Hex } from './sha256.ts';
import type { DbLike } from './types.ts';
import type {
  AdminUserWorkspaceStats,
  AuthAuthenticatedUser,
  AuthSessionInfo,
  UserProfilePublic,
  UserRole,
} from '../types.ts';

export const AUTH_COOKIE_NAME = 'nexo_session';
export const REMEMBER_DEVICE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const SHORT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const AUTH_PROFILE_COLORS = [
  '#FF7A1F',
  '#0EA5E9',
  '#10B981',
  '#8B5CF6',
  '#EC4899',
  '#EAB308',
  '#EF4444',
  '#14B8A6',
] as const;

export interface AuthCryptoAdapter {
  hashPassword(password: string): Promise<string>;
  verifyPassword(password: string, storedHash: string): Promise<boolean>;
  randomTokenHex(byteLength?: number): string;
  encryptSecret(plaintext: string): Promise<string | null>;
  decryptSecret(ciphertext: string): Promise<string | null>;
}

export interface AuthUserRow {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  avatar_color: string;
  avatar_url?: string | null;
  bio: string | null;
  db_key: string;
  password_hash: string | null;
  encrypted_secret: string | null;
  last_login_at: number | null;
  last_ip: string | null;
  last_device: string | null;
  access_count?: number;
  desktop_access_count?: number;
  mobile_access_count?: number;
  total_site_time_sec?: number;
  onboarding_seen_at?: number | null;
  last_seen_at?: number | null;
  last_device_type?: 'desktop' | 'mobile' | null;
  is_demo?: number;
  disabled_at?: number | null;
  disabled_reason?: string | null;
  disabled_by_user_id?: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface AuthSessionRow {
  id: number;
  user_id: number;
  token_hash: string;
  ip_address: string;
  device_label: string;
  device_type?: 'desktop' | 'mobile';
  user_agent: string | null;
  remember_device: number;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
  is_ghost?: number;
  ghost_admin_id?: number | null;
}

export interface ResolvedAuthSession {
  user: AuthUserRow;
  session: AuthSessionRow;
}

export function normalizeUsername(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '');
  return cleaned.slice(0, 32);
}

export function parseDeviceType(userAgent: string | null | undefined): 'desktop' | 'mobile' {
  const ua = String(userAgent || '').trim();
  if (!ua) return 'desktop';
  if (/mobile|android|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

export function sanitizeAvatarDataUrl(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 900_000) {
    throw new Error('A imagem do perfil está muito grande. Escolha uma foto menor.');
  }
  if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new Error('Formato de imagem inválido. Utilize PNG, JPG, WEBP ou GIF.');
  }
  return trimmed;
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  const ua = String(userAgent || '').trim();
  if (!ua) return 'Navegador';

  let osLabel = 'Dispositivo';
  if (/iphone/i.test(ua)) osLabel = 'iPhone';
  else if (/ipad/i.test(ua)) osLabel = 'iPad';
  else if (/android/i.test(ua)) osLabel = 'Android';
  else if (/windows/i.test(ua)) osLabel = 'Windows';
  else if (/macintosh|mac os x/i.test(ua)) osLabel = 'macOS';
  else if (/cros/i.test(ua)) osLabel = 'ChromeOS';
  else if (/linux/i.test(ua)) osLabel = 'Linux';

  let browserLabel = 'Navegador';
  if (/edg\//i.test(ua)) browserLabel = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browserLabel = 'Opera';
  else if (/firefox|fxios/i.test(ua)) browserLabel = 'Firefox';
  else if (/chrome|crios/i.test(ua) && !/edg\//i.test(ua)) browserLabel = 'Chrome';
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browserLabel = 'Safari';

  return `${browserLabel} · ${osLabel}`;
}

export function normalizeIpAddress(rawIp: string | null | undefined): string {
  const trimmed = String(rawIp || '').split(',')[0]?.trim() || '';
  if (!trimmed) return 'local';
  const unmapped = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  if (unmapped === '::1') return '127.0.0.1';
  return unmapped.slice(0, 64);
}

export function hashSessionToken(rawToken: string): string {
  return sha256Hex(`nexo-session-v1:${rawToken}`);
}

export function initAuthSchema(authDb: DbLike): void {
  authDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      avatar_color TEXT NOT NULL DEFAULT '#FF7A1F',
      bio TEXT,
      db_key TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      encrypted_secret TEXT,
      last_login_at INTEGER,
      last_ip TEXT,
      last_device TEXT,
      deleted_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      ip_address TEXT NOT NULL DEFAULT 'local',
      device_label TEXT NOT NULL DEFAULT 'Navegador',
      user_agent TEXT,
      remember_device INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_token_hash ON auth_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);

    CREATE TABLE IF NOT EXISTS user_feedbacks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'melhoria',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      page_context TEXT,
      rating INTEGER,
      status TEXT NOT NULL DEFAULT 'novo',
      admin_reply TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_user_feedbacks_user ON user_feedbacks(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_feedbacks_status ON user_feedbacks(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS feedback_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      feedback_id INTEGER NOT NULL REFERENCES user_feedbacks(id) ON DELETE CASCADE,
      author_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_role TEXT NOT NULL DEFAULT 'admin',
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_comments_feedback ON feedback_comments(feedback_id, created_at ASC, id ASC);

    CREATE TABLE IF NOT EXISTS feedback_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      feedback_id INTEGER NOT NULL REFERENCES user_feedbacks(id) ON DELETE CASCADE,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      comment_id INTEGER REFERENCES feedback_comments(id) ON DELETE CASCADE,
      preview_text TEXT,
      read_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_notifications_recipient ON feedback_notifications(recipient_user_id, read_at, created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_feedback_notifications_feedback ON feedback_notifications(feedback_id);

    CREATE TABLE IF NOT EXISTS app_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      version_label TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      highlights_json TEXT NOT NULL DEFAULT '[]',
      category TEXT NOT NULL DEFAULT 'recurso',
      display_mode TEXT NOT NULL DEFAULT 'full',
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      published_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_app_updates_published ON app_updates(published_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS user_seen_updates (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      update_id INTEGER NOT NULL REFERENCES app_updates(id) ON DELETE CASCADE,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, update_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_seen_updates_user ON user_seen_updates(user_id);

    CREATE TABLE IF NOT EXISTS app_surveys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT,
      question_type TEXT NOT NULL DEFAULT 'single_choice',
      options_json TEXT NOT NULL DEFAULT '[]',
      allow_custom_text INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      published_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_app_surveys_active ON app_surveys(active DESC, published_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS app_survey_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      survey_id INTEGER NOT NULL REFERENCES app_surveys(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      selected_options_json TEXT NOT NULL DEFAULT '[]',
      text_answer TEXT,
      dismissed INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(survey_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_app_survey_responses_survey ON app_survey_responses(survey_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_app_survey_responses_user ON app_survey_responses(user_id);

    CREATE TABLE IF NOT EXISTS countdown_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      preset_key TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      title TEXT NOT NULL,
      default_date TEXT,
      color TEXT NOT NULL DEFAULT '#FF7A1F',
      pinned_default INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      sync_to_users INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_countdown_presets_order ON countdown_presets(deleted_at, position ASC, id ASC);

    CREATE TABLE IF NOT EXISTS countdown_preset_seed_history (
      preset_key TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monthly_recaps (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      json TEXT NOT NULL,
      generated_at INTEGER NOT NULL,
      seen_at INTEGER,
      completed_at INTEGER,
      PRIMARY KEY (user_id, month)
    );
    CREATE INDEX IF NOT EXISTS idx_monthly_recaps_user ON monthly_recaps(user_id, month DESC);

    CREATE TABLE IF NOT EXISTS recap_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_presence_daily (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_iso TEXT NOT NULL,
      open_count INTEGER NOT NULL DEFAULT 0,
      desktop_open_count INTEGER NOT NULL DEFAULT 0,
      mobile_open_count INTEGER NOT NULL DEFAULT 0,
      site_time_sec INTEGER NOT NULL DEFAULT 0,
      desktop_time_sec INTEGER NOT NULL DEFAULT 0,
      mobile_time_sec INTEGER NOT NULL DEFAULT 0,
      last_seen_at INTEGER,
      PRIMARY KEY (user_id, date_iso)
    );
    CREATE INDEX IF NOT EXISTS idx_user_presence_daily_date ON user_presence_daily(date_iso);

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      details TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs(created_at DESC, id DESC);
  `);

  const usersCols = authDb.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const userColSet = new Set(usersCols.map((c) => c.name));
  if (!userColSet.has('avatar_url')) {
    authDb.exec('ALTER TABLE users ADD COLUMN avatar_url TEXT');
  }
  if (!userColSet.has('access_count')) {
    authDb.exec('ALTER TABLE users ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('desktop_access_count')) {
    authDb.exec('ALTER TABLE users ADD COLUMN desktop_access_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('mobile_access_count')) {
    authDb.exec('ALTER TABLE users ADD COLUMN mobile_access_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('last_seen_at')) {
    authDb.exec('ALTER TABLE users ADD COLUMN last_seen_at INTEGER');
  }
  if (!userColSet.has('last_device_type')) {
    authDb.exec('ALTER TABLE users ADD COLUMN last_device_type TEXT');
  }
  if (!userColSet.has('total_site_time_sec')) {
    authDb.exec('ALTER TABLE users ADD COLUMN total_site_time_sec INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('onboarding_seen_at')) {
    authDb.exec('ALTER TABLE users ADD COLUMN onboarding_seen_at INTEGER');
    authDb.exec('UPDATE users SET onboarding_seen_at = last_login_at WHERE onboarding_seen_at IS NULL AND last_login_at IS NOT NULL');
  }
  if (!userColSet.has('is_demo')) {
    authDb.exec('ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('disabled_at')) {
    authDb.exec('ALTER TABLE users ADD COLUMN disabled_at INTEGER');
  }
  if (!userColSet.has('disabled_reason')) {
    authDb.exec('ALTER TABLE users ADD COLUMN disabled_reason TEXT');
  }
  if (!userColSet.has('disabled_by_user_id')) {
    authDb.exec('ALTER TABLE users ADD COLUMN disabled_by_user_id INTEGER');
  }

  const sessionCols = authDb.prepare('PRAGMA table_info(auth_sessions)').all() as Array<{ name: string }>;
  const sessionColSet = new Set(sessionCols.map((c) => c.name));
  if (!sessionColSet.has('device_type')) {
    authDb.exec("ALTER TABLE auth_sessions ADD COLUMN device_type TEXT NOT NULL DEFAULT 'desktop'");
  }
  if (!sessionColSet.has('is_ghost')) {
    authDb.exec('ALTER TABLE auth_sessions ADD COLUMN is_ghost INTEGER NOT NULL DEFAULT 0');
  }
  if (!sessionColSet.has('ghost_admin_id')) {
    authDb.exec('ALTER TABLE auth_sessions ADD COLUMN ghost_admin_id INTEGER');
  }

  const appUpdatesCols = authDb.prepare('PRAGMA table_info(app_updates)').all() as Array<{ name: string }>;
  if (!appUpdatesCols.some((c) => c.name === 'display_mode')) {
    authDb.exec("ALTER TABLE app_updates ADD COLUMN display_mode TEXT NOT NULL DEFAULT 'full'");
  }

  ensureAuthSeed(authDb);
  ensureUpdatesSeed(authDb);
  ensureCountdownPresetsSeed(authDb);

  // Idempotent backfill: preserve legacy user_feedbacks.admin_reply inside feedback_comments
  const legacyReplies = authDb
    .prepare(
      `SELECT f.id, f.user_id, f.admin_reply, f.updated_at, f.created_at
       FROM user_feedbacks f
       WHERE f.admin_reply IS NOT NULL
         AND TRIM(f.admin_reply) != ''
         AND NOT EXISTS (
           SELECT 1 FROM feedback_comments fc WHERE fc.feedback_id = f.id
         )`
    )
    .all() as Array<{
    id: number;
    user_id: number;
    admin_reply: string;
    updated_at: number | null;
    created_at: number;
  }>;

  if (legacyReplies.length > 0) {
    const primaryAdmin = authDb
      .prepare("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL ORDER BY id ASC LIMIT 1")
      .get() as { id: number } | undefined;
    const insertBackfill = authDb.prepare(
      `INSERT INTO feedback_comments (feedback_id, author_user_id, author_role, body, created_at)
       VALUES (?, ?, 'admin', ?, ?)`
    );
    for (const row of legacyReplies) {
      const authorId = primaryAdmin?.id ?? row.user_id;
      insertBackfill.run(row.id, authorId, row.admin_reply.trim(), row.updated_at ?? row.created_at);
    }
  }
}

export function ensureUpdatesSeed(authDb: DbLike): void {
  authDb.exec(`
    CREATE TABLE IF NOT EXISTS app_update_seed_history (
      slug TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const baseNow = Date.now();
  const seeds = [
    {
      slug: '2026-12-fuvest-tempo-ranking-guia',
      version_label: 'Novidade · Grande Atualização',
      title: 'FUVEST Completa, Cronograma por Tempo, Ranking com Gamificação e Guia do Sistema',
      summary:
        'O Nexo agora oferece suporte completo à FUVEST (1ª e 2ª fases + redação), um novo Cronograma por Tempo sem horários fixos, Ranking integrado com XP/Nível/Conquistas e a central Como Funciona.',
      highlights: [
        'Banca FUVEST (USP): suporte em Provas Anteriores, Simulados, Edital e Redação com critérios ponderados oficiais e cálculo de nota final.',
        'Cronograma por Tempo: organize seu dia por blocos de 1º Tempo, 2º Tempo, Intervalo e duração flexível (1h, 2h, 3h...) sem depender de relógio fixo.',
        'Ranking Renovado: Classificação Geral focada no Top 5 (expansível para todos), Comparativo Visual ampliado para Top 10 e integração completa com Nível, XP e Conquistas.',
        'Nova página Como Funciona: guia interativo explicando todos os módulos, algoritmos de revisão espaçada e fluxo completo da plataforma.',
      ],
      category: 'recurso',
      published_at: baseNow + 3_000,
    },
    {
      slug: '2026-12-frentes-edital-cronograma',
      version_label: 'Novidade · Frentes',
      title: 'Nova Seção de Frentes Integrada ao Edital e Cronograma',
      summary:
        'Organize seus estudos em Frente A, Frente B, Frente C e quantas frentes desejar por matéria — criando manualmente com tópicos do edital ou gerando divisões inteligentes pelo sistema.',
      highlights: [
        'Nova aba Frentes: cadastre frentes personalizadas por matéria com professor, material, meta semanal e tópicos direto do edital ENEM, UniRV e UFG.',
        'Assistente de Sugestão do Sistema: escolha o edital, as matérias e quantas frentes deseja por disciplina para dividir os assuntos automaticamente com prévia editável.',
        'Acompanhe a evolução de cada frente (Pendente, Estudando, Em revisão e Dominado) e o tempo já planejado na sua grade.',
        'Integração direta no Cronograma Semanal: selecione o tipo de bloco Frentes ao encaixar um horário para vincular a matéria e a frente desejada.',
      ],
      category: 'recurso',
      published_at: baseNow + 2_000,
    },
    {
      slug: '2026-12-cronograma-enem2027-perfil',
      version_label: 'Atualização anterior',
      title: 'Cronograma Turbinado, ENEM 2027 e Foto de Perfil',
      summary:
        'Novos atalhos de produtividade na tabela do cronograma, contagem regressiva atualizada para o ENEM 2027 e perfis com foto e resumo público no Ranking.',
      highlights: [
        'Cronograma Semanal: botão para limpar toda a tabela com confirmação APAGAR DADOS e lixeira por faixa de horário para remover de todas as tabelas.',
        'Blocos de várias horas agora se repetem linha a linha na grade; clique com o botão direito para Copiar/Colar ou arraste pelo canto como no Excel.',
        'Contagem regressiva oficial atualizada para o ENEM 2027 (07 e 14 de novembro de 2027) para todos os estudantes.',
        'Upload de foto de perfil em Meu perfil e dispositivos, exibida no Ranking com cartão de resumo ao clicar em qualquer estudante.',
      ],
      category: 'melhoria',
      published_at: baseNow + 1_000,
    },
    {
      slug: '2026-12-revisao-conteudos',
      version_label: 'Atualização anterior',
      title: 'Revisão Espaçada de Conteúdos, Flashcards e Central de Novidades',
      summary:
        'Agora você conta com uma revisão espaçada inteligente dedicada a assuntos e listas de questões, além de melhorias em Flashcards, Feedbacks e privacidade de acesso.',
      highlights: [
        'Nova aba Revisão de Conteúdos: calcule revisões pelo número de acertos e erros da lista, sensação de domínio e incidência no edital ENEM, UniRV e UFG.',
        'Anexe listas de exercícios (PDF, imagem ou link) e visualize tudo em Prévia da Semana e Calendário mensal.',
        'Integração inteligente com o Cronograma Semanal: encaixe revisões automaticamente no dia em que você já estuda aquela matéria.',
        'Aba Revisões reorganizada como Flashcards para separar recordação ativa de cartões das revisões de assuntos.',
        'Central de Feedbacks para enviar ideias diretamente ao administrador e ícone de atualizações no topo da tela.',
      ],
      category: 'recurso',
      published_at: baseNow - 43_200_000,
    },
    {
      slug: '2026-12-cronograma-ranking-perfis',
      version_label: 'Melhoria anterior',
      title: 'Cronograma em Grade, Ranking Completo e Perfis Privados',
      summary:
        'Cronograma semanal estilo tabela personalizável, ranking por período (semana, mês, ano e histórico) e login privado sem exposição de perfis.',
      highlights: [
        'Cronograma Semanal em formato de tabela com horários flexíveis e blocos personalizados.',
        'Ranking comparativo com horas estudadas, quantidade de redações e evolução de notas.',
        'Login privado por usuário e senha com permanência inteligente por dispositivo.',
      ],
      category: 'melhoria',
      published_at: baseNow - 86_400_000,
    },
  ];

  // If DB already had updates before app_update_seed_history existed, mark legacy slugs as already seeded
  const existingUpdates = authDb.prepare('SELECT slug FROM app_updates').all() as Array<{ slug: string }>;
  const markLegacyStmt = authDb.prepare('INSERT OR IGNORE INTO app_update_seed_history (slug, applied_at) VALUES (?, ?)');
  for (const row of existingUpdates) {
    markLegacyStmt.run(row.slug, baseNow);
  }
  const existingCount = existingUpdates.length;
  if (existingCount > 0) {
    markLegacyStmt.run('2026-12-revisao-conteudos', baseNow);
    markLegacyStmt.run('2026-12-cronograma-ranking-perfis', baseNow);
  }

  const appliedRows = authDb.prepare('SELECT slug FROM app_update_seed_history').all() as Array<{ slug: string }>;
  const appliedSet = new Set(appliedRows.map((r) => r.slug));

  const stmt = authDb.prepare(
    `INSERT OR IGNORE INTO app_updates
      (slug, version_label, title, summary, highlights_json, category, display_mode, created_by_user_id, published_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'full', NULL, ?, ?)`
  );
  const recordSeedStmt = authDb.prepare(
    'INSERT OR IGNORE INTO app_update_seed_history (slug, applied_at) VALUES (?, ?)'
  );

  for (const s of seeds) {
    if (appliedSet.has(s.slug)) continue;
    stmt.run(
      s.slug,
      s.version_label,
      s.title,
      s.summary,
      JSON.stringify(s.highlights),
      s.category,
      s.published_at,
      s.published_at
    );
    recordSeedStmt.run(s.slug, baseNow);
  }
}

export function ensureCountdownPresetsSeed(authDb: DbLike): void {
  const now = Date.now();
  const defaults: Array<{
    preset_key: string;
    label: string;
    title: string;
    default_date: string | null;
    color: string;
    pinned_default: number;
    position: number;
    sync_to_users: number;
  }> = [
    {
      preset_key: 'enem-dia-1',
      label: 'ENEM — 1º dia',
      title: 'ENEM — 1º dia',
      default_date: '2027-11-07',
      color: '#8BC34A',
      pinned_default: 1,
      position: 0,
      sync_to_users: 1,
    },
    {
      preset_key: 'enem-dia-2',
      label: 'ENEM — 2º dia',
      title: 'ENEM — 2º dia',
      default_date: '2027-11-14',
      color: '#4DA3FF',
      pinned_default: 1,
      position: 1,
      sync_to_users: 1,
    },
    {
      preset_key: 'unirv-medicina',
      label: 'UNIRV Medicina',
      title: 'Prova UNIRV Medicina',
      default_date: null,
      color: '#FF7A1F',
      pinned_default: 1,
      position: 2,
      sync_to_users: 0,
    },
    {
      preset_key: 'ufg-vestibular',
      label: 'UFG Vestibular',
      title: 'Vestibular UFG',
      default_date: null,
      color: '#EC407A',
      pinned_default: 1,
      position: 3,
      sync_to_users: 0,
    },
    {
      preset_key: 'fuvest-2027-f1',
      label: 'FUVEST 2027 — 1ª Fase',
      title: 'FUVEST 2027 — 1ª Fase',
      default_date: '2026-11-01',
      color: '#F59E0B',
      pinned_default: 1,
      position: 4,
      sync_to_users: 0,
    },
    {
      preset_key: 'fuvest-2027-f2d1',
      label: 'FUVEST 2027 — 2ª Fase D1',
      title: 'FUVEST 2027 — 2ª Fase Dia 1',
      default_date: '2026-12-06',
      color: '#F59E0B',
      pinned_default: 1,
      position: 5,
      sync_to_users: 0,
    },
    {
      preset_key: 'fuvest-2027-f2d2',
      label: 'FUVEST 2027 — 2ª Fase D2',
      title: 'FUVEST 2027 — 2ª Fase Dia 2',
      default_date: '2026-12-07',
      color: '#F59E0B',
      pinned_default: 1,
      position: 6,
      sync_to_users: 0,
    },
    {
      preset_key: 'fuvest-2027-chamada1',
      label: 'FUVEST 2027 — 1ª Chamada',
      title: 'FUVEST 2027 — 1ª Chamada de Matrícula',
      default_date: '2027-01-26',
      color: '#F59E0B',
      pinned_default: 1,
      position: 7,
      sync_to_users: 0,
    },
    {
      preset_key: 'fuvest-2028-manual',
      label: 'FUVEST 2028 (data manual)',
      title: 'FUVEST 2028',
      default_date: null,
      color: '#F59E0B',
      pinned_default: 1,
      position: 8,
      sync_to_users: 0,
    },
    {
      preset_key: 'simulado-geral',
      label: 'Simulado Geral',
      title: 'Simulado Geral',
      default_date: null,
      color: '#A855F7',
      pinned_default: 1,
      position: 9,
      sync_to_users: 0,
    },
  ];

  const existingPresets = authDb.prepare('SELECT preset_key FROM countdown_presets').all() as Array<{
    preset_key: string;
  }>;
  const markSeeded = authDb.prepare(
    'INSERT OR IGNORE INTO countdown_preset_seed_history (preset_key, applied_at) VALUES (?, ?)'
  );
  for (const row of existingPresets) {
    markSeeded.run(row.preset_key, now);
  }

  const seededRows = authDb.prepare('SELECT preset_key FROM countdown_preset_seed_history').all() as Array<{
    preset_key: string;
  }>;
  const seededSet = new Set(seededRows.map((r) => r.preset_key));

  const insertPreset = authDb.prepare(
    `INSERT OR IGNORE INTO countdown_presets
      (preset_key, label, title, default_date, color, pinned_default, position, sync_to_users, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
  );

  for (const d of defaults) {
    if (seededSet.has(d.preset_key)) continue;
    insertPreset.run(
      d.preset_key,
      d.label,
      d.title,
      d.default_date,
      d.color,
      d.pinned_default,
      d.position,
      d.sync_to_users,
      now,
      now
    );
    markSeeded.run(d.preset_key, now);
  }
}

export function ensureAuthSeed(authDb: DbLike): void {
  const existingAdmin = authDb
    .prepare("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL LIMIT 1")
    .get() as { id: number } | undefined;

  if (existingAdmin) return;

  const now = Date.now();
  const existingMain = authDb
    .prepare("SELECT id FROM users WHERE db_key = 'main' LIMIT 1")
    .get() as { id: number } | undefined;

  if (existingMain) {
    authDb
      .prepare("UPDATE users SET role = 'admin', deleted_at = NULL, updated_at = ? WHERE id = ?")
      .run(now, existingMain.id);
    return;
  }

  let username = 'gustavo';
  const conflict = authDb.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username) as
    | { id: number }
    | undefined;
  if (conflict) {
    username = `gustavo.admin.${now.toString(36).slice(-4)}`;
  }

  authDb
    .prepare(
      `INSERT INTO users (username, display_name, role, avatar_color, bio, db_key, password_hash, encrypted_secret, created_at, updated_at)
       VALUES (?, 'Gustavo', 'admin', '#FF7A1F', 'Administrador da plataforma', 'main', NULL, NULL, ?, ?)`
    )
    .run(username, now, now);
}

export function buildUniqueDbKey(authDb: DbLike, username: string): string {
  const slug = normalizeUsername(username).replace(/[^a-z0-9]/g, '_').slice(0, 18) || 'perfil';
  for (let i = 0; i < 8; i++) {
    const rand = Math.random().toString(36).slice(2, 8);
    const candidate = `user_${slug}_${rand}`;
    const existing = authDb.prepare('SELECT id FROM users WHERE db_key = ?').get(candidate);
    if (!existing) return candidate;
  }
  return `user_${slug}_${Date.now().toString(36)}`;
}

export function toUserProfilePublic(row: AuthUserRow, hasAdminEnvPasscode = false): UserProfilePublic {
  const needsSetup = !row.password_hash && !(row.role === 'admin' && hasAdminEnvPasscode);
  const hasSeenOnboarding = row.onboarding_seen_at !== null && row.onboarding_seen_at !== undefined;
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    role: row.role,
    avatar_color: row.avatar_color,
    avatar_url: row.avatar_url ?? null,
    bio: row.bio,
    needs_setup: needsSetup,
    has_seen_onboarding: hasSeenOnboarding,
    last_login_at: row.last_login_at,
    created_at: row.created_at,
    is_demo: Number(row.is_demo ?? 0),
  };
}

export function toAuthenticatedUser(row: AuthUserRow, hasAdminEnvPasscode = false): AuthAuthenticatedUser {
  return {
    ...toUserProfilePublic(row, hasAdminEnvPasscode),
    db_key: row.db_key,
    last_ip: row.last_ip,
    last_device: row.last_device,
  };
}

export function toSessionInfo(row: AuthSessionRow, currentSessionId?: number | null): AuthSessionInfo {
  const deviceType =
    row.device_type === 'mobile' || row.device_type === 'desktop'
      ? row.device_type
      : parseDeviceType(row.user_agent);
  return {
    id: row.id,
    user_id: row.user_id,
    ip_address: row.ip_address,
    device_label: row.device_label,
    device_type: deviceType,
    user_agent: row.user_agent,
    remember_device: row.remember_device,
    created_at: row.created_at,
    last_seen_at: row.last_seen_at,
    expires_at: row.expires_at,
    revoked_at: row.revoked_at,
    is_current: currentSessionId != null ? row.id === currentSessionId : undefined,
  };
}

export function createSessionRecord(
  authDb: DbLike,
  cryptoAdapter: AuthCryptoAdapter,
  params: {
    userId: number;
    ipAddress: string;
    deviceLabel: string;
    userAgent: string | null;
    rememberDevice: boolean;
    isGhost?: boolean;
    ghostAdminId?: number | null;
  }
): { rawToken: string; session: AuthSessionRow } {
  const now = Date.now();
  const rawToken = cryptoAdapter.randomTokenHex(32);
  const tokenHash = hashSessionToken(rawToken);
  const isGhost = Boolean(params.isGhost);
  const ttl = isGhost ? SHORT_SESSION_TTL_MS : params.rememberDevice ? REMEMBER_DEVICE_TTL_MS : SHORT_SESSION_TTL_MS;
  const expiresAt = now + ttl;
  const cleanIp = isGhost ? 'ghost' : normalizeIpAddress(params.ipAddress);
  const cleanDevice = isGhost ? 'Modo fantasma' : (params.deviceLabel || 'Navegador').slice(0, 120);
  const cleanUa = isGhost ? null : params.userAgent ? params.userAgent.slice(0, 320) : null;
  const deviceType = parseDeviceType(cleanUa);

  const info = authDb
    .prepare(
      `INSERT INTO auth_sessions
        (user_id, token_hash, ip_address, device_label, device_type, user_agent, remember_device, is_ghost, ghost_admin_id, created_at, last_seen_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    )
    .run(
      params.userId,
      tokenHash,
      cleanIp,
      cleanDevice,
      deviceType,
      cleanUa,
      isGhost ? 0 : params.rememberDevice ? 1 : 0,
      isGhost ? 1 : 0,
      isGhost ? params.ghostAdminId ?? null : null,
      now,
      now,
      expiresAt
    );

  // Ghost impersonation must never alter target user's login timestamps, IPs, or visit counters
  if (!isGhost) {
    authDb
      .prepare(
        `UPDATE users
         SET last_login_at = ?, last_ip = ?, last_device = ?, last_seen_at = ?, last_device_type = ?,
             access_count = COALESCE(access_count, 0) + 1,
             desktop_access_count = COALESCE(desktop_access_count, 0) + ?,
             mobile_access_count = COALESCE(mobile_access_count, 0) + ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        now,
        cleanIp,
        cleanDevice,
        now,
        deviceType,
        deviceType === 'desktop' ? 1 : 0,
        deviceType === 'mobile' ? 1 : 0,
        now,
        params.userId
      );
  }

  const session = authDb
    .prepare('SELECT * FROM auth_sessions WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as AuthSessionRow;

  return { rawToken, session };
}

export function resolveSessionByToken(
  authDb: DbLike,
  rawToken: string | null | undefined,
  meta?: { ipAddress?: string; deviceLabel?: string; userAgent?: string | null }
): ResolvedAuthSession | null {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();

  const row = authDb
    .prepare(
      `SELECT s.*, u.id as u_id, u.username, u.display_name, u.role, u.avatar_color, u.avatar_url, u.bio,
              u.db_key, u.password_hash, u.encrypted_secret, u.last_login_at, u.last_ip, u.last_device,
              u.access_count, u.desktop_access_count, u.mobile_access_count,
              u.total_site_time_sec, u.onboarding_seen_at, COALESCE(u.is_demo, 0) as is_demo,
              u.disabled_at, u.disabled_reason, u.disabled_by_user_id,
              u.last_seen_at as u_last_seen_at, u.last_device_type as u_last_device_type,
              u.deleted_at, u.created_at as u_created_at, u.updated_at as u_updated_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.deleted_at IS NULL AND u.disabled_at IS NULL
       LIMIT 1`
    )
    .get(tokenHash, now) as (AuthSessionRow & {
      u_id: number;
      username: string;
      display_name: string;
      role: UserRole;
      avatar_color: string;
      avatar_url: string | null;
      bio: string | null;
      db_key: string;
      password_hash: string | null;
      encrypted_secret: string | null;
      last_login_at: number | null;
      last_ip: string | null;
      last_device: string | null;
      access_count: number;
      desktop_access_count: number;
      mobile_access_count: number;
      total_site_time_sec: number;
      onboarding_seen_at: number | null;
      is_demo: number;
      disabled_at: number | null;
      disabled_reason: string | null;
      disabled_by_user_id: number | null;
      u_last_seen_at: number | null;
      u_last_device_type: 'desktop' | 'mobile' | null;
      deleted_at: number | null;
      u_created_at: number;
      u_updated_at: number;
    }) | undefined;

  if (!row) return null;

  const isGhostSession = Number(row.is_ghost ?? 0) === 1;
  const nextIp = isGhostSession
    ? row.ip_address
    : meta?.ipAddress
      ? normalizeIpAddress(meta.ipAddress)
      : row.ip_address;
  const nextDevice = isGhostSession
    ? row.device_label
    : meta?.deviceLabel
      ? meta.deviceLabel.slice(0, 120)
      : row.device_label;
  const nextDeviceType: 'desktop' | 'mobile' = isGhostSession
    ? 'desktop'
    : meta?.userAgent
      ? parseDeviceType(meta.userAgent)
      : row.device_type === 'mobile' || row.device_type === 'desktop'
        ? row.device_type
        : parseDeviceType(row.user_agent);

  const shouldTouch =
    now - row.last_seen_at > 5 * 60 * 1000 ||
    (!isGhostSession &&
      (nextIp !== row.ip_address || nextDevice !== row.device_label || nextDeviceType !== row.device_type));

  let lastSeenAt = row.last_seen_at;
  let expiresAt = row.expires_at;

  if (shouldTouch) {
    lastSeenAt = now;
    if (!isGhostSession && row.remember_device === 1) {
      expiresAt = now + REMEMBER_DEVICE_TTL_MS;
    }
    authDb
      .prepare('UPDATE auth_sessions SET last_seen_at = ?, expires_at = ?, ip_address = ?, device_label = ?, device_type = ? WHERE id = ?')
      .run(lastSeenAt, expiresAt, nextIp, nextDevice, nextDeviceType, row.id);
    if (!isGhostSession) {
      authDb
        .prepare('UPDATE users SET last_ip = ?, last_device = ?, last_seen_at = ?, last_device_type = ? WHERE id = ?')
        .run(nextIp, nextDevice, now, nextDeviceType, row.u_id);
    }
  }

  return {
    user: {
      id: row.u_id,
      username: row.username,
      display_name: row.display_name,
      role: row.role,
      avatar_color: row.avatar_color,
      avatar_url: row.avatar_url ?? null,
      bio: row.bio,
      db_key: row.db_key,
      password_hash: row.password_hash,
      encrypted_secret: row.encrypted_secret,
      last_login_at: row.last_login_at,
      last_ip: isGhostSession ? row.last_ip : nextIp,
      last_device: isGhostSession ? row.last_device : nextDevice,
      access_count: Number(row.access_count ?? 0),
      desktop_access_count: Number(row.desktop_access_count ?? 0),
      mobile_access_count: Number(row.mobile_access_count ?? 0),
      total_site_time_sec: Number(row.total_site_time_sec ?? 0),
      onboarding_seen_at: row.onboarding_seen_at ?? null,
      is_demo: Number(row.is_demo ?? 0),
      disabled_at: row.disabled_at ?? null,
      disabled_reason: row.disabled_reason ?? null,
      disabled_by_user_id: row.disabled_by_user_id ?? null,
      last_seen_at: isGhostSession ? row.u_last_seen_at : shouldTouch ? now : row.u_last_seen_at ?? lastSeenAt,
      last_device_type: isGhostSession
        ? row.u_last_device_type ?? null
        : shouldTouch
          ? nextDeviceType
          : row.u_last_device_type ?? nextDeviceType,
      deleted_at: row.deleted_at,
      created_at: row.u_created_at,
      updated_at: row.u_updated_at,
    },
    session: {
      id: row.id,
      user_id: row.user_id,
      token_hash: row.token_hash,
      ip_address: nextIp,
      device_label: nextDevice,
      device_type: nextDeviceType,
      user_agent: row.user_agent,
      remember_device: row.remember_device,
      created_at: row.created_at,
      last_seen_at: lastSeenAt,
      expires_at: expiresAt,
      revoked_at: row.revoked_at,
      is_ghost: Number(row.is_ghost ?? 0),
      ghost_admin_id: row.ghost_admin_id ?? null,
    },
  };
}

export function getSaoPauloDateIso(ts = Date.now()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

export function getSaoPauloDateIsoDaysAgo(daysAgo: number, nowMs = Date.now()): string {
  return getSaoPauloDateIso(nowMs - daysAgo * 86_400_000);
}

export function readWorkspaceSummaryStats(
  workspaceDb: DbLike | null | undefined,
  cutoffIso?: string | null
): AdminUserWorkspaceStats {
  const empty: AdminUserWorkspaceStats = {
    studyHours: 0,
    sessionsCount: 0,
    examsCount: 0,
    essaysCount: 0,
    tasksCount: 0,
    completedTasksCount: 0,
    questionsTotal: 0,
    errorsCount: 0,
    flashcardsCount: 0,
    reviewsCount: 0,
    avgEssayScore: null,
    lastEssayDate: null,
    lastStudyDay: null,
    lastActivityAt: null,
    recentStudyHours: 0,
    recentSessionsCount: 0,
    recentExamsCount: 0,
    recentEssaysCount: 0,
    recentQuestionsCount: 0,
  };
  if (!workspaceDb) return empty;
  try {
    const sess = workspaceDb
      .prepare(
        'SELECT COUNT(*) as cnt, COALESCE(SUM(duration_sec), 0) as sec, MAX(study_day) as last_day, MAX(ended_at) as last_ts FROM study_sessions WHERE deleted_at IS NULL'
      )
      .get() as { cnt: number; sec: number; last_day: string | null; last_ts: number | null } | undefined;
    const exams = workspaceDb
      .prepare(
        "SELECT COUNT(*) as cnt, MAX(updated_at) as last_ts FROM exams WHERE deleted_at IS NULL AND status != 'scheduled'"
      )
      .get() as { cnt: number; last_ts: number | null } | undefined;
    const essays = workspaceDb
      .prepare(
        "SELECT COUNT(*) as cnt, MAX(done_date) as last_date, MAX(updated_at) as last_ts, AVG(CASE WHEN status IN ('graded','zero') AND total IS NOT NULL THEN total END) as avg_score FROM essays WHERE deleted_at IS NULL"
      )
      .get() as { cnt: number; last_date: string | null; last_ts: number | null; avg_score: number | null } | undefined;
    const tasks = workspaceDb
      .prepare(
        'SELECT COUNT(*) as cnt, SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END) as done_cnt, MAX(updated_at) as last_ts FROM tasks WHERE deleted_at IS NULL'
      )
      .get() as { cnt: number; done_cnt: number | null; last_ts: number | null } | undefined;

    let questionsTotal = 0;
    let recentQuestionsCount = 0;
    try {
      const q = workspaceDb
        .prepare('SELECT COALESCE(SUM(total), 0) as total FROM practice_log WHERE deleted_at IS NULL')
        .get() as { total: number } | undefined;
      questionsTotal = Number(q?.total || 0);
      if (cutoffIso) {
        const rq = workspaceDb
          .prepare('SELECT COALESCE(SUM(total), 0) as total FROM practice_log WHERE deleted_at IS NULL AND date >= ?')
          .get(cutoffIso) as { total: number } | undefined;
        recentQuestionsCount = Number(rq?.total || 0);
      } else {
        recentQuestionsCount = questionsTotal;
      }
    } catch {
      // table may not exist on legacy workspace
    }

    let errorsCount = 0;
    try {
      const e = workspaceDb
        .prepare('SELECT COUNT(*) as cnt FROM errors WHERE deleted_at IS NULL')
        .get() as { cnt: number } | undefined;
      errorsCount = Number(e?.cnt || 0);
    } catch {
      // ignore
    }

    let flashcardsCount = 0;
    try {
      const f = workspaceDb
        .prepare('SELECT COUNT(*) as cnt FROM flashcards WHERE deleted_at IS NULL')
        .get() as { cnt: number } | undefined;
      flashcardsCount = Number(f?.cnt || 0);
    } catch {
      // ignore
    }

    let reviewsCount = 0;
    try {
      const r = workspaceDb
        .prepare('SELECT COUNT(*) as cnt FROM content_reviews WHERE deleted_at IS NULL')
        .get() as { cnt: number } | undefined;
      reviewsCount = Number(r?.cnt || 0);
    } catch {
      // ignore
    }

    let recentStudyHours = Math.round((Number(sess?.sec || 0) / 3600) * 10) / 10;
    let recentSessionsCount = Number(sess?.cnt || 0);
    let recentExamsCount = Number(exams?.cnt || 0);
    let recentEssaysCount = Number(essays?.cnt || 0);

    if (cutoffIso) {
      const rSess = workspaceDb
        .prepare(
          'SELECT COUNT(*) as cnt, COALESCE(SUM(duration_sec), 0) as sec FROM study_sessions WHERE deleted_at IS NULL AND study_day >= ?'
        )
        .get(cutoffIso) as { cnt: number; sec: number } | undefined;
      recentStudyHours = Math.round((Number(rSess?.sec || 0) / 3600) * 10) / 10;
      recentSessionsCount = Number(rSess?.cnt || 0);

      const rExams = workspaceDb
        .prepare(
          "SELECT COUNT(*) as cnt FROM exams WHERE deleted_at IS NULL AND status != 'scheduled' AND date >= ?"
        )
        .get(cutoffIso) as { cnt: number } | undefined;
      recentExamsCount = Number(rExams?.cnt || 0);

      const rEssays = workspaceDb
        .prepare('SELECT COUNT(*) as cnt FROM essays WHERE deleted_at IS NULL AND done_date >= ?')
        .get(cutoffIso) as { cnt: number } | undefined;
      recentEssaysCount = Number(rEssays?.cnt || 0);
    }

    const lastActivityAt =
      Math.max(
        Number(sess?.last_ts || 0),
        Number(exams?.last_ts || 0),
        Number(essays?.last_ts || 0),
        Number(tasks?.last_ts || 0)
      ) || null;

    return {
      studyHours: Math.round((Number(sess?.sec || 0) / 3600) * 10) / 10,
      sessionsCount: Number(sess?.cnt || 0),
      examsCount: Number(exams?.cnt || 0),
      essaysCount: Number(essays?.cnt || 0),
      tasksCount: Number(tasks?.cnt || 0),
      completedTasksCount: Number(tasks?.done_cnt || 0),
      questionsTotal,
      errorsCount,
      flashcardsCount,
      reviewsCount,
      avgEssayScore:
        essays?.avg_score !== null && essays?.avg_score !== undefined
          ? Math.round(Number(essays.avg_score))
          : null,
      lastEssayDate: essays?.last_date ?? null,
      lastStudyDay: sess?.last_day ?? null,
      lastActivityAt,
      recentStudyHours,
      recentSessionsCount,
      recentExamsCount,
      recentEssaysCount,
      recentQuestionsCount,
    };
  } catch {
    return empty;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const val = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}
