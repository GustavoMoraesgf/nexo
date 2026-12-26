import type { DbLike } from './types.ts';
import {
  DEFAULT_AXES,
  DEFAULT_READING_PURPOSES,
  DEFAULT_SUBJECTS,
  SUBJECT_COLOR_PALETTE,
  addDaysISO,
  buildUfgExamBlocks,
  buildUniRvExamBlocks,
  classifyEssayAxisDeterministic,
  computeStudyDay,
  getEnemDefaultDayComposition,
} from '../rules.ts';

export function ensureInitialData(db: DbLike, defaultBackupDir: string) {
  const now = Date.now();
  const todayIso = computeStudyDay(now, 5);
  const currentYear = new Date().getFullYear();

  const defaultSettings: Record<string, unknown> = {
    theme: 'dark',
    accentColor: '#FF7A1F',
    rolloverHour: 5,
    singleSubjectMode: true,
    pomodoroWorkMin: 25,
    pomodoroBreakMin: 5,
    weeklyGoalHours: 30,
    dailyGoalHours: 4.5,
    minStreakMinutes: 15,
    backupDir: defaultBackupDir,
    backupFrequencyDays: 7,
    backupVolumeThreshold: 30,
    backupIncludeUploads: true,
    dashboardRange: 'week',
    studentName: 'Estudante ENEM',
    readingCountsTowardStudyGoal: true,
    ignoreLeisureNightReading: false,
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, JSON.stringify(v), now);
  }

  const cycleCount = Number((db.prepare('SELECT COUNT(*) as c FROM cycles').get() as { c: number }).c);
  if (cycleCount === 0) {
    const enemDay1 = '2027-11-07';
    const enemDay2 = '2027-11-14';
    db.prepare(
      'INSERT INTO cycles (name, start_date, end_date, enem_day1, enem_day2, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
    ).run('ENEM 2027', `${Math.min(currentYear, 2027)}-02-01`, enemDay2, enemDay1, enemDay2, now, now);

    const ddayCols = (db.prepare('PRAGMA table_info(ddays)').all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    if (ddayCols.includes('preset_key')) {
      db.prepare(
        'INSERT INTO ddays (title, date, color, pinned, archived, preset_key, created_at, updated_at) VALUES (?, ?, ?, 1, 0, ?, ?, ?)'
      ).run('ENEM — 1º dia', enemDay1, '#8BC34A', 'enem-dia-1', now, now);
      db.prepare(
        'INSERT INTO ddays (title, date, color, pinned, archived, preset_key, created_at, updated_at) VALUES (?, ?, ?, 1, 0, ?, ?, ?)'
      ).run('ENEM — 2º dia', enemDay2, '#4DA3FF', 'enem-dia-2', now, now);
    } else {
      db.prepare(
        'INSERT INTO ddays (title, date, color, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, 1, 0, ?, ?)'
      ).run('ENEM — 1º dia', enemDay1, '#8BC34A', now, now);
      db.prepare(
        'INSERT INTO ddays (title, date, color, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, 1, 0, ?, ?)'
      ).run('ENEM — 2º dia', enemDay2, '#4DA3FF', now, now);
    }
  }

  const subjectCount = Number((db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c);
  if (subjectCount === 0) {
    const stmt = db.prepare(
      'INSERT INTO subjects (name, color, area, daily_goal_min, weekly_goal_min, position, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)'
    );
    DEFAULT_SUBJECTS.forEach((s, idx) => {
      stmt.run(s.name, s.color, s.area, 60, 300, idx, now, now);
    });
  }

  // Garante matéria sistêmica 'Leitura' para vincular sessões de leitura com meta opcional (0 = sem meta)
  const leituraSubject = db
    .prepare("SELECT id FROM subjects WHERE LOWER(name) = 'leitura' AND deleted_at IS NULL LIMIT 1")
    .get() as { id: number } | undefined;
  if (!leituraSubject) {
    const maxPos = Number((db.prepare('SELECT COALESCE(MAX(position), -1) as p FROM subjects').get() as { p: number }).p);
    db.prepare(
      "INSERT INTO subjects (name, color, icon, area, daily_goal_min, weekly_goal_min, position, archived, created_at, updated_at) VALUES ('Leitura', '#0EA5E9', 'book-open', 'LC', 0, 0, ?, 0, ?, ?)"
    ).run(maxPos + 1, now, now);
  }

  // Garante eixos temáticos e subtópicos padrão (12 eixos)
  const axesCount = Number((db.prepare('SELECT COUNT(*) as c FROM axes').get() as { c: number }).c);
  if (axesCount === 0) {
    const insertAxis = db.prepare(
      'INSERT INTO axes (name, slug, color, description, keywords_json, is_system, position, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, 0, ?, ?)'
    );
    const insertTopic = db.prepare(
      'INSERT INTO axis_topics (axis_id, title, board_hint, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    );
    DEFAULT_AXES.forEach((ax, idx) => {
      const resAx = insertAxis.run(ax.name, ax.slug, ax.color, ax.description, JSON.stringify(ax.keywords), idx, now, now);
      const axisId = Number(resAx.lastInsertRowid);
      for (const topic of ax.topics) {
        insertTopic.run(axisId, topic.title, topic.board_hint ?? null, now, now);
      }
    });
  }

  // Garante finalidades padrão editáveis de leitura
  const purposeCount = Number((db.prepare('SELECT COUNT(*) as c FROM reading_purposes').get() as { c: number }).c);
  if (purposeCount === 0) {
    const insertPurpose = db.prepare(
      'INSERT INTO reading_purposes (name, color, is_system, position, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)'
    );
    DEFAULT_READING_PURPOSES.forEach((p, idx) => {
      insertPurpose.run(p.name, p.color, idx, now, now);
    });
  }

  const systemSession = db
    .prepare("SELECT id FROM exam_sessions WHERE kind = 'enem_past' AND is_system = 1")
    .get() as { id: number } | undefined;

  if (!systemSession) {
    const res = db
      .prepare(
        "INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES ('ENEM — Provas Anteriores', '#8BC34A', 'graduation-cap', 0, 'enem_past', 1, 0, ?, ?)"
      )
      .run(now, now);
    const sessionId = Number(res.lastInsertRowid);

    const maxYear = Math.max(2026, currentYear);
    const insertYearCfg = db.prepare(
      'INSERT OR IGNORE INTO enem_years_config (year, color, day1_areas, day2_areas, updated_at) VALUES (?, ?, ?, ?, ?)'
    );
    const insertExam = db.prepare(
      'INSERT INTO exams (session_id, name, date, status, color, split_mode, enem_year, enem_day, application_type, notes, duration_sec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
    );
    const insertBlock = db.prepare(
      'INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, 0, 0, NULL, 0)'
    );

    for (let yr = maxYear; yr >= 2009; yr--) {
      const comp = getEnemDefaultDayComposition(yr);
      const color = SUBJECT_COLOR_PALETTE[(maxYear - yr) % SUBJECT_COLOR_PALETTE.length];
      insertYearCfg.run(yr, color, JSON.stringify(comp.day1), JSON.stringify(comp.day2), now);

      const d1 = insertExam.run(
        sessionId,
        `ENEM ${yr} — 1º Dia`,
        `${yr}-11-05`,
        'scheduled',
        color,
        'day',
        yr,
        1,
        'Regular',
        '',
        now,
        now
      );
      for (const area of comp.day1) {
        insertBlock.run(Number(d1.lastInsertRowid), area);
      }

      const d2 = insertExam.run(
        sessionId,
        `ENEM ${yr} — 2º Dia`,
        `${yr}-11-12`,
        'scheduled',
        color,
        'day',
        yr,
        2,
        'Regular',
        '',
        now,
        now
      );
      for (const area of comp.day2) {
        insertBlock.run(Number(d2.lastInsertRowid), area);
      }
    }
  }

  // UniRV — Provas Anteriores (50q objetivas + Redação 8,0 pts)
  const unirvSession = db
    .prepare("SELECT id FROM exam_sessions WHERE kind = 'unirv_past' AND is_system = 1")
    .get() as { id: number } | undefined;
  if (!unirvSession) {
    const res = db
      .prepare(
        "INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES ('UniRV — Provas Anteriores', '#10B981', 'graduation-cap', 1, 'unirv_past', 1, 0, ?, ?)"
      )
      .run(now, now);
    const sessionId = Number(res.lastInsertRowid);
    const unirvEditions: Array<{ edition: string; date: string; color: string; model: 'multiple_choice' | 'true_false' }> = [
      { edition: '2026/02', date: '2026-06-14', color: '#10B981', model: 'multiple_choice' },
      { edition: '2026/01', date: '2025-11-23', color: '#26A69A', model: 'multiple_choice' },
      { edition: '2025/02', date: '2025-06-08', color: '#0EA5E9', model: 'multiple_choice' },
      { edition: '2025/01', date: '2024-11-24', color: '#43A047', model: 'true_false' },
      { edition: '2024/02', date: '2024-06-16', color: '#00ACC1', model: 'multiple_choice' },
      { edition: '2024/01', date: '2023-11-26', color: '#5C6BC0', model: 'multiple_choice' },
    ];
    const insertExam = db.prepare(
      "INSERT INTO exams (session_id, name, date, status, color, split_mode, exam_board, exam_edition, unirv_model, shift_kind, foreign_language, essay_max_score, notes, duration_sec, created_at, updated_at) VALUES (?, ?, ?, 'scheduled', ?, 'area', 'UNIRV', ?, ?, 'completo', 'Inglês', 8, ?, 0, ?, ?)"
    );
    const insertBlock = db.prepare(
      'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
    );
    for (const ed of unirvEditions) {
      const blocks = buildUniRvExamBlocks(ed.model);
      const desc =
        ed.model === 'true_false'
          ? 'Caderno V ou F (18 questões · 72 proposições A–D) + Redação (0–8,0 pts)'
          : 'Prova objetiva (50 questões) + Redação (0–8,0 pts)';
      const exId = Number(
        insertExam.run(
          sessionId,
          `UniRV Medicina ${ed.edition}`,
          ed.date,
          ed.color,
          ed.edition,
          ed.model,
          desc,
          now,
          now
        ).lastInsertRowid
      );
      for (const blk of blocks) {
        insertBlock.run(exId, blk.area, blk.questions, blk.start_question);
      }
    }
  } else {
    // Atualiza UniRV 2025/01 existente para modelo V/F caso ainda esteja vazio/agendado
    const unirv20251 = db
      .prepare("SELECT id, status, unirv_model FROM exams WHERE exam_board = 'UNIRV' AND exam_edition = '2025/01' AND deleted_at IS NULL LIMIT 1")
      .get() as { id: number; status: string; unirv_model: string | null } | undefined;
    if (unirv20251 && unirv20251.status === 'scheduled' && (!unirv20251.unirv_model || unirv20251.unirv_model === 'multiple_choice')) {
      const blockSummary = db
        .prepare('SELECT COALESCE(SUM(correct), 0) as c, COUNT(answers_json) as a FROM exam_blocks WHERE exam_id = ?')
        .get(unirv20251.id) as { c: number; a: number };
      if (Number(blockSummary.c) === 0 && Number(blockSummary.a) === 0) {
        db.prepare("UPDATE exams SET unirv_model = 'true_false', notes = 'Caderno V ou F (18 questões · 72 proposições A–D) + Redação (0–8,0 pts)' WHERE id = ?").run(unirv20251.id);
        db.prepare('DELETE FROM exam_blocks WHERE exam_id = ?').run(unirv20251.id);
        const insertBlock = db.prepare(
          'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
        );
        for (const blk of buildUniRvExamBlocks('true_false')) {
          insertBlock.run(unirv20251.id, blk.area, blk.questions, blk.start_question);
        }
      }
    }
  }

  // UFG — Provas Anteriores (Matutino 24q + Redação 24 pts & Vespertino 72q)
  const ufgSession = db
    .prepare("SELECT id FROM exam_sessions WHERE kind = 'ufg_past' AND is_system = 1")
    .get() as { id: number } | undefined;
  if (!ufgSession) {
    const res = db
      .prepare(
        "INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES ('UFG — Provas Anteriores', '#0EA5E9', 'graduation-cap', 2, 'ufg_past', 1, 0, ?, ?)"
      )
      .run(now, now);
    const sessionId = Number(res.lastInsertRowid);
    const ufgEditions = [
      { edition: '2026', date: '2025-11-30', color: '#0EA5E9' },
      { edition: '2025', date: '2024-12-01', color: '#2563EB' },
      { edition: '2024', date: '2023-12-03', color: '#039BE5' },
      { edition: '2023', date: '2022-12-04', color: '#7C3AED' },
    ];
    const insertExam = db.prepare(
      "INSERT INTO exams (session_id, name, date, status, color, split_mode, exam_board, exam_edition, shift_kind, booklet_color, foreign_language, essay_max_score, notes, duration_sec, created_at, updated_at) VALUES (?, ?, ?, 'scheduled', ?, 'day', 'UFG', ?, ?, 'Tipo A', 'Inglês', ?, ?, 0, ?, ?)"
    );
    const insertBlock = db.prepare(
      'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
    );
    const matBlocks = buildUfgExamBlocks('matutino');
    const vespBlocks = buildUfgExamBlocks('vespertino');
    for (const ed of ufgEditions) {
      const matId = Number(
        insertExam.run(
          sessionId,
          `UFG ${ed.edition} — Matutino`,
          ed.date,
          ed.color,
          ed.edition,
          'matutino',
          24,
          'Linguagens (Q01–Q24) + Redação (0–24,0 pts)',
          now,
          now
        ).lastInsertRowid
      );
      for (const blk of matBlocks) {
        insertBlock.run(matId, blk.area, blk.questions, blk.start_question);
      }

      const vespId = Number(
        insertExam.run(
          sessionId,
          `UFG ${ed.edition} — Vespertino`,
          ed.date,
          ed.color,
          ed.edition,
          'vespertino',
          null,
          'Matemática (Q25–Q48), Natureza (Q49–Q72) e Humanas (Q73–Q96)',
          now,
          now
        ).lastInsertRowid
      );
      for (const blk of vespBlocks) {
        insertBlock.run(vespId, blk.area, blk.questions, blk.start_question);
      }
    }
  }

  // FUVEST — Provas Anteriores (somente a sessão de sistema, sem provas fictícias)
  const fuvestSession = db
    .prepare("SELECT id FROM exam_sessions WHERE kind = 'fuvest_past' AND is_system = 1")
    .get() as { id: number } | undefined;
  if (!fuvestSession) {
    db.prepare(
      "INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES ('FUVEST — Provas Anteriores', '#F59E0B', 'graduation-cap', 3, 'fuvest_past', 1, 0, ?, ?)"
    ).run(now, now);
  }

  const holidayCount = Number((db.prepare("SELECT COUNT(*) as c FROM events WHERE category = 'feriados'").get() as { c: number }).c);
  if (holidayCount === 0) {
    const insertEvent = db.prepare(
      'INSERT INTO events (title, start_date, end_date, all_day, color, category, notes, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)'
    );
    const years = [currentYear, currentYear + 1];
    const fixedHolidays = [
      ['Confraternização Universal', '01-01'],
      ['Tiradentes', '04-21'],
      ['Dia do Trabalho', '05-01'],
      ['Independência do Brasil', '09-07'],
      ['Nossa Senhora Aparecida', '10-12'],
      ['Finados', '11-02'],
      ['Proclamação da República', '11-15'],
      ['Consciência Negra', '11-20'],
      ['Natal', '12-25'],
    ];
    for (const yr of years) {
      for (const [title, md] of fixedHolidays) {
        insertEvent.run(title, `${yr}-${md}`, `${yr}-${md}`, '#4CC38A', 'feriados', 'Feriado nacional', now, now);
      }
    }
  }

  db.prepare('INSERT OR IGNORE INTO change_counter (id, since_backup, last_backup_at) VALUES (1, 0, NULL)').run();
}

export function seedRichDemoData(db: DbLike, todayIso: string, now: number) {
  const subjects = db.prepare('SELECT id, name, color FROM subjects ORDER BY position ASC').all() as Array<{
    id: number;
    name: string;
    color: string;
  }>;
  if (subjects.length === 0) return;

  const byName = new Map(subjects.map((s) => [s.name, s]));
  const mat = byName.get('Matemática')?.id ?? subjects[0].id;
  const fis = byName.get('Física')?.id ?? subjects[0].id;
  const qui = byName.get('Química')?.id ?? subjects[0].id;
  const bio = byName.get('Biologia')?.id ?? subjects[0].id;
  const hist = byName.get('História do Brasil')?.id ?? subjects[0].id;
  const geo = byName.get('Geografia')?.id ?? subjects[0].id;
  const gram = byName.get('Gramática')?.id ?? subjects[0].id;
  const interp = byName.get('Interpretação de Texto')?.id ?? subjects[0].id;
  const red = byName.get('Redação')?.id ?? subjects[0].id;
  const sim = byName.get('Simulados')?.id ?? subjects[0].id;

  const leituraId = byName.get('Leitura')?.id ?? interp;
  const axesRows = db.prepare('SELECT id, name, slug, keywords_json FROM axes WHERE deleted_at IS NULL').all() as Array<{
    id: number;
    name: string;
    slug: string;
    keywords_json: string;
  }>;
  const parsedAxes = axesRows.map((a) => ({
    id: a.id,
    name: a.name,
    slug: a.slug,
    keywords: (() => {
      try {
        return JSON.parse(a.keywords_json) as string[];
      } catch {
        return [];
      }
    })(),
  }));
  const axisIdBySlug = new Map(parsedAxes.map((a) => [a.slug, a.id]));

  const insertBook = db.prepare(
    `INSERT INTO books (
      title, subtitle, author, publisher, pub_year, genre, subject_id, total_pages, current_page, status, color,
      purpose, purposes_json, medium, axes_json, deadline, daily_goal_pages, is_required, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const b1 = Number(
    insertBook.run(
      'Vidas Secas',
      'Romance regionalista',
      'Graciliano Ramos',
      'Record',
      2019,
      'Romance / Literatura Brasileira',
      leituraId,
      176,
      118,
      'reading',
      '#EA6A12',
      'Obra obrigatória UFG',
      JSON.stringify(['Obra obrigatória UFG', 'Repertório sociocultural ENEM']),
      'fisico',
      JSON.stringify([axisIdBySlug.get('trabalho'), axisIdBySlug.get('cidades')].filter(Boolean)),
      addDaysISO(todayIso, 18),
      12,
      1,
      'Leitura focada em desigualdade regional e estrutura seca.',
      now,
      now
    ).lastInsertRowid
  );
  const b2 = Number(
    insertBook.run(
      'Modernidade Líquida',
      null,
      'Zygmunt Bauman',
      'Zahar',
      2021,
      'Sociologia',
      leituraId,
      258,
      192,
      'reading',
      '#7C3AED',
      'Repertório sociocultural ENEM',
      JSON.stringify(['Repertório sociocultural ENEM', 'Filosofia & Humanas']),
      'ereader',
      JSON.stringify([axisIdBySlug.get('tecnologia'), axisIdBySlug.get('trabalho')].filter(Boolean)),
      addDaysISO(todayIso, 25),
      10,
      0,
      'Excelente repertório para C2 sobre fragilidade dos laços sociais.',
      now,
      now
    ).lastInsertRowid
  );
  const b3 = Number(
    insertBook.run(
      'Torto Arado',
      null,
      'Itamar Vieira Junior',
      'Todavia',
      2019,
      'Romance Contemporâneo',
      leituraId,
      264,
      264,
      'done',
      '#10B981',
      'Obra obrigatória UniRV',
      JSON.stringify(['Obra obrigatória UniRV', 'Repertório sociocultural ENEM']),
      'celular',
      JSON.stringify([axisIdBySlug.get('minorias'), axisIdBySlug.get('trabalho')].filter(Boolean)),
      null,
      null,
      1,
      'Obra finalizada com ótimos recortes sobre herança quilombola e trabalho rural.',
      now,
      now
    ).lastInsertRowid
  );
  db.prepare('UPDATE books SET rating = 5, review = ? WHERE id = ?').run(
    'Obra indispensável para discutir trabalho análogo à escravidão e memória ancestral.',
    b3
  );
  insertBook.run(
    'Fundamentos de Matemática Elementar — Vol. 1',
    'Conjuntos e Funções',
    'Gelson Iezzi',
    'Atual',
    2019,
    'Didático',
    mat,
    360,
    214,
    'reading',
    '#B71C1C',
    'Literatura & Vestibular',
    JSON.stringify(['Literatura & Vestibular']),
    'fisico',
    JSON.stringify([]),
    null,
    10,
    0,
    'Conjuntos e funções — exercícios complementares',
    now,
    now
  );

  // Eventos de progresso & destaques das leituras
  const insertProgress = db.prepare(
    'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertProgress.run(b1, addDaysISO(todayIso, -5), 0, 42, 42, 'fisico', 'Capítulos iniciais: Mudança e Fabiano', now - 5 * 86400_000);
  insertProgress.run(b1, addDaysISO(todayIso, -2), 42, 86, 44, 'fisico', 'Sinhá Vitória e Baleia', now - 2 * 86400_000);
  insertProgress.run(b1, addDaysISO(todayIso, -1), 86, 118, 32, 'fisico', 'Anotações para eixos de desigualdade', now - 86400_000);
  insertProgress.run(b2, addDaysISO(todayIso, -4), 90, 145, 55, 'ereader', 'Capítulo sobre Trabalho e Consumo', now - 4 * 86400_000);
  insertProgress.run(b2, todayIso, 145, 192, 47, 'ereader', 'Capítulo Comunidade', now - 3600_000);

  const insertHighlight = db.prepare(
    'INSERT INTO book_highlights (book_id, page, chapter, quote, comment, tags_json, axes_json, is_favorite, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const h1 = Number(
    insertHighlight.run(
      b1,
      46,
      'Fabiano',
      'Vivia longe dos homens, só se dava bem com animais. Os seus pés duros quebravam espinhos e não sentiam a quentura da terra.',
      'Repertório forte para invisibilidade social e exclusão cidadã.',
      JSON.stringify(['desigualdade', 'cidadania']),
      JSON.stringify([axisIdBySlug.get('trabalho')].filter(Boolean)),
      1,
      now,
      now
    ).lastInsertRowid
  );
  const h2 = Number(
    insertHighlight.run(
      b2,
      148,
      'Trabalho',
      'Na modernidade líquida, as relações humanas e trabalhistas tornam-se descartáveis e marcadas pela instabilidade.',
      'Conecta diretamente com uberização e saúde mental.',
      JSON.stringify(['trabalho', 'algoritmo']),
      JSON.stringify([axisIdBySlug.get('trabalho'), axisIdBySlug.get('tecnologia')].filter(Boolean)),
      1,
      now,
      now
    ).lastInsertRowid
  );

  const insertSession = db.prepare(
    'INSERT INTO study_sessions (subject_id, book_id, syllabus_key, started_at, ended_at, duration_sec, study_day, note, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  const plan: Array<{ offset: number; blocks: Array<{ sub: number; startH: number; durMin: number; note: string; book?: number; syllabusKey?: string }> }> = [
    { offset: 0, blocks: [{ sub: mat, startH: 8, durMin: 80, note: 'Funções exponenciais e logaritmos', book: b1, syllabusKey: 'enem:mt:func:exponencial_log' }, { sub: red, startH: 10, durMin: 60, note: 'Estrutura de intervenção C5' }] },
    { offset: -1, blocks: [{ sub: fis, startH: 8.5, durMin: 90, note: 'Eletrodinâmica e circuitos', syllabusKey: 'enem:fis:eletro:circuitos' }, { sub: bio, startH: 14, durMin: 70, note: 'Genética mendeliana', syllabusKey: 'enem:bio:genetica' }, { sub: hist, startH: 16, durMin: 60, note: 'Período Regencial' }] },
    { offset: -2, blocks: [{ sub: qui, startH: 9, durMin: 110, note: 'Estequiometria e rendimento', syllabusKey: 'enem:qui:geral:estequiometria' }, { sub: interp, startH: 14.5, durMin: 85, note: 'Gêneros textuais ENEM', syllabusKey: 'enem:lin:interp:jornal_prosa_verso' }, { sub: mat, startH: 17, durMin: 100, note: 'Geometria espacial', syllabusKey: 'enem:mt:geom:espacial' }] },
    { offset: -3, blocks: [{ sub: sim, startH: 13, durMin: 270, note: 'Simulado SAS 02 · Dia 1' }] },
    { offset: -4, blocks: [{ sub: mat, startH: 8, durMin: 120, note: 'Análise combinatória', book: b1, syllabusKey: 'enem:mt:comb:combinacao' }, { sub: geo, startH: 11, durMin: 80, note: 'Geopolítica contemporânea' }, { sub: gram, startH: 15, durMin: 60, note: 'Regência e crase' }] },
    { offset: -5, blocks: [{ sub: bio, startH: 9, durMin: 95, note: 'Ecologia e ciclos biogeoquímicos', syllabusKey: 'enem:bio:ecologia:poluicao' }, { sub: fis, startH: 14, durMin: 90, note: 'Ondulatória' }] },
    { offset: -6, blocks: [{ sub: red, startH: 10, durMin: 90, note: 'Repertório sociocultural sobre trabalho' }, { sub: hist, startH: 15, durMin: 110, note: 'Era Vargas', syllabusKey: 'enem:his:br:republica' }] },
    { offset: -8, blocks: [{ sub: mat, startH: 8, durMin: 150, note: 'Probabilidade condicional', syllabusKey: 'enem:mt:comb:probabilidade' }, { sub: qui, startH: 14, durMin: 120, note: 'Funções orgânicas' }] },
    { offset: -10, blocks: [{ sub: sim, startH: 13, durMin: 260, note: 'ENEM 2024 · Dia 2' }] },
    { offset: -12, blocks: [{ sub: fis, startH: 9, durMin: 180, note: 'Leis de Newton e revisão equilibrada' }, { sub: geo, startH: 15, durMin: 150, note: 'Climatologia' }, { sub: gram, startH: 18.5, durMin: 90, note: 'Revisão leve pré-ENEM' }] },
    { offset: -15, blocks: [{ sub: mat, startH: 8.5, durMin: 140, note: 'Trigonometria no ciclo' }, { sub: bio, startH: 14, durMin: 110, note: 'Citologia' }] },
    { offset: -18, blocks: [{ sub: sim, startH: 8, durMin: 290, note: 'Simulado SAS 01 — Dia 1 (após madrugada)' }] },
    { offset: -19, blocks: [{ sub: mat, startH: 8, durMin: 240, note: 'Maratona intensiva pré-simulado' }, { sub: hist, startH: 14, durMin: 240, note: 'Revisão geral de História' }, { sub: fis, startH: 21.5, durMin: 240, note: 'Estudo madrugada pré-prova' }] },
  ];

  for (const dayEntry of plan) {
    const dayIso = addDaysISO(todayIso, dayEntry.offset);
    const [y, m, d] = dayIso.split('-').map(Number);
    for (const blk of dayEntry.blocks) {
      const hour = Math.floor(blk.startH);
      const min = Math.round((blk.startH - hour) * 60);
      const startedAt = new Date(y, m - 1, d, hour, min, 0, 0).getTime();
      const durSec = blk.durMin * 60;
      const endedAt = startedAt + durSec * 1000;
      insertSession.run(blk.sub, blk.book ?? null, blk.syllabusKey ?? null, startedAt, endedAt, durSec, dayIso, blk.note, 'timer', now, now);
    }
  }

  const insertTask = db.prepare(
    'INSERT INTO tasks (subject_id, title, date, start_time, duration_min, done, done_at, priority, position, syllabus_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertTask.run(mat, 'Lista de 20 questões — Logaritmos', todayIso, '08:00', 60, 1, now, 'high', 0, 'enem:mt:func:exponencial_log', now, now);
  insertTask.run(fis, 'Revisar circuitos mistos e potência elétrica', todayIso, '14:00', 50, 0, null, 'medium', 1, 'enem:fis:eletro:circuitos', now, now);
  insertTask.run(red, 'Passar a limpo redação sobre alfabetização digital', todayIso, '16:30', 60, 0, null, 'high', 2, null, now, now);
  insertTask.run(bio, 'Resumo de síntese proteica', addDaysISO(todayIso, 1), '09:00', 45, 0, null, 'medium', 0, null, now, now);
  insertTask.run(hist, 'Mapa mental da Redemocratização', addDaysISO(todayIso, 2), '10:00', 40, 0, null, 'low', 0, null, now, now);

  const insertGrader = db.prepare(
    'INSERT INTO essay_graders (name, type, notes, color, archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
  );
  const g1 = Number(insertGrader.run('Prof. Camila Soares', 'professor', 'Correção detalhada por competência', '#FF7A1F', now, now).lastInsertRowid);
  const g2 = Number(insertGrader.run('Plataforma Redação Nota 1000', 'plataforma', 'Correção em até 48h', '#4DA3FF', now, now).lastInsertRowid);

  const insertEssay = db.prepare(
    'INSERT INTO essays (theme, done_date, graded_date, grader_id, c1, c2, c3, c4, c5, total, status, comment, tags, time_spent_sec, origin, axis_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const theme1 = 'Desafios para a valorização da herança africana no Brasil';
  const cls1 = classifyEssayAxisDeterministic(theme1, ['repertório fraco'], parsedAxes);
  const e1Id = Number(
    insertEssay.run(
      theme1,
      addDaysISO(todayIso, -22),
      addDaysISO(todayIso, -20),
      g2,
      160, 160, 120, 160, 160, 760,
      'graded',
      'Bom repertório inicial, aprofundar a argumentação no D2.',
      JSON.stringify(['repertório fraco']),
      3600,
      'free',
      cls1.axisId ?? axisIdBySlug.get('minorias') ?? null,
      now,
      now
    ).lastInsertRowid
  );
  const theme2 = 'Invisibilidade do trabalho de cuidado realizado pela mulher no Brasil';
  const cls2 = classifyEssayAxisDeterministic(theme2, [], parsedAxes);
  const e2Id = Number(
    insertEssay.run(
      theme2,
      addDaysISO(todayIso, -14),
      addDaysISO(todayIso, -12),
      g1,
      160, 200, 160, 160, 160, 840,
      'graded',
      'Excelente recorte temático e coesão interparágrafo.',
      JSON.stringify([]),
      3420,
      'free',
      cls2.axisId ?? axisIdBySlug.get('trabalho') ?? null,
      now,
      now
    ).lastInsertRowid
  );
  const theme3 = 'Caminhos para democratizar o acesso ao ensino técnico no país';
  const cls3 = classifyEssayAxisDeterministic(theme3, [], parsedAxes);
  const lastEssayId = Number(
    insertEssay.run(
      theme3,
      addDaysISO(todayIso, -5),
      addDaysISO(todayIso, -3),
      g1,
      160, 200, 160, 200, 200, 920,
      'graded',
      'Proposta de intervenção completa com os 5 elementos claros.',
      JSON.stringify([]),
      3300,
      'free',
      cls3.axisId ?? axisIdBySlug.get('educacao') ?? null,
      now,
      now
    ).lastInsertRowid
  );

  // Repertórios socioculturais vinculados aos eixos & livros
  const insertRep = db.prepare(
    `INSERT INTO repertoires (
      title, author_or_source, category, quote_or_summary, usage_hint, axis_id, secondary_axes_json,
      book_id, highlight_id, tags_json, is_favorite, review_interval_days, next_review_date, review_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const r1 = Number(
    insertRep.run(
      'Vidas Secas — Exclusão do trabalhador rural',
      'Graciliano Ramos (1938)',
      'livro',
      'Fabiano vive à margem da cidadania e da linguagem formal, simbolizando a negação histórica de direitos básicos no Brasil.',
      'Ideal para introduções sobre invisibilidade social, desigualdade regional e educação.',
      axisIdBySlug.get('trabalho') ?? null,
      JSON.stringify([axisIdBySlug.get('educacao'), axisIdBySlug.get('democracia')].filter(Boolean)),
      b1,
      h1,
      JSON.stringify(['literatura', 'desigualdade', 'ufg']),
      1,
      3,
      todayIso,
      1,
      now,
      now
    ).lastInsertRowid
  );
  const r2 = Number(
    insertRep.run(
      'Modernidade Líquida — Laços e precarização',
      'Zygmunt Bauman',
      'sociologo',
      'Na modernidade líquida, relações humanas e vínculos laborais são substituídos por conexões efêmeras e instabilidade estrutural.',
      'Excelente para D1 ou D2 em temas de trabalho, tecnologia e saúde mental.',
      axisIdBySlug.get('trabalho') ?? null,
      JSON.stringify([axisIdBySlug.get('tecnologia'), axisIdBySlug.get('saude')].filter(Boolean)),
      b2,
      h2,
      JSON.stringify(['sociologia', 'trabalho', 'redes']),
      1,
      7,
      todayIso,
      2,
      now,
      now
    ).lastInsertRowid
  );
  const r3 = Number(
    insertRep.run(
      'Constituição Federal — Art. 205 e Art. 6º',
      'Constituição da República de 1988',
      'constituicao',
      'A educação é direito de todos e dever do Estado e da família, visando ao pleno desenvolvimento da pessoa e qualificação para o trabalho.',
      'Base sólida para cobrança estatal em Educação, Saúde e Direitos Sociais.',
      axisIdBySlug.get('educacao') ?? null,
      JSON.stringify([axisIdBySlug.get('democracia'), axisIdBySlug.get('saude')].filter(Boolean)),
      null,
      null,
      JSON.stringify(['cf88', 'direitos', 'estado']),
      1,
      7,
      addDaysISO(todayIso, 2),
      2,
      now,
      now
    ).lastInsertRowid
  );
  const r4 = Number(
    insertRep.run(
      'Torto Arado — Herança quilombola e terra',
      'Itamar Vieira Junior (2019)',
      'livro',
      'Bibiana e Belonísia retratam a persistência do trabalho análogo à escravidão e a luta pelo reconhecimento quilombola no sertão baiano.',
      'Forte para minorias, herança africana, trabalho e UFG/UniRV.',
      axisIdBySlug.get('minorias') ?? null,
      JSON.stringify([axisIdBySlug.get('trabalho')].filter(Boolean)),
      b3,
      null,
      JSON.stringify(['quilombo', 'unirv', 'minorias']),
      0,
      1,
      todayIso,
      0,
      now,
      now
    ).lastInsertRowid
  );
  db.prepare('UPDATE book_highlights SET repertoire_id = ? WHERE id = ?').run(r1, h1);
  db.prepare('UPDATE book_highlights SET repertoire_id = ? WHERE id = ?').run(r2, h2);

  const linkEssayRep = db.prepare('INSERT OR IGNORE INTO essay_repertoires (essay_id, repertoire_id, role, created_at) VALUES (?, ?, ?, ?)');
  linkEssayRep.run(e1Id, r4, 'd1', now);
  linkEssayRep.run(e2Id, r1, 'intro', now);
  linkEssayRep.run(e2Id, r2, 'd2', now);
  linkEssayRep.run(lastEssayId, r3, 'intro', now);
  linkEssayRep.run(lastEssayId, r2, 'd1', now);

  const customSessionId = Number(
    db
      .prepare(
        "INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES ('Simulados SAS & Bernoulli', '#FF7A1F', 'clipboard-check', 1, 'custom', 0, 0, ?, ?)"
      )
      .run(now, now).lastInsertRowid
  );

  const ex1 = Number(
    db
      .prepare(
        "INSERT INTO exams (session_id, name, date, status, color, split_mode, notes, duration_sec, created_at, updated_at) VALUES (?, 'Simulado SAS 01 — Dia 1', ?, 'done', '#FF7A1F', 'day', 'Boa gestão de tempo em Linguagens', 17400, ?, ?)"
      )
      .run(customSessionId, addDaysISO(todayIso, -18), now, now).lastInsertRowid
  );
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, ?, NULL, ?)').run(ex1, 'LC', 34, 1, 7800);
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, ?, NULL, ?)').run(ex1, 'CH', 36, 0, 6200);

  const ex2 = Number(
    db
      .prepare(
        "INSERT INTO exams (session_id, name, date, status, color, split_mode, notes, duration_sec, created_at, updated_at) VALUES (?, 'Simulado SAS 02 — Completo', ?, 'done', '#FF7A1F', 'day', 'Evolução forte em Matemática', 32400, ?, ?)"
      )
      .run(customSessionId, addDaysISO(todayIso, -3), now, now).lastInsertRowid
  );
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, ?, NULL, ?)').run(ex2, 'LC', 37, 0, 7200);
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, ?, NULL, ?)').run(ex2, 'CH', 39, 0, 6600);
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, ?, NULL, ?)').run(ex2, 'CN', 31, 2, 8900);
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, ?, NULL, ?)').run(ex2, 'MT', 35, 1, 9700);

  const scheduledDate = addDaysISO(todayIso, 3);
  const exSched = Number(
    db
      .prepare(
        "INSERT INTO exams (session_id, name, date, status, color, split_mode, notes, duration_sec, created_at, updated_at) VALUES (?, 'Simulado SAS 03 — Dia 1', ?, 'scheduled', '#4DA3FF', 'day', 'Simulado agendado', 0, ?, ?)"
      )
      .run(customSessionId, scheduledDate, now, now).lastInsertRowid
  );
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, 0, 0, NULL, 0)').run(exSched, 'LC');
  db.prepare('INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, 0, 0, NULL, 0)').run(exSched, 'CH');
  db.prepare(
    "INSERT INTO events (title, start_date, end_date, all_day, start_time, color, category, linked_type, linked_id, created_at, updated_at) VALUES (?, ?, ?, 0, '08:00', '#4DA3FF', 'simulados', 'exam', ?, ?, ?)"
  ).run('Simulado SAS 03 — Dia 1', scheduledDate, scheduledDate, exSched, now, now);

  const enem2024D1 = db.prepare('SELECT id FROM exams WHERE enem_year = 2024 AND enem_day = 1').get() as { id: number } | undefined;
  const enem2024D2 = db.prepare('SELECT id FROM exams WHERE enem_year = 2024 AND enem_day = 2').get() as { id: number } | undefined;
  if (enem2024D1 && enem2024D2) {
    db.prepare("UPDATE exams SET status = 'done', date = ?, duration_sec = 19200, essay_id = ? WHERE id = ?").run(
      addDaysISO(todayIso, -11),
      lastEssayId,
      enem2024D1.id
    );
    db.prepare("UPDATE essays SET origin = 'enem_past', exam_id = ? WHERE id = ?").run(enem2024D1.id, lastEssayId);
    db.prepare("UPDATE exam_blocks SET correct = 38, tri_score = 684.2 WHERE exam_id = ? AND area = 'LC'").run(enem2024D1.id);
    db.prepare("UPDATE exam_blocks SET correct = 40, tri_score = 721.8 WHERE exam_id = ? AND area = 'CH'").run(enem2024D1.id);

    db.prepare("UPDATE exams SET status = 'done', date = ?, duration_sec = 17500 WHERE id = ?").run(addDaysISO(todayIso, -10), enem2024D2.id);
    db.prepare("UPDATE exam_blocks SET correct = 33, tri_score = 695.4 WHERE exam_id = ? AND area = 'CN'").run(enem2024D2.id);
    db.prepare("UPDATE exam_blocks SET correct = 37, tri_score = 812.6 WHERE exam_id = ? AND area = 'MT'").run(enem2024D2.id);
  }

  db.prepare(
    'INSERT INTO errors (origin, exam_id, area, subject_id, topic, reason, question_note, resolution, reviewed, next_review_date, review_interval_days, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)'
  ).run('Simulado SAS 02', ex2, 'CN', qui, 'Equilíbrio químico e Kc', 'lacuna', 'Errei deslocamento de equilíbrio com variação de temperatura.', 'Reações endotérmicas deslocam para produtos com aumento de T.', todayIso, now, now);
  db.prepare(
    'INSERT INTO errors (origin, exam_id, area, subject_id, topic, reason, question_note, resolution, reviewed, next_review_date, review_interval_days, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 7, ?, ?)'
  ).run('ENEM 2024 · Dia 2', enem2024D2?.id ?? null, 'MT', mat, 'Probabilidade binomial', 'desatencao', 'Esqueci de multiplicar pela combinação dos casos.', 'Aplicar C(n,k) * p^k * (1-p)^(n-k).', todayIso, now, now);

  db.prepare('INSERT INTO library_items (title, subject_id, kind, url_or_path, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    'Fórmulas essenciais de Eletrodinâmica', fis, 'resumo', null, 'U = R · i | P = U · i = R · i² = U² / R | Req série = soma | Req paralelo = produto / soma.', now, now
  );
  db.prepare('INSERT INTO library_items (title, subject_id, kind, url_or_path, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    'Banco de Repertórios Socioculturais ENEM', red, 'nota', null, 'Zygmunt Bauman (Modernidade Líquida) · Hannah Arendt (Banalidade do Mal) · Constituição Federal de 1988 Art. 6º e 205.', now, now
  );

  const insertPractice = db.prepare(
    'INSERT INTO practice_log (date, syllabus_key, subject_id, area, board, source, source_label, total, correct, blank, time_sec, perceived_difficulty, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertPractice.run(todayIso, 'enem:mt:func:exponencial_log', mat, 'MT', 'ENEM', 'lista', 'Lista SAS — Logaritmos', 20, 17, 0, 2700, 3, 'Errei apenas mudança de base em duas questões.', now, now);
  insertPractice.run(addDaysISO(todayIso, -1), 'enem:fis:eletro:circuitos', fis, 'CN', 'ENEM', 'plataforma', 'Banco de Questões — Circuitos', 15, 11, 1, 2100, 4, 'Revisar associação mista de resistores.', now, now);
  insertPractice.run(addDaysISO(todayIso, -22), 'enem:mt:basica:porcentagem', mat, 'MT', 'ENEM', 'lista', 'Bateria de Porcentagem e Juros', 18, 16, 0, 1900, 2, 'Bom ritmo; tópico precisa de reativação rápida.', now, now);
  insertPractice.run(addDaysISO(todayIso, -25), 'enem:qui:geral:estequiometria', qui, 'CN', 'ENEM', 'livro', 'Poliedro — Estequiometria', 12, 9, 0, 1800, 4, 'Praticar rendimento e pureza.', now, now);

  const insertCheckin = db.prepare(
    'INSERT OR IGNORE INTO study_checkins (date, sleep_hours, sleep_quality, energy_level, fatigue_level, bedtime, wake_time, caffeine_late, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertCheckin.run(addDaysISO(todayIso, -18), 5.0, 2, 2, 4, '01:30', '06:30', 1, 'Dormi tarde revisando Física antes do SAS 01', now, now);
  insertCheckin.run(addDaysISO(todayIso, -11), 8.0, 5, 5, 1, '22:30', '06:30', 0, 'Véspera leve e noite completa de sono', now, now);
  insertCheckin.run(addDaysISO(todayIso, -3), 7.5, 4, 4, 2, '23:00', '06:30', 0, 'Bom ritmo antes do SAS 02', now, now);
  insertCheckin.run(todayIso, 7.2, 4, 4, 2, '23:15', '06:30', 0, 'Foco estável pela manhã', now, now);

  db.prepare('INSERT INTO activity_log (ts, entity, entity_id, action, summary) VALUES (?, ?, ?, ?, ?)').run(
    now - 3600_000 * 3, 'essay', lastEssayId, 'create', 'Redação "Caminhos para democratizar o acesso ao ensino técnico" adicionada (920 pts)'
  );
  db.prepare('INSERT INTO activity_log (ts, entity, entity_id, action, summary) VALUES (?, ?, ?, ?, ?)').run(
    now - 3600_000 * 5, 'exam', ex2, 'update', 'Simulado SAS 02 — Completo concluído (142/180 acertos)'
  );
  db.prepare('INSERT INTO change_counter (id, since_backup, last_backup_at) VALUES (1, 14, NULL) ON CONFLICT(id) DO UPDATE SET since_backup = 14').run();
}

function getMonthDaysCount(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function isoDateInMonth(monthKey: string, day: number): string {
  const maxD = getMonthDaysCount(monthKey);
  const safeD = Math.max(1, Math.min(maxD, day));
  return `${monthKey}-${String(safeD).padStart(2, '0')}`;
}

function tsInSaoPaulo(isoDate: string, hour: number, minute = 0): number {
  const hh = String(Math.max(0, Math.min(23, hour))).padStart(2, '0');
  const mm = String(Math.max(0, Math.min(59, minute))).padStart(2, '0');
  return Date.parse(`${isoDate}T${hh}:${mm}:00-03:00`);
}

/**
 * Populates realistic multi-month study data for the dedicated test account `teste.retro`.
 * Strictly idempotent per month key unless force=true. Never deletes real user records.
 */
export function seedMonthlyRecapDemoData(
  db: DbLike,
  monthKeys: string[],
  nowMs: number = Date.now(),
  force = false
): void {
  if (monthKeys.length === 0) return;

  const existingSetting = db
    .prepare("SELECT value FROM settings WHERE key = 'recapDemoSeededMonths'")
    .get() as { value: string } | undefined;
  let seededMonths = new Set<string>();
  if (existingSetting && !force) {
    try {
      const parsed = JSON.parse(existingSetting.value) as string[];
      if (Array.isArray(parsed)) seededMonths = new Set(parsed);
    } catch {
      seededMonths = new Set();
    }
  }

  const targetMonths = force ? [...monthKeys] : monthKeys.filter((m) => !seededMonths.has(m));
  if (targetMonths.length === 0) return;

  // Ensure base subjects & axes exist first
  const subCount = Number((db.prepare('SELECT COUNT(*) as c FROM subjects WHERE deleted_at IS NULL').get() as { c: number }).c);
  if (subCount === 0) {
    ensureInitialData(db, '/tmp');
  }

  const subjectRows = db
    .prepare('SELECT id, name, area FROM subjects WHERE deleted_at IS NULL ORDER BY position ASC, id ASC')
    .all() as Array<{ id: number; name: string; area: string }>;
  const findSub = (needle: string, fallbackArea?: string): number => {
    const low = needle.toLowerCase();
    const byName = subjectRows.find((s) => s.name.toLowerCase().includes(low));
    if (byName) return byName.id;
    if (fallbackArea) {
      const byArea = subjectRows.find((s) => s.area === fallbackArea);
      if (byArea) return byArea.id;
    }
    return subjectRows[0]?.id ?? 1;
  };

  const mat = findSub('matem', 'MT');
  const fis = findSub('físic', 'CN');
  const qui = findSub('quím', 'CN');
  const bio = findSub('biolog', 'CN');
  const his = findSub('hist', 'CH');
  const geo = findSub('geog', 'CH');
  const lin = findSub('linguag', 'LC');
  const red = findSub('reda', 'RED');

  const axisRow = db.prepare('SELECT id FROM axes WHERE deleted_at IS NULL ORDER BY position ASC LIMIT 1').get() as
    | { id: number }
    | undefined;
  const axisId = axisRow?.id ?? null;

  let graderRow = db.prepare('SELECT id FROM essay_graders WHERE deleted_at IS NULL LIMIT 1').get() as
    | { id: number }
    | undefined;
  if (!graderRow) {
    const gId = Number(
      db
        .prepare(
          "INSERT INTO essay_graders (name, type, notes, color, archived, created_at, updated_at) VALUES ('Prof. Camila Soares', 'professor', 'Correção detalhada por competência', '#FF7A1F', 0, ?, ?)"
        )
        .run(nowMs, nowMs).lastInsertRowid
    );
    graderRow = { id: gId };
  }
  const graderId = graderRow.id;

  let customSession = db
    .prepare("SELECT id FROM exam_sessions WHERE kind = 'custom' AND deleted_at IS NULL LIMIT 1")
    .get() as { id: number } | undefined;
  if (!customSession) {
    const sId = Number(
      db
        .prepare(
          "INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES ('Simulados Nexo', '#FF7A1F', 'clipboard-check', 2, 'custom', 0, 0, ?, ?)"
        )
        .run(nowMs, nowMs).lastInsertRowid
    );
    customSession = { id: sId };
  }
  const examSessionId = customSession.id;

  // Ensure demo deck and book exist
  let demoDeck = db
    .prepare("SELECT id FROM flashcard_decks WHERE title = 'Revisão Ativa Demo' AND deleted_at IS NULL LIMIT 1")
    .get() as { id: number } | undefined;
  if (!demoDeck) {
    const dId = Number(
      db
        .prepare(
          "INSERT INTO flashcard_decks (title, description, area, board, subject_id, color, created_at, updated_at) VALUES ('Revisão Ativa Demo', 'Baralho de demonstração para a retrospectiva', 'CN', 'ENEM', ?, '#06B6D4', ?, ?)"
        )
        .run(bio, nowMs, nowMs).lastInsertRowid
    );
    demoDeck = { id: dId };
  }
  const deckId = demoDeck.id;

  let demoCards = db
    .prepare('SELECT id FROM flashcards WHERE deck_id = ? AND deleted_at IS NULL')
    .all(deckId) as Array<{ id: number }>;
  if (demoCards.length < 8) {
    const insertCard = db.prepare(
      'INSERT INTO flashcards (deck_id, front, back, ease_factor, interval_days, repetitions, lapses, next_review_date, created_at, updated_at) VALUES (?, ?, ?, 2.5, 24, 5, 0, ?, ?, ?)'
    );
    const sampleCards = [
      ['Fórmula de Bhaskara', 'x = (-b ± √Δ) / 2a'],
      ['Equação fundamental da ondulatória', 'v = λ · f'],
      ['Organela responsável pela síntese proteica', 'Ribossomo'],
      ['Art. 205 da CF/88', 'Educação como direito de todos e dever do Estado'],
      ['Primeira Lei de Ohm', 'U = R · i'],
      ['Estequiometria: rendimento real', 'Real = Teórico × (% / 100)'],
      ['Guerra Fria: Plano Marshall', 'Reconstrução econômica da Europa Ocidental'],
      ['Competência 5 da Redação ENEM', 'Agente, ação, meio, finalidade e detalhamento'],
    ];
    for (const [f, b] of sampleCards) {
      insertCard.run(deckId, f, b, isoDateInMonth(monthKeys[monthKeys.length - 1], 25), nowMs, nowMs);
    }
    demoCards = db
      .prepare('SELECT id FROM flashcards WHERE deck_id = ? AND deleted_at IS NULL')
      .all(deckId) as Array<{ id: number }>;
  }

  let demoBook = db
    .prepare("SELECT id FROM books WHERE title = 'Vidas Secas' AND deleted_at IS NULL LIMIT 1")
    .get() as { id: number } | undefined;
  if (!demoBook) {
    const bId = Number(
      db
        .prepare(
          "INSERT INTO books (title, author, subject_id, total_pages, current_page, status, color, notes, created_at, updated_at) VALUES ('Vidas Secas', 'Graciliano Ramos', ?, 176, 176, 'finished', '#0EA5E9', 'Leitura clássica para repertório', ?, ?)"
        )
        .run(lin, nowMs, nowMs).lastInsertRowid
    );
    demoBook = { id: bId };
  }
  const bookId = demoBook.id;

  const insertSession = db.prepare(
    'INSERT INTO study_sessions (subject_id, started_at, ended_at, duration_sec, study_day, note, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertPractice = db.prepare(
    'INSERT INTO practice_log (date, subject_id, area, board, source, source_label, total, correct, blank, time_sec, perceived_difficulty, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 3, ?, ?, ?)'
  );
  const insertEssay = db.prepare(
    'INSERT INTO essays (theme, done_date, graded_date, grader_id, c1, c2, c3, c4, c5, total, status, comment, tags, time_spent_sec, origin, axis_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertExam = db.prepare(
    "INSERT INTO exams (session_id, name, date, status, color, split_mode, notes, duration_sec, created_at, updated_at) VALUES (?, ?, ?, 'done', '#FF7A1F', 'day', ?, ?, ?, ?)"
  );
  const insertBlock = db.prepare(
    'INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, ?, 0, ?, ?)'
  );
  const insertFlashRev = db.prepare(
    'INSERT INTO flashcard_reviews (card_id, reviewed_at, rating, ease_before, ease_after, interval_before, interval_after, elapsed_ms) VALUES (?, ?, ?, 2.5, 2.6, 7, 14, 4200)'
  );
  const insertContentRev = db.prepare(
    `INSERT INTO content_reviews (title, subject_id, board, area, last_total_questions, last_correct_questions, last_wrong_questions, last_accuracy_pct, last_feeling, last_reviewed_date, next_review_date, status, created_at, updated_at)
     VALUES (?, ?, 'ENEM', ?, 20, 16, 4, 80, 'bom', ?, ?, 'ativo', ?, ?)`
  );
  const insertContentLog = db.prepare(
    `INSERT INTO content_review_logs (content_review_id, reviewed_date, reviewed_at, total_questions, correct_questions, wrong_questions, accuracy_pct, feeling, ease_before, ease_after, stability_before, stability_after, interval_before, interval_after, next_review_date)
     VALUES (?, ?, ?, 15, 12, 3, 80, 'bom', 2.5, 2.6, 3, 7, 3, 7, ?)`
  );
  const insertError = db.prepare(
    'INSERT INTO errors (origin, area, subject_id, topic, reason, question_note, resolution, reviewed, resolved, next_review_date, review_interval_days, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 7, ?, ?)'
  );
  const insertBookProg = db.prepare(
    'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertHighlight = db.prepare(
    'INSERT INTO book_highlights (book_id, page, quote, comment, tags_json, axes_json, is_favorite, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)'
  );
  const insertRep = db.prepare(
    'INSERT INTO repertoires (title, author_or_source, category, quote_or_summary, usage_hint, axis_id, book_id, tags_json, is_favorite, review_interval_days, next_review_date, review_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 7, ?, 2, ?, ?)'
  );
  const insertTask = db.prepare(
    'INSERT INTO tasks (subject_id, title, date, start_time, duration_min, done, done_at, priority, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertSched = db.prepare(
    "INSERT INTO weekly_schedule_entries (week_start, entry_date, day_of_week, start_time, end_time, title, block_type, subject_id, color, status, created_at, updated_at) VALUES (?, ?, ?, '18:00', '20:00', ?, 'study', ?, '#FF7A1F', ?, ?, ?)"
  );

  // If force=true, clean only demo tag rows inserted by previous demo runs
  if (force) {
    for (const mk of targetMonths) {
      const from = isoDateInMonth(mk, 1);
      const to = isoDateInMonth(mk, getMonthDaysCount(mk));
      const fromTs = tsInSaoPaulo(from, 0, 0);
      const toTs = tsInSaoPaulo(to, 23, 59);
      db.prepare("DELETE FROM study_sessions WHERE study_day BETWEEN ? AND ? AND note LIKE '[demo]%'").run(from, to);
      db.prepare("DELETE FROM practice_log WHERE date BETWEEN ? AND ? AND source_label LIKE '[demo]%'").run(from, to);
      db.prepare("DELETE FROM essays WHERE done_date BETWEEN ? AND ? AND comment LIKE '[demo]%'").run(from, to);
      db.prepare("DELETE FROM exams WHERE date BETWEEN ? AND ? AND notes LIKE '[demo]%'").run(from, to);
      db.prepare('DELETE FROM flashcard_reviews WHERE reviewed_at BETWEEN ? AND ?').run(fromTs, toTs);
      db.prepare("DELETE FROM content_reviews WHERE title LIKE '[demo]%' AND last_reviewed_date BETWEEN ? AND ?").run(from, to);
      db.prepare("DELETE FROM errors WHERE created_at BETWEEN ? AND ? AND origin LIKE '[demo]%'").run(fromTs, toTs);
      db.prepare("DELETE FROM book_progress_events WHERE event_date BETWEEN ? AND ? AND note LIKE '[demo]%'").run(from, to);
      db.prepare("DELETE FROM book_highlights WHERE created_at BETWEEN ? AND ? AND comment LIKE '[demo]%'").run(fromTs, toTs);
      db.prepare("DELETE FROM repertoires WHERE created_at BETWEEN ? AND ? AND usage_hint LIKE '[demo]%'").run(fromTs, toTs);
      db.prepare("DELETE FROM tasks WHERE date BETWEEN ? AND ? AND title LIKE '[demo]%'").run(from, to);
      db.prepare("DELETE FROM weekly_schedule_entries WHERE entry_date BETWEEN ? AND ? AND title LIKE '[demo]%'").run(from, to);
    }
  }

  const subjectsCycle = [
    { id: mat, area: 'MT', label: 'Matemática' },
    { id: fis, area: 'CN', label: 'Física' },
    { id: qui, area: 'CN', label: 'Química' },
    { id: bio, area: 'CN', label: 'Biologia' },
    { id: his, area: 'CH', label: 'História' },
    { id: red, area: 'RED', label: 'Redação' },
    { id: lin, area: 'LC', label: 'Linguagens' },
    { id: geo, area: 'CH', label: 'Geografia' },
  ];

  const tx = db.transaction(() => {
    targetMonths.forEach((monthKey, mIdx) => {
      // Progressive intensity so the newest month shows clear evolution!
      const intensity = Math.min(2, mIdx); // 0 = oldest, 1 = mid, 2 = latest
      const maxD = getMonthDaysCount(monthKey);
      const activeDayLimit = intensity === 2 ? 23 : intensity === 1 ? 18 : 14;

      // 1. Study sessions with realistic streaks & gaps + varied times (morning/afternoon/night)
      let dayCounter = 0;
      for (let d = 1; d <= maxD; d++) {
        // Intentional gaps for realistic heatmap
        if (d % 7 === 0 || (intensity === 0 && d % 5 === 0) || dayCounter >= activeDayLimit) continue;
        dayCounter += 1;
        const iso = isoDateInMonth(monthKey, d);
        const sessionsToday = d % 3 === 0 ? 2 : 1;

        for (let s = 0; s < sessionsToday; s++) {
          const pick = subjectsCycle[(d + s * 2 + mIdx) % (intensity === 2 ? 7 : 6)]; // leave Geografia less studied as forgotten subject
          const durMin = s === 0 ? 80 + ((d * 13) % 65) + intensity * 15 : 55 + ((d * 7) % 45);
          const durSec = durMin * 60;
          const startHour = d % 4 === 0 ? 7 : d % 4 === 1 ? 14 : d % 4 === 2 ? 19 : 21;
          const startedAt = tsInSaoPaulo(iso, startHour, s === 0 ? 0 : 40);
          insertSession.run(pick.id, startedAt, startedAt + durSec * 1000, durSec, iso, `[demo] Estudo focado ${pick.label}`, 'timer', nowMs, nowMs);
        }
      }

      // One marathon session in latest month
      if (intensity === 2) {
        const mIso = isoDateInMonth(monthKey, 16);
        const sAt = tsInSaoPaulo(mIso, 18, 30);
        const mDur = 3 * 3600 + 25 * 60;
        insertSession.run(mat, sAt, sAt + mDur * 1000, mDur, mIso, '[demo] Maratona de Geometria e Funções', 'timer', nowMs, nowMs);
      }

      // 2. Practice log (weekly evolution)
      const qSpecs = [
        { day: 4, sub: mat, area: 'MT', total: 35 + intensity * 10, correct: 24 + intensity * 9 },
        { day: 11, sub: fis, area: 'CN', total: 30 + intensity * 10, correct: 19 + intensity * 9 },
        { day: 18, sub: bio, area: 'CN', total: 40 + intensity * 10, correct: 31 + intensity * 8 },
        { day: 25, sub: qui, area: 'CN', total: 35 + intensity * 10, correct: 23 + intensity * 10 },
      ];
      for (const qs of qSpecs) {
        const qIso = isoDateInMonth(monthKey, qs.day);
        insertPractice.run(
          qIso,
          qs.sub,
          qs.area,
          'ENEM',
          'lista',
          `[demo] Lista ${qs.area} ${monthKey}`,
          qs.total,
          Math.min(qs.total, qs.correct),
          qs.total * 130,
          'Prática mensal de demonstração',
          nowMs,
          nowMs
        );
      }

      // 3. Simulados / Provas
      const ex1Iso = isoDateInMonth(monthKey, 12);
      const ex1Id = Number(
        insertExam.run(examSessionId, `Simulado Nexo ${monthKey} — Completo`, ex1Iso, `[demo] Simulado mensal ${monthKey}`, 18200, nowMs, nowMs).lastInsertRowid
      );
      insertBlock.run(ex1Id, 'LC', 31 + intensity * 3, 610 + intensity * 26, 6200);
      insertBlock.run(ex1Id, 'CH', 33 + intensity * 2, 640 + intensity * 24, 5900);
      insertBlock.run(ex1Id, 'CN', 26 + intensity * 4, 625 + intensity * 32, 6800);
      insertBlock.run(ex1Id, 'MT', 29 + intensity * 4, 710 + intensity * 38, 7200);

      if (intensity >= 1) {
        const ex2Iso = isoDateInMonth(monthKey, 24);
        const ex2Id = Number(
          insertExam.run(examSessionId, `Simulado Revisão ${monthKey} — Dia 2`, ex2Iso, `[demo] Dia 2 extra ${monthKey}`, 17100, nowMs, nowMs).lastInsertRowid
        );
        insertBlock.run(ex2Id, 'CN', 29 + intensity * 3, 650 + intensity * 22, 8100);
        insertBlock.run(ex2Id, 'MT', 32 + intensity * 3, 745 + intensity * 30, 8600);
      }

      // 4. Redações (C1–C5 progression)
      const essayThemes = [
        'Caminhos para ampliar o acesso à cultura digital no Brasil',
        'Desafios para combater a desinformação científica nas redes',
        'Valorização do trabalho docente e permanência escolar',
      ];
      const baseC = intensity === 0 ? [160, 160, 120, 160, 160] : intensity === 1 ? [160, 180, 160, 160, 180] : [180, 200, 160, 180, 200];
      const essaysCount = intensity === 2 ? 3 : 2;
      for (let e = 0; e < essaysCount; e++) {
        const eIso = isoDateInMonth(monthKey, 6 + e * 9);
        const c1 = baseC[0];
        const c2 = baseC[1];
        const c3 = baseC[2] + (e === essaysCount - 1 ? 20 : 0);
        const c4 = baseC[3];
        const c5 = baseC[4];
        const total = Math.min(1000, c1 + c2 + c3 + c4 + c5);
        insertEssay.run(
          essayThemes[(e + mIdx) % essayThemes.length],
          eIso,
          isoDateInMonth(monthKey, 8 + e * 9),
          graderId,
          c1,
          c2,
          c3,
          c4,
          c5,
          total,
          'graded',
          `[demo] Redação analisada em ${monthKey}`,
          '[]',
          3300,
          'free',
          axisId,
          nowMs,
          nowMs
        );
      }

      // 5. Reviews & Flashcards
      const revCount = 14 + intensity * 12;
      for (let r = 0; r < revCount; r++) {
        const card = demoCards[r % demoCards.length];
        const rIso = isoDateInMonth(monthKey, (r % 26) + 1);
        const rTs = tsInSaoPaulo(rIso, 17, r % 50);
        const rating = r % 5 === 0 && intensity === 0 ? 2 : 3 + (r % 2);
        insertFlashRev.run(card.id, rTs, rating);
      }

      const crId = Number(
        insertContentRev.run(`[demo] Revisão Funções e Gráficos ${monthKey}`, mat, 'MT', isoDateInMonth(monthKey, 15), isoDateInMonth(monthKey, 25), nowMs, nowMs).lastInsertRowid
      );
      for (let cl = 0; cl < 3 + intensity * 2; cl++) {
        const clIso = isoDateInMonth(monthKey, 5 + cl * 4);
        insertContentLog.run(crId, clIso, tsInSaoPaulo(clIso, 16, 10), isoDateInMonth(monthKey, 12 + cl * 4));
      }

      // 6. Errors notebook
      const reasons = ['lacuna', 'desatencao', 'tempo', 'interpretacao', 'calculo'];
      const errCount = 5 + intensity * 3;
      for (let er = 0; er < errCount; er++) {
        const erIso = isoDateInMonth(monthKey, 3 + ((er * 3) % 24));
        const erTs = tsInSaoPaulo(erIso, 20, 15);
        const resolved = er < errCount - 2 ? 1 : 0;
        insertError.run(
          `[demo] Simulado ${monthKey}`,
          subjectsCycle[er % 4].area,
          subjectsCycle[er % 4].id,
          `Tópico ${er + 1} (${monthKey})`,
          reasons[er % reasons.length],
          'Questão revisada no modo de demonstração.',
          'Refeita e compreendida passo a passo.',
          resolved,
          resolved,
          isoDateInMonth(monthKey, 27),
          erTs,
          erTs
        );
      }

      // 7. Reading & Repertoires
      const pagesDelta = 48 + intensity * 38;
      insertBookProg.run(bookId, isoDateInMonth(monthKey, 14), 0, pagesDelta, pagesDelta, 'fisico', `[demo] Leitura ${monthKey}`, nowMs);
      const hTs = tsInSaoPaulo(isoDateInMonth(monthKey, 14), 21, 0);
      insertHighlight.run(bookId, 42 + intensity * 12, 'A linguagem molda o acesso à cidadania.', `[demo] Destaque ${monthKey}`, '["cidadania"]', '[]', hTs, hTs);
      insertRep.run(
        `Repertório ${monthKey} — Hannah Arendt`,
        'As Origens do Totalitarismo',
        'filosofo',
        'A banalidade do mal ajuda a analisar naturalizações de injustiças sociais.',
        `[demo] Usar em D1/D2 (${monthKey})`,
        axisId,
        bookId,
        '["filosofia"]',
        isoDateInMonth(monthKey, 26),
        hTs,
        hTs
      );

      // 8. Planning (tasks & schedule entries)
      const tTotal = 8 + intensity * 4;
      for (let t = 0; t < tTotal; t++) {
        const tIso = isoDateInMonth(monthKey, 2 + ((t * 2) % 25));
        const done = t < tTotal - 2 ? 1 : 0;
        insertTask.run(
          subjectsCycle[t % subjectsCycle.length].id,
          `[demo] Tarefa ${t + 1} — ${monthKey}`,
          tIso,
          '09:00',
          45,
          done,
          done ? tsInSaoPaulo(tIso, 10, 0) : null,
          'medium',
          t,
          nowMs,
          nowMs
        );
        insertSched.run(
          isoDateInMonth(monthKey, Math.max(1, 2 + ((t * 2) % 25) - 2)),
          tIso,
          (t % 6) + 1,
          `[demo] Bloco ${subjectsCycle[t % subjectsCycle.length].label}`,
          subjectsCycle[t % subjectsCycle.length].id,
          done ? 'done' : 'pending',
          nowMs,
          nowMs
        );
      }

      seededMonths.add(monthKey);
    });

    db.prepare(
      'INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
    ).run('recapDemoSeededMonths', JSON.stringify(Array.from(seededMonths).sort()), nowMs);
  });

  tx();
}

