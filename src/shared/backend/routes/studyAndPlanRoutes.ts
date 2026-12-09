import { z } from 'zod';
import { logActivity } from '../schema.ts';
import { getBackupStatus, getSettingValue } from '../backup.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import {
  TIMER_GRACE_PERIOD_MS,
  addDaysISO,
  computeDaysDiff,
  computeStudyDay,
  formatDateISO,
  formatEssayScore,
  getHeatmapLevel,
  getMonthBounds,
  getWeekBounds,
  parseDateISO,
  sessionsOverlap,
  splitSessionAcrossRollover,
  taskOccursOnDate,
} from '../../rules.ts';
import { computeRequiredReadingPace } from '../../readingAnalytics.ts';
import { computeMilestoneSummary } from '../../milestones.ts';
import { computeGamificationSummary } from '../../gamification.ts';
import { computeStudyStreakSummary } from '../../studyStreak.ts';
import type {
  Book,
  ContinuousGraceState,
  DashboardGreetingContext,
  EnemArea,
  ExamArea,
  ExamBoard,
  ReadingMedium,
  RepeatRule,
} from '../../types.ts';
import { buildReadingStatsData } from './readingAndRepertoireRoutes.ts';

function ok<T>(data: T) {
  return data;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function registerStudyAndPlanRoutes(router: AppRouterLike, db: DbLike, platform: BackendPlatform) {
  const getRollover = () => getSettingValue<number>(db, 'rolloverHour', 5);

  function buildMilestoneSummary(refTodayIso?: string) {
    const todayIso = refTodayIso || computeStudyDay(Date.now(), getRollover());
    const start14d = addDaysISO(todayIso, -13);
    const subjectRows = db
      .prepare(
        `SELECT s.id as subjectId, s.name, s.color, s.area, COALESCE(SUM(ss.duration_sec), 0) as seconds
         FROM subjects s
         LEFT JOIN study_sessions ss ON ss.subject_id = s.id AND ss.deleted_at IS NULL
         WHERE s.deleted_at IS NULL
         GROUP BY s.id
         ORDER BY seconds DESC, s.position ASC`
      )
      .all() as Array<{ subjectId: number; name: string; color: string; area: string; seconds: number }>;

    const totalStudySec = subjectRows.reduce((acc, r) => acc + Math.max(0, Number(r.seconds || 0)), 0);
    const recent14Row = db
      .prepare(
        `SELECT COALESCE(SUM(ss.duration_sec), 0) as s
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ?`
      )
      .get(start14d, todayIso) as { s: number } | undefined;

    const equippedMilestoneId = getSettingValue<string | null>(db, 'equippedMilestoneId', null);
    const seenMilestoneIds = getSettingValue<string[]>(db, 'seenMilestoneIds', []);

    return computeMilestoneSummary({
      totalStudySec,
      recent14dStudySec: Number(recent14Row?.s || 0),
      subjectTotals: subjectRows,
      equippedMilestoneId,
      seenMilestoneIds: Array.isArray(seenMilestoneIds) ? seenMilestoneIds : [],
    });
  }

  function buildStudyStreakSummary(refTodayIso?: string) {
    const todayIso = refTodayIso || computeStudyDay(Date.now(), getRollover());
    const minStreakMinutes = getSettingValue<number>(db, 'minStreakMinutes', 15);
    const dayTotals = db
      .prepare(
        `SELECT ss.study_day, SUM(ss.duration_sec) as total_sec
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL
         GROUP BY ss.study_day
         ORDER BY ss.study_day ASC`
      )
      .all() as Array<{ study_day: string; total_sec: number }>;
    const dayOffRows = db.prepare('SELECT date FROM day_offs').all() as Array<{ date: string }>;

    return computeStudyStreakSummary({
      todayIso,
      minStreakMinutes,
      dayTotals,
      dayOffDates: dayOffRows.map((d) => d.date),
    });
  }

  function buildGamificationSummary(refTodayIso?: string) {
    const todayIso = refTodayIso || computeStudyDay(Date.now(), getRollover());
    const weekStart = addDaysISO(todayIso, -6);
    const wb = getWeekBounds(todayIso);
    const weekStartMs = parseDateISO(wb.from).getTime();

    const ms = buildMilestoneSummary(todayIso);
    const todayStudySec = Number(
      (
        db
          .prepare('SELECT COALESCE(SUM(duration_sec), 0) as s FROM study_sessions WHERE deleted_at IS NULL AND study_day = ?')
          .get(todayIso) as { s: number } | undefined
      )?.s ?? 0
    );
    const weekStudySec = Number(
      (
        db
          .prepare('SELECT COALESCE(SUM(duration_sec), 0) as s FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ?')
          .get(wb.from, wb.to) as { s: number } | undefined
      )?.s ?? 0
    );
    const weekActiveDays = Number(
      (
        db
          .prepare('SELECT COUNT(DISTINCT study_day) as c FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ? AND duration_sec >= 300')
          .get(wb.from, wb.to) as { c: number } | undefined
      )?.c ?? 0
    );
    const consistency = computeHourlyAndConsistency(wb.from, wb.to, todayIso);

    const readingStats = buildReadingStatsData(db, todayIso, 30);
    const pagesRow = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN bpe.delta_pages > 0 THEN bpe.delta_pages ELSE 0 END), 0) as total_pages
         FROM book_progress_events bpe
         JOIN books b ON b.id = bpe.book_id
         WHERE b.deleted_at IS NULL`
      )
      .get() as { total_pages: number } | undefined;
    const pagesFallbackRow = db
      .prepare('SELECT COALESCE(SUM(current_page), 0) as s FROM books WHERE deleted_at IS NULL')
      .get() as { s: number } | undefined;
    const pagesReadTotal = Math.max(Number(pagesRow?.total_pages ?? 0), Number(pagesFallbackRow?.s ?? 0));
    const booksDoneCount = Number(
      (
        db
          .prepare("SELECT COUNT(*) as c FROM books WHERE deleted_at IS NULL AND status = 'done'")
          .get() as { c: number } | undefined
      )?.c ?? 0
    );
    const highlightsCount = Number(
      (
        db
          .prepare(
            'SELECT COUNT(*) as c FROM book_highlights bh JOIN books b ON b.id = bh.book_id WHERE bh.deleted_at IS NULL AND b.deleted_at IS NULL'
          )
          .get() as { c: number } | undefined
      )?.c ?? 0
    );

    const essayRows = db
      .prepare(
        `SELECT id, exam_board, max_score, total, status, done_date
         FROM essays WHERE deleted_at IS NULL`
      )
      .all() as Array<{
      id: number;
      exam_board: string | null;
      max_score: number | null;
      total: number | null;
      status: string;
      done_date: string;
    }>;
    const gradedEssays = essayRows.filter((e) => e.status === 'graded' || e.status === 'zero');
    const weekEssaysCount = essayRows.filter((e) => e.done_date >= weekStart && e.done_date <= todayIso).length;
    const bestEssayNormalizedPct = gradedEssays.reduce((max, e) => {
      const mScore = Math.max(1, Number(e.max_score || 1000));
      const pct = e.total !== null && e.total !== undefined ? Math.round((Number(e.total) / mScore) * 100) : 0;
      return Math.max(max, pct);
    }, 0);
    const essayBoardsPracticedCount = new Set(essayRows.map((e) => e.exam_board || 'ENEM')).size;

    const essayRepStats = db
      .prepare(
        `SELECT COUNT(*) as links_count, COUNT(DISTINCT er.essay_id) as essays_count
         FROM essay_repertoires er
         JOIN essays e ON e.id = er.essay_id
         WHERE e.deleted_at IS NULL`
      )
      .get() as { links_count: number; essays_count: number } | undefined;

    const doneExams = db
      .prepare(
        `SELECT e.id, e.date,
                COALESCE(SUM(b.correct), 0) as correct,
                COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))), 0) as valid_q
         FROM exams e
         LEFT JOIN exam_blocks b ON b.exam_id = e.id
         WHERE e.deleted_at IS NULL AND e.status = 'done'
         GROUP BY e.id`
      )
      .all() as Array<{ id: number; date: string; correct: number; valid_q: number }>;

    const examsDoneCount = doneExams.length;
    const weekExamsCount = doneExams.filter((ex) => ex.date >= weekStart && ex.date <= todayIso).length;
    const totalCorrectAnswers = doneExams.reduce((acc, ex) => acc + Number(ex.correct || 0), 0);
    const examPcts = doneExams
      .filter((ex) => ex.valid_q > 0)
      .map((ex) => Math.round((Number(ex.correct) / Number(ex.valid_q)) * 100));
    const bestExamAccuracyPct = examPcts.length > 0 ? Math.max(...examPcts) : 0;
    const avgExamAccuracyPct =
      examPcts.length > 0 ? Math.round(examPcts.reduce((a, b) => a + b, 0) / examPcts.length) : null;

    const repertoiresCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM repertoires WHERE deleted_at IS NULL').get() as { c: number } | undefined)
        ?.c ?? 0
    );
    const repertoireReviewsCount = Number(
      (
        db
          .prepare(
            'SELECT COUNT(*) as c FROM repertoire_reviews rr JOIN repertoires r ON r.id = rr.repertoire_id WHERE r.deleted_at IS NULL'
          )
          .get() as { c: number } | undefined
      )?.c ?? 0
    );
    const weekRepReviews = Number(
      (
        db
          .prepare(
            'SELECT COUNT(*) as c FROM repertoire_reviews rr JOIN repertoires r ON r.id = rr.repertoire_id WHERE r.deleted_at IS NULL AND rr.reviewed_at >= ?'
          )
          .get(weekStartMs) as { c: number } | undefined
      )?.c ?? 0
    );
    const errorsReviewedCount = Number(
      (
        db
          .prepare('SELECT COALESCE(SUM(reviewed), 0) as c FROM errors WHERE deleted_at IS NULL')
          .get() as { c: number } | undefined
      )?.c ?? 0
    );
    const weekErrReviews = Number(
      (
        db
          .prepare('SELECT COUNT(*) as c FROM errors WHERE deleted_at IS NULL AND reviewed > 0 AND updated_at >= ?')
          .get(weekStartMs) as { c: number } | undefined
      )?.c ?? 0
    );

    const tasksDoneCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM tasks WHERE deleted_at IS NULL AND done = 1').get() as { c: number } | undefined)
        ?.c ?? 0
    );
    const todayTasksList = getTasksForDate(todayIso);
    const todayTasksDoneCount = todayTasksList.filter((t) => t.done === 1).length;

    const goalRows = db
      .prepare('SELECT target_value, current_value FROM goals WHERE deleted_at IS NULL AND active = 1')
      .all() as Array<{ target_value: number; current_value: number }>;
    const goalsCompletedCount = goalRows.filter((g) => g.target_value > 0 && g.current_value >= g.target_value).length;
    const goalsAvgPct =
      goalRows.length > 0
        ? Math.round(
            goalRows.reduce((acc, g) => acc + Math.min(100, (g.current_value / Math.max(1, g.target_value)) * 100), 0) /
              goalRows.length
          )
        : 0;

    const checkinsCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM study_checkins').get() as { c: number } | undefined)?.c ?? 0
    );
    const todayHasCheckin = Boolean(db.prepare('SELECT 1 FROM study_checkins WHERE date = ?').get(todayIso));

    return computeGamificationSummary({
      totalStudySec: ms.totalStudySec,
      todayStudySec,
      weekStudySec,
      subjectsTrackedCount: ms.subjectsTrackedCount,
      streakDays: consistency.consistencyStats.currentStreak,
      weekActiveDays,
      pagesReadTotal,
      todayPagesRead: readingStats.kpis.pagesToday,
      weekPagesRead: readingStats.kpis.pagesWeek,
      booksDoneCount,
      highlightsCount,
      readingStreakDays: readingStats.kpis.currentStreak,
      essaysGradedCount: gradedEssays.length,
      weekEssaysCount,
      bestEssayNormalizedPct,
      essayBoardsPracticedCount,
      essayRepertoireLinksCount: Number(essayRepStats?.links_count ?? 0),
      essaysWithRepertoireCount: Number(essayRepStats?.essays_count ?? 0),
      examsDoneCount,
      weekExamsCount,
      totalCorrectAnswers,
      bestExamAccuracyPct,
      avgExamAccuracyPct,
      repertoiresCount,
      repertoireReviewsCount,
      errorsReviewedCount,
      weekReviewsCount: weekRepReviews + weekErrReviews,
      tasksDoneCount,
      todayTasksDoneCount,
      goalsCompletedCount,
      goalsAvgPct,
      checkinsCount,
      todayHasCheckin,
    });
  }

  router.get('/health', (_req, res) => {
    res.json({ ok: true, time: Date.now(), engine: platform.engineName });
  });

  router.get('/milestones', (_req, res) => {
    res.json({
      ...buildMilestoneSummary(),
      gamification: buildGamificationSummary(),
      studyStreak: buildStudyStreakSummary(),
    });
  });

  router.get('/gamification', (_req, res) => {
    res.json({
      gamification: buildGamificationSummary(),
      milestoneSummary: buildMilestoneSummary(),
      studyStreak: buildStudyStreakSummary(),
    });
  });

  router.post('/milestones/equip', (req, res) => {
    const schema = z.object({
      milestoneId: z.string().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'ID do marco inválido' } });
      return;
    }
    const summaryBefore = buildMilestoneSummary();
    const targetId = parsed.data.milestoneId;
    if (targetId && targetId !== 'none' && !summaryBefore.unlockedIds.includes(targetId)) {
      res.status(400).json({ error: { code: 'LOCKED', message: 'Este marco ainda não foi desbloqueado.' } });
      return;
    }
    const storedVal = targetId === null ? 'none' : targetId;
    const now = Date.now();
    db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    ).run('equippedMilestoneId', JSON.stringify(storedVal), now);
    res.json({
      ...buildMilestoneSummary(),
      gamification: buildGamificationSummary(),
      studyStreak: buildStudyStreakSummary(),
    });
  });

  router.post('/milestones/seen', (req, res) => {
    const summary = buildMilestoneSummary();
    const bodyIds = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : summary.unlockedIds;
    const prevSeen = getSettingValue<string[]>(db, 'seenMilestoneIds', []);
    const merged = Array.from(new Set([...(Array.isArray(prevSeen) ? prevSeen : []), ...bodyIds]));
    db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    ).run('seenMilestoneIds', JSON.stringify(merged), Date.now());
    res.json({ ok: true, seenMilestoneIds: merged });
  });

  router.get('/network-info', async (_req, res) => {
    const info = await platform.getNetworkInfo();
    res.json(info);
  });

  // Settings
  router.get('/settings', (_req, res) => {
    const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    const defaults: Record<string, unknown> = {
      theme: 'dark',
      accentColor: null,
      glassTransparency: 72,
      minStreakMinutes: 15,
      weeklyGoalHours: 30,
      dailyGoalHours: 4,
      rolloverHour: 5,
      pomodoroFocusMin: 50,
      pomodoroShortBreakMin: 10,
      pomodoroLongBreakMin: 25,
      pomodoroCyclesBeforeLong: 4,
      pomodoroAutoStartBreak: false,
      timerSoundEnabled: true,
      showTimerStudicon: true,
      defaultTimerMode: 'stopwatch',
      dockScrollMode: 'static',
      readingCountsTowardStudyGoal: true,
      ignoreLeisureNightReading: false,
      dateHeaderFormat: 'sex-nov-28',
      dateHeaderCustom: '',
      dateHeaderCase: 'title',
      dateHeaderAbbrDot: false,
      masteryMode: 'automatico',
    };
    const obj: Record<string, unknown> = { ...defaults };
    for (const r of rows) {
      if (r.key === 'continuousGraceState') continue;
      obj[r.key] = parseJsonSafe(r.value, r.value);
    }
    const cycles = db.prepare('SELECT * FROM cycles WHERE deleted_at IS NULL ORDER BY active DESC, id DESC').all();
    res.json({ settings: obj, cycles });
  });

  router.patch('/settings', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const now = Date.now();
    const stmt = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    const tx = db.transaction(() => {
      for (const [k, v] of Object.entries(body)) {
        stmt.run(k, JSON.stringify(v), now);
      }
      logActivity(db, 'settings', null, 'update', 'Ajustes do sistema atualizados', false);
    });
    tx();
    res.json({ ok: true });
  });

  // Cycles
  router.post('/cycles', (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      start_date: z.string(),
      end_date: z.string(),
      enem_day1: z.string(),
      enem_day2: z.string(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados do ciclo inválidos' } });
      return;
    }
    const now = Date.now();
    const d = parsed.data;
    const tx = db.transaction(() => {
      if (d.active !== false) {
        db.prepare('UPDATE cycles SET active = 0').run();
      }
      const info = db
        .prepare(
          'INSERT INTO cycles (name, start_date, end_date, enem_day1, enem_day2, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(d.name, d.start_date, d.end_date, d.enem_day1, d.enem_day2, d.active !== false ? 1 : 0, now, now);
      return Number(info.lastInsertRowid);
    });
    const id = tx();
    res.json(db.prepare('SELECT * FROM cycles WHERE id = ?').get(id));
  });

  router.patch('/cycles/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM cycles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ciclo não encontrado' } });
      return;
    }
    const now = Date.now();
    const { name, start_date, end_date, enem_day1, enem_day2, active } = req.body;
    db.prepare(
      'UPDATE cycles SET name = COALESCE(?, name), start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date), enem_day1 = COALESCE(?, enem_day1), enem_day2 = COALESCE(?, enem_day2), active = COALESCE(?, active), updated_at = ? WHERE id = ?'
    ).run(name ?? null, start_date ?? null, end_date ?? null, enem_day1 ?? null, enem_day2 ?? null, active ?? null, now, id);
    res.json(db.prepare('SELECT * FROM cycles WHERE id = ?').get(id));
  });

  // Activity Log
  router.get('/activity', (req, res) => {
    const limit = Math.min(100, Number(req.query.limit) || 30);
    const rows = db.prepare('SELECT * FROM activity_log ORDER BY ts DESC, id DESC LIMIT ?').all(limit);
    res.json(rows);
  });

  // Global Search (Ctrl+K & Home SearchBar)
  const normSearchStr = (val: unknown): string =>
    String(val ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const matchesSearch = (fields: Array<unknown>, qNorm: string, tokens: string[]): boolean => {
    const joined = fields.map((f) => normSearchStr(f)).join(' ');
    if (!joined.trim()) return false;
    if (joined.includes(qNorm)) return true;
    return tokens.length > 0 && tokens.every((t) => joined.includes(t));
  };

  const makeSnippet = (
    secondaryFields: Array<string | null | undefined>,
    primaryAlreadyMatched: boolean,
    qNorm: string,
    tokens: string[]
  ): string | null => {
    for (const raw of secondaryFields) {
      if (!raw) continue;
      const text = String(raw).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const norm = normSearchStr(text);
      const hitExact = norm.indexOf(qNorm);
      let hitIdx = hitExact;
      if (hitIdx < 0) {
        const matchedAll = tokens.length > 0 && tokens.every((t) => norm.includes(t));
        if (!matchedAll) continue;
        hitIdx = norm.indexOf(tokens[0]);
      }
      if (hitIdx < 0) continue;
      const start = Math.max(0, hitIdx - 28);
      const end = Math.min(text.length, hitIdx + 64);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < text.length ? '…' : '';
      return `${prefix}${text.slice(start, end)}${suffix}`;
    }
    if (!primaryAlreadyMatched) return null;
    return null;
  };

  router.get('/search', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({
        subjects: [],
        essays: [],
        exams: [],
        exam_sessions: [],
        tasks: [],
        events: [],
        ddays: [],
        goals: [],
        graders: [],
        books: [],
        highlights: [],
        repertoires: [],
        axes: [],
        errors: [],
        library: [],
        checkins: [],
        study_sessions: [],
        day_offs: [],
      });
      return;
    }

    const qNorm = normSearchStr(q).replace(/\s+/g, ' ').trim();
    const tokens = qNorm.split(' ').filter(Boolean);
    const MAX_PER_GROUP = 15;

    const subjectsAll = db
      .prepare('SELECT id, name, color, area FROM subjects WHERE deleted_at IS NULL ORDER BY position ASC, name ASC')
      .all() as Array<{ id: number; name: string; color: string; area: string }>;
    const subjects = subjectsAll
      .filter((s) => matchesSearch([s.name, s.area], qNorm, tokens))
      .slice(0, MAX_PER_GROUP);

    const essaysAll = db
      .prepare(
        `SELECT e.id, e.theme, e.essay_title, e.exam_board, e.max_score, e.total, e.done_date, e.status,
                e.comment, e.zero_reason, e.c1_comment, e.c2_comment, e.c3_comment, e.c4_comment, e.c5_comment,
                e.tags, e.origin, g.name as grader_name
         FROM essays e
         LEFT JOIN essay_graders g ON g.id = e.grader_id
         WHERE e.deleted_at IS NULL
         ORDER BY e.done_date DESC, e.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const essays = essaysAll
      .filter((e) =>
        matchesSearch(
          [
            e.theme,
            e.essay_title,
            e.comment,
            e.zero_reason,
            e.c1_comment,
            e.c2_comment,
            e.c3_comment,
            e.c4_comment,
            e.c5_comment,
            e.tags,
            e.origin,
            e.exam_board,
            e.grader_name,
          ],
          qNorm,
          tokens
        )
      )
      .slice(0, MAX_PER_GROUP)
      .map((e) => ({
        id: Number(e.id),
        theme: String(e.theme),
        essay_title: e.essay_title ? String(e.essay_title) : null,
        exam_board: e.exam_board ? String(e.exam_board) : null,
        max_score: e.max_score !== null && e.max_score !== undefined ? Number(e.max_score) : null,
        total: e.total !== null && e.total !== undefined ? Number(e.total) : null,
        done_date: String(e.done_date),
        status: e.status ? String(e.status) : undefined,
        grader_name: e.grader_name ? String(e.grader_name) : null,
        snippet: makeSnippet(
          [
            e.essay_title as string | null,
            e.comment as string | null,
            e.zero_reason as string | null,
            e.c1_comment as string | null,
            e.c2_comment as string | null,
            e.c3_comment as string | null,
            e.c4_comment as string | null,
            e.c5_comment as string | null,
            e.grader_name as string | null,
          ],
          matchesSearch([e.theme], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const examsAll = db
      .prepare(
        `SELECT id, session_id, name, date, status, exam_board, shift_kind, exam_edition,
                enem_year, enem_day, notes, booklet_color, application_type, foreign_language,
                fuvest_phase, fuvest_format, fuvest_booklet, fuvest_career, fuvest_is_simulado
         FROM exams WHERE deleted_at IS NULL ORDER BY date DESC, id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const exams = examsAll
      .filter((ex) =>
        matchesSearch(
          [
            ex.name,
            ex.notes,
            ex.exam_board,
            ex.exam_edition,
            ex.enem_year,
            ex.booklet_color,
            ex.application_type,
            ex.foreign_language,
            ex.shift_kind,
            ex.fuvest_phase,
            ex.fuvest_booklet,
            ex.fuvest_career,
          ],
          qNorm,
          tokens
        )
      )
      .slice(0, MAX_PER_GROUP)
      .map((ex) => ({
        id: Number(ex.id),
        session_id: Number(ex.session_id),
        name: String(ex.name),
        date: String(ex.date),
        status: ex.status ? String(ex.status) : undefined,
        exam_board: ex.exam_board ? String(ex.exam_board) : null,
        shift_kind: ex.shift_kind ? String(ex.shift_kind) : null,
        exam_edition: ex.exam_edition ? String(ex.exam_edition) : null,
        fuvest_phase: ex.fuvest_phase ? String(ex.fuvest_phase) : null,
        fuvest_format: ex.fuvest_format ? String(ex.fuvest_format) : null,
        enem_year: ex.enem_year !== null && ex.enem_year !== undefined ? Number(ex.enem_year) : null,
        enem_day: ex.enem_day !== null && ex.enem_day !== undefined ? Number(ex.enem_day) : null,
        snippet: makeSnippet(
          [
            ex.notes as string | null,
            ex.booklet_color as string | null,
            ex.fuvest_booklet as string | null,
            ex.fuvest_career as string | null,
            ex.application_type as string | null,
            ex.foreign_language as string | null,
          ],
          matchesSearch([ex.name], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const examSessionsAll = db
      .prepare('SELECT id, name, color, kind FROM exam_sessions WHERE deleted_at IS NULL AND archived = 0 ORDER BY position ASC, id DESC')
      .all() as Array<{ id: number; name: string; color: string; kind: string }>;
    const exam_sessions = examSessionsAll
      .filter((es) => matchesSearch([es.name, es.kind], qNorm, tokens))
      .slice(0, MAX_PER_GROUP);

    const tasksAll = db
      .prepare(
        `SELECT t.id, t.subject_id, t.title, t.date, t.start_time, t.done, t.notes,
                s.name as subject_name, s.color as subject_color
         FROM tasks t
         LEFT JOIN subjects s ON s.id = t.subject_id
         WHERE t.deleted_at IS NULL
         ORDER BY t.done ASC, t.date DESC, t.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const tasks = tasksAll
      .filter((t) => matchesSearch([t.title, t.notes, t.subject_name, t.date, t.start_time], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((t) => ({
        id: Number(t.id),
        subject_id: t.subject_id !== null && t.subject_id !== undefined ? Number(t.subject_id) : undefined,
        title: String(t.title),
        date: String(t.date),
        start_time: t.start_time ? String(t.start_time) : null,
        done: Number(t.done || 0),
        subject_name: t.subject_name ? String(t.subject_name) : null,
        subject_color: t.subject_color ? String(t.subject_color) : null,
        snippet: makeSnippet([t.notes as string | null], matchesSearch([t.title], qNorm, tokens), qNorm, tokens),
      }));

    const eventsAll = db
      .prepare('SELECT id, title, start_date, end_date, start_time, category, color, notes FROM events WHERE deleted_at IS NULL ORDER BY start_date DESC, id DESC')
      .all() as Array<Record<string, unknown>>;
    const events = eventsAll
      .filter((ev) => matchesSearch([ev.title, ev.notes, ev.category, ev.start_date], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((ev) => ({
        id: Number(ev.id),
        title: String(ev.title),
        start_date: String(ev.start_date),
        end_date: ev.end_date ? String(ev.end_date) : undefined,
        start_time: ev.start_time ? String(ev.start_time) : null,
        category: String(ev.category),
        color: String(ev.color),
        snippet: makeSnippet([ev.notes as string | null], matchesSearch([ev.title], qNorm, tokens), qNorm, tokens),
      }));

    const ddaysAll = db
      .prepare('SELECT id, title, date, color, pinned FROM ddays WHERE deleted_at IS NULL AND archived = 0 ORDER BY date ASC')
      .all() as Array<{ id: number; title: string; date: string; color: string; pinned: number }>;
    const ddays = ddaysAll
      .filter((d) => matchesSearch([d.title, d.date], qNorm, tokens))
      .slice(0, MAX_PER_GROUP);

    const goalsAll = db
      .prepare('SELECT id, title, kind, target_value, current_value, unit, active FROM goals WHERE deleted_at IS NULL ORDER BY active DESC, id DESC')
      .all() as Array<{ id: number; title: string; kind: string; target_value: number; current_value: number; unit: string; active: number }>;
    const goals = goalsAll
      .filter((g) => matchesSearch([g.title, g.kind, g.unit], qNorm, tokens))
      .slice(0, MAX_PER_GROUP);

    const gradersAll = db
      .prepare('SELECT id, name, type, color, notes FROM essay_graders WHERE deleted_at IS NULL AND archived = 0 ORDER BY id DESC')
      .all() as Array<{ id: number; name: string; type: string; color: string; notes: string | null }>;
    const graders = gradersAll
      .filter((gr) => matchesSearch([gr.name, gr.type, gr.notes], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((gr) => ({
        ...gr,
        snippet: makeSnippet([gr.notes], matchesSearch([gr.name], qNorm, tokens), qNorm, tokens),
      }));

    const booksAll = db
      .prepare(
        `SELECT id, title, subtitle, author, publisher, genre, notes, review, purpose, subject_id, status, current_page, total_pages
         FROM books WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const books = booksAll
      .filter((b) =>
        matchesSearch([b.title, b.subtitle, b.author, b.publisher, b.genre, b.notes, b.review, b.purpose], qNorm, tokens)
      )
      .slice(0, MAX_PER_GROUP)
      .map((b) => ({
        id: Number(b.id),
        title: String(b.title),
        subtitle: b.subtitle ? String(b.subtitle) : null,
        author: b.author ? String(b.author) : null,
        subject_id: Number(b.subject_id),
        status: b.status ? String(b.status) : undefined,
        current_page: Number(b.current_page || 0),
        total_pages: Number(b.total_pages || 0),
        snippet: makeSnippet(
          [b.subtitle as string | null, b.notes as string | null, b.review as string | null, b.genre as string | null],
          matchesSearch([b.title, b.author], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const highlightsAll = db
      .prepare(
        `SELECT bh.id, bh.book_id, bh.page, bh.chapter, bh.quote, bh.comment, bh.tags_json, b.title as book_title
         FROM book_highlights bh
         JOIN books b ON b.id = bh.book_id
         WHERE bh.deleted_at IS NULL AND b.deleted_at IS NULL
         ORDER BY bh.updated_at DESC, bh.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const highlights = highlightsAll
      .filter((h) => matchesSearch([h.quote, h.comment, h.chapter, h.tags_json, h.book_title], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((h) => ({
        id: Number(h.id),
        book_id: Number(h.book_id),
        page: h.page !== null && h.page !== undefined ? Number(h.page) : null,
        chapter: h.chapter ? String(h.chapter) : null,
        quote: String(h.quote),
        book_title: String(h.book_title),
        snippet: makeSnippet(
          [h.comment as string | null, h.chapter as string | null],
          matchesSearch([h.quote], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const repertoiresAll = db
      .prepare(
        `SELECT r.id, r.title, r.author_or_source as author_source, r.quote_or_summary, r.usage_hint, r.tags_json, r.category, r.axis_id, a.name as axis_name
         FROM repertoires r
         LEFT JOIN axes a ON a.id = r.axis_id
         WHERE r.deleted_at IS NULL
         ORDER BY r.updated_at DESC, r.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const repertoires = repertoiresAll
      .filter((r) =>
        matchesSearch([r.title, r.author_source, r.quote_or_summary, r.usage_hint, r.tags_json, r.category, r.axis_name], qNorm, tokens)
      )
      .slice(0, MAX_PER_GROUP)
      .map((r) => ({
        id: Number(r.id),
        title: String(r.title),
        author_source: r.author_source ? String(r.author_source) : null,
        category: String(r.category),
        axis_id: Number(r.axis_id),
        axis_name: r.axis_name ? String(r.axis_name) : undefined,
        snippet: makeSnippet(
          [r.quote_or_summary as string | null, r.usage_hint as string | null],
          matchesSearch([r.title, r.author_source], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const axesAll = db
      .prepare('SELECT id, name, color, description, keywords_json FROM axes WHERE deleted_at IS NULL ORDER BY position ASC, id ASC')
      .all() as Array<{ id: number; name: string; color: string; description: string | null; keywords_json: string | null }>;
    const axisTopicsAll = db
      .prepare('SELECT axis_id, title, board_hint, notes FROM axis_topics WHERE deleted_at IS NULL')
      .all() as Array<{ axis_id: number; title: string; board_hint: string | null; notes: string | null }>;
    const topicsByAxis = new Map<number, typeof axisTopicsAll>();
    for (const tp of axisTopicsAll) {
      const list = topicsByAxis.get(tp.axis_id) ?? [];
      list.push(tp);
      topicsByAxis.set(tp.axis_id, list);
    }
    const axes = axesAll
      .map((ax) => {
        const childTopics = topicsByAxis.get(ax.id) ?? [];
        const matchedTopic = childTopics.find((t) => matchesSearch([t.title, t.notes, t.board_hint], qNorm, tokens));
        const matchedAxis = matchesSearch([ax.name, ax.description, ax.keywords_json], qNorm, tokens);
        if (!matchedAxis && !matchedTopic) return null;
        return {
          id: ax.id,
          name: ax.name,
          color: ax.color,
          matched_topic: matchedTopic ? matchedTopic.title : null,
          snippet: matchedTopic
            ? `Subtema: ${matchedTopic.title}`
            : makeSnippet([ax.description, ax.keywords_json], matchesSearch([ax.name], qNorm, tokens), qNorm, tokens),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, MAX_PER_GROUP);

    const errorsAll = db
      .prepare('SELECT id, topic, area, origin, board, question_note, resolution, action_plan FROM errors WHERE deleted_at IS NULL ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;
    const errors = errorsAll
      .filter((er) =>
        matchesSearch([er.topic, er.origin, er.area, er.board, er.question_note, er.resolution, er.action_plan], qNorm, tokens)
      )
      .slice(0, MAX_PER_GROUP)
      .map((er) => ({
        id: Number(er.id),
        topic: String(er.topic),
        area: String(er.area),
        origin: String(er.origin),
        board: er.board ? String(er.board) : null,
        snippet: makeSnippet(
          [er.question_note as string | null, er.resolution as string | null, er.action_plan as string | null],
          matchesSearch([er.topic, er.origin], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const libraryAll = db
      .prepare('SELECT id, title, kind, url_or_path, content FROM library_items WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC')
      .all() as Array<Record<string, unknown>>;
    const library = libraryAll
      .filter((l) => matchesSearch([l.title, l.content, l.url_or_path, l.kind], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((l) => ({
        id: Number(l.id),
        title: String(l.title),
        kind: String(l.kind),
        url_or_path: l.url_or_path ? String(l.url_or_path) : null,
        snippet: makeSnippet(
          [l.content as string | null, l.url_or_path as string | null],
          matchesSearch([l.title], qNorm, tokens),
          qNorm,
          tokens
        ),
      }));

    const checkinsAll = db
      .prepare('SELECT date, sleep_hours, energy_level, notes FROM study_checkins ORDER BY date DESC')
      .all() as Array<{ date: string; sleep_hours: number | null; energy_level: number | null; notes: string | null }>;
    const checkins = checkinsAll
      .filter((c) => matchesSearch([c.date, c.notes, 'checkin', 'sono'], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((c) => ({
        ...c,
        snippet: makeSnippet([c.notes], matchesSearch([c.date], qNorm, tokens), qNorm, tokens),
      }));

    const sessionsAll = db
      .prepare(
        `SELECT ss.id, ss.subject_id, ss.study_day, ss.duration_sec, ss.note,
                s.name as subject_name, s.color as subject_color
         FROM study_sessions ss
         LEFT JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND ss.note IS NOT NULL AND trim(ss.note) != ''
         ORDER BY ss.started_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const study_sessions = sessionsAll
      .filter((ss) => matchesSearch([ss.note, ss.subject_name, ss.study_day], qNorm, tokens))
      .slice(0, MAX_PER_GROUP)
      .map((ss) => ({
        id: Number(ss.id),
        subject_id: Number(ss.subject_id),
        subject_name: ss.subject_name ? String(ss.subject_name) : null,
        subject_color: ss.subject_color ? String(ss.subject_color) : null,
        study_day: String(ss.study_day),
        duration_sec: Number(ss.duration_sec),
        note: String(ss.note),
      }));

    const dayOffsAll = db
      .prepare('SELECT date, note FROM day_offs ORDER BY date DESC')
      .all() as Array<{ date: string; note: string | null }>;
    const day_offs = dayOffsAll
      .filter((d) => matchesSearch([d.date, d.note, 'folga', 'dia livre'], qNorm, tokens))
      .slice(0, MAX_PER_GROUP);

    res.json({
      subjects,
      essays,
      exams,
      exam_sessions,
      tasks,
      events,
      ddays,
      goals,
      graders,
      books,
      highlights,
      repertoires,
      axes,
      errors,
      library,
      checkins,
      study_sessions,
      day_offs,
    });
  });

  // Trash (30-day retention)
  const TRASH_TABLES: Record<string, { table: string; labelCol: string; typeLabel: string }> = {
    subjects: { table: 'subjects', labelCol: 'name', typeLabel: 'Matéria' },
    books: { table: 'books', labelCol: 'title', typeLabel: 'Livro' },
    book_highlights: { table: 'book_highlights', labelCol: 'quote', typeLabel: 'Destaque de leitura' },
    repertoires: { table: 'repertoires', labelCol: 'title', typeLabel: 'Repertório' },
    axes: { table: 'axes', labelCol: 'name', typeLabel: 'Eixo temático' },
    study_sessions: { table: 'study_sessions', labelCol: 'study_day', typeLabel: 'Sessão de estudo' },
    tasks: { table: 'tasks', labelCol: 'title', typeLabel: 'Tarefa' },
    events: { table: 'events', labelCol: 'title', typeLabel: 'Evento' },
    essays: { table: 'essays', labelCol: 'theme', typeLabel: 'Redação' },
    essay_graders: { table: 'essay_graders', labelCol: 'name', typeLabel: 'Corretor' },
    exam_sessions: { table: 'exam_sessions', labelCol: 'name', typeLabel: 'Sessão de simulados' },
    exams: { table: 'exams', labelCol: 'name', typeLabel: 'Simulado' },
    errors: { table: 'errors', labelCol: 'topic', typeLabel: 'Erro' },
    practice_log: { table: 'practice_log', labelCol: 'source_label', typeLabel: 'Prática de questões' },
    goals: { table: 'goals', labelCol: 'title', typeLabel: 'Meta' },
    library_items: { table: 'library_items', labelCol: 'title', typeLabel: 'Biblioteca' },
  };

  router.get('/trash', (_req, res) => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const items: Array<{ entity: string; typeLabel: string; id: number; title: string; deleted_at: number }> = [];
    for (const [entity, cfg] of Object.entries(TRASH_TABLES)) {
      db.prepare(`DELETE FROM ${cfg.table} WHERE deleted_at IS NOT NULL AND deleted_at < ?`).run(cutoff);
      const rows = db
        .prepare(`SELECT id, ${cfg.labelCol} as title, deleted_at FROM ${cfg.table} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`)
        .all() as Array<{ id: number; title: string; deleted_at: number }>;
      for (const r of rows) {
        items.push({ entity, typeLabel: cfg.typeLabel, id: r.id, title: r.title || `#${r.id}`, deleted_at: r.deleted_at });
      }
    }
    items.sort((a, b) => b.deleted_at - a.deleted_at);
    res.json(items);
  });

  router.post('/trash/:entity/:id/restore', (req, res) => {
    const cfg = TRASH_TABLES[req.params.entity];
    if (!cfg) {
      res.status(400).json({ error: { code: 'INVALID_ENTITY', message: 'Entidade inválida' } });
      return;
    }
    const id = Number(req.params.id);
    db.prepare(`UPDATE ${cfg.table} SET deleted_at = NULL, updated_at = ? WHERE id = ?`).run(Date.now(), id);
    logActivity(db, req.params.entity, id, 'restore', `${cfg.typeLabel} #${id} restaurado(a) da lixeira`);
    res.json({ ok: true });
  });

  router.delete('/trash/:entity/:id', (req, res) => {
    const cfg = TRASH_TABLES[req.params.entity];
    if (!cfg) {
      res.status(400).json({ error: { code: 'INVALID_ENTITY', message: 'Entidade inválida' } });
      return;
    }
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).run(id);
    logActivity(db, req.params.entity, id, 'purge', `${cfg.typeLabel} #${id} excluído permanentemente`);
    res.json({ ok: true });
  });

  function normalizeSubjectRow<T extends Record<string, unknown>>(row: T) {
    const rawGoal = Number(row.daily_goal_min ?? 0);
    return {
      ...row,
      daily_goal_min: rawGoal > 0 ? rawGoal : null,
    };
  }

  // Subjects CRUD
  router.get('/subjects', (req, res) => {
    const includeArchived = req.query.archived === '1';
    const day = String(req.query.day || computeStudyDay(Date.now(), getRollover()));
    const whereArchived = includeArchived ? '' : 'AND s.archived = 0';
    const rows = db
      .prepare(
        `SELECT s.*, COALESCE((SELECT SUM(duration_sec) FROM study_sessions ss WHERE ss.subject_id = s.id AND ss.study_day = ? AND ss.deleted_at IS NULL), 0) as today_sec
         FROM subjects s
         WHERE s.deleted_at IS NULL ${whereArchived}
         ORDER BY s.position ASC, s.id ASC`
      )
      .all(day) as Array<Record<string, unknown>>;
    res.json(rows.map(normalizeSubjectRow));
  });

  router.post('/subjects', (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(1, 'Informe o nome da matéria').max(60),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
      icon: z.string().nullable().optional(),
      area: z.enum(['LC', 'CH', 'CN', 'MT', 'RED', 'OUTRA']).default('OUTRA'),
      daily_goal_min: z.number().int().min(0).max(1440).nullable().optional(),
      weekly_goal_min: z.number().int().min(0).max(10080).default(360),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos' } });
      return;
    }
    const maxPos = Number((db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM subjects').get() as { m: number }).m);
    const now = Date.now();
    const d = parsed.data;
    const goalToStore = d.daily_goal_min && d.daily_goal_min > 0 ? d.daily_goal_min : 0;
    const info = db
      .prepare(
        'INSERT INTO subjects (name, color, icon, area, daily_goal_min, weekly_goal_min, position, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .run(d.name, d.color, d.icon ?? null, d.area, goalToStore, d.weekly_goal_min, maxPos + 1, now, now);
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'subject', id, 'create', `Matéria "${d.name}" criada`);
    res.status(201).json(normalizeSubjectRow(db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) as Record<string, unknown>));
  });

  router.patch('/subjects/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM subjects WHERE id = ? AND deleted_at IS NULL').get(id) as { name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Matéria não encontrada' } });
      return;
    }
    const { name, color, icon, area, daily_goal_min, weekly_goal_min } = req.body;
    const hasGoalField = daily_goal_min !== undefined;
    const normalizedGoal =
      daily_goal_min === null || daily_goal_min === '' || Number(daily_goal_min) <= 0
        ? 0
        : Number(daily_goal_min);
    const now = Date.now();
    db.prepare(
      `UPDATE subjects SET
        name = COALESCE(?, name),
        color = COALESCE(?, color),
        icon = COALESCE(?, icon),
        area = COALESCE(?, area),
        daily_goal_min = CASE WHEN ? = 1 THEN ? ELSE daily_goal_min END,
        weekly_goal_min = COALESCE(?, weekly_goal_min),
        updated_at = ?
       WHERE id = ?`
    ).run(name ?? null, color ?? null, icon ?? null, area ?? null, hasGoalField ? 1 : 0, normalizedGoal, weekly_goal_min ?? null, now, id);
    logActivity(db, 'subject', id, 'update', `Matéria "${name ?? existing.name}" atualizada`);
    res.json(normalizeSubjectRow(db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) as Record<string, unknown>));
  });

  router.post('/subjects/reorder', (req, res) => {
    const ids = z.array(z.number().int()).parse(req.body.ids);
    const stmt = db.prepare('UPDATE subjects SET position = ?, updated_at = ? WHERE id = ?');
    const now = Date.now();
    const tx = db.transaction(() => {
      ids.forEach((id, idx) => stmt.run(idx, now, id));
    });
    tx();
    res.json({ ok: true });
  });

  router.post('/subjects/:id/archive', (req, res) => {
    const id = Number(req.params.id);
    const archived = req.body?.archived === false ? 0 : 1;
    db.prepare('UPDATE subjects SET archived = ?, updated_at = ? WHERE id = ?').run(archived, Date.now(), id);
    logActivity(db, 'subject', id, 'archive', `Matéria #${id} ${archived ? 'arquivada' : 'desarquivada'}`);
    res.json({ ok: true });
  });

  router.delete('/subjects/:id', (req, res) => {
    const id = Number(req.params.id);
    const mode = String(req.query.mode || 'check');
    const reassignTo = req.query.reassignTo ? Number(req.query.reassignTo) : null;

    const sessionsCount = Number((db.prepare('SELECT COUNT(*) as c FROM study_sessions WHERE subject_id = ? AND deleted_at IS NULL').get(id) as { c: number }).c);
    const tasksCount = Number((db.prepare('SELECT COUNT(*) as c FROM tasks WHERE subject_id = ? AND deleted_at IS NULL').get(id) as { c: number }).c);
    const booksCount = Number((db.prepare('SELECT COUNT(*) as c FROM books WHERE subject_id = ? AND deleted_at IS NULL').get(id) as { c: number }).c);

    if (mode === 'check' && (sessionsCount > 0 || tasksCount > 0 || booksCount > 0)) {
      res.status(409).json({
        error: {
          code: 'HAS_DEPENDENCIES',
          message: 'Esta matéria possui registros vinculados.',
        },
        impact: { sessionsCount, tasksCount, booksCount },
      });
      return;
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      if (mode === 'archive') {
        db.prepare('UPDATE subjects SET archived = 1, updated_at = ? WHERE id = ?').run(now, id);
        logActivity(db, 'subject', id, 'archive', `Matéria #${id} arquivada mantendo histórico`);
        return;
      }
      if (mode === 'reassign' && reassignTo) {
        db.prepare('UPDATE study_sessions SET subject_id = ?, updated_at = ? WHERE subject_id = ?').run(reassignTo, now, id);
        db.prepare('UPDATE tasks SET subject_id = ?, updated_at = ? WHERE subject_id = ?').run(reassignTo, now, id);
        db.prepare('UPDATE books SET subject_id = ?, updated_at = ? WHERE subject_id = ?').run(reassignTo, now, id);
      } else if (mode === 'deleteAll') {
        db.prepare('UPDATE study_sessions SET deleted_at = ?, updated_at = ? WHERE subject_id = ? AND deleted_at IS NULL').run(now, now, id);
        db.prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE subject_id = ? AND deleted_at IS NULL').run(now, now, id);
        db.prepare('UPDATE books SET deleted_at = ?, updated_at = ? WHERE subject_id = ? AND deleted_at IS NULL').run(now, now, id);
      }
      db.prepare('DELETE FROM running_timer WHERE subject_id = ?').run(id);
      db.prepare('UPDATE subjects SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      logActivity(db, 'subject', id, 'delete', `Matéria #${id} movida para a lixeira`);
    });
    tx();
    platform.onTimerChanged?.();
    res.json({ ok: true });
  });

  // Running Timer & 3-minute continuous session grace window
  function readGraceState(now: number): ContinuousGraceState | null {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'continuousGraceState'").get() as
      | { value: string }
      | undefined;
    if (!row) return null;
    const parsed = parseJsonSafe<ContinuousGraceState | null>(row.value, null);
    if (!parsed || typeof parsed.expiresAt !== 'number' || typeof parsed.accumulatedSec !== 'number') {
      return null;
    }
    if (parsed.expiresAt <= now || parsed.accumulatedSec <= 0) {
      return null;
    }
    return parsed;
  }

  function writeGraceState(state: ContinuousGraceState | null, now: number) {
    if (!state) {
      db.prepare("DELETE FROM settings WHERE key = 'continuousGraceState'").run();
      return;
    }
    db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    ).run('continuousGraceState', JSON.stringify(state), now);
  }

  function getActiveTimerPayload() {
    const row = db
      .prepare(
        `SELECT rt.*, s.name as subject_name, s.color as subject_color,
                b.title as book_title, b.current_page as book_current_page, b.total_pages as book_total_pages, b.medium as book_medium
         FROM running_timer rt
         JOIN subjects s ON s.id = rt.subject_id
         LEFT JOIN books b ON b.id = rt.book_id
         WHERE rt.id = 1`
      )
      .get() as Record<string, unknown> | undefined;
    return row ?? null;
  }

  function finalizeRunningTimer(
    now: number,
    note?: string,
    completeTask?: boolean,
    readingOpts?: {
      bookEndPage?: number | null;
      bookMedium?: ReadingMedium | null;
      bookFocus?: number | null;
      bookPlace?: string | null;
      bookNote?: string | null;
      bookHighlight?: string | null;
      saveToReadingSession?: boolean;
    }
  ) {
    const rt = db.prepare('SELECT * FROM running_timer WHERE id = 1').get() as
      | {
          subject_id: number;
          book_id: number | null;
          task_id: number | null;
          syllabus_key?: string | null;
          started_at: number;
          paused_total_sec: number;
          paused_at: number | null;
          continuous_base_sec?: number;
        }
      | undefined;
    if (!rt) return { savedIds: [], discarded: false, continuousGrace: readGraceState(now) };

    const effectiveEnd = rt.paused_at ?? now;
    const rollover = getRollover();
    const segments = splitSessionAcrossRollover(rt.started_at, effectiveEnd, rollover, rt.paused_total_sec);
    const existingBase = Math.max(0, Number(rt.continuous_base_sec ?? 0));

    db.prepare('DELETE FROM running_timer WHERE id = 1').run();

    if (segments.length === 0) {
      let grace: ContinuousGraceState | null = null;
      if (existingBase > 0) {
        grace = {
          accumulatedSec: existingBase,
          expiresAt: now + TIMER_GRACE_PERIOD_MS,
          lastSubjectName: null,
          updatedAt: now,
        };
        writeGraceState(grace, now);
      }
      return { savedIds: [], discarded: true, continuousGrace: grace };
    }

    const effectiveNote = readingOpts?.bookNote?.trim() ? readingOpts.bookNote.trim() : (note ?? null);
    const savedIds: number[] = [];
    const insertStmt = db.prepare(
      'INSERT INTO study_sessions (subject_id, book_id, task_id, syllabus_key, started_at, ended_at, duration_sec, study_day, note, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const seg of segments) {
      const info = insertStmt.run(
        rt.subject_id,
        rt.book_id,
        rt.task_id,
        rt.syllabus_key ?? null,
        seg.startedAt,
        seg.endedAt,
        seg.durationSec,
        seg.studyDay,
        effectiveNote,
        'timer',
        now,
        now
      );
      savedIds.push(Number(info.lastInsertRowid));
    }

    if (rt.book_id && savedIds.length > 0 && readingOpts?.saveToReadingSession !== false) {
      const bookRow = db
        .prepare('SELECT id, title, current_page, total_pages, status, medium FROM books WHERE id = ? AND deleted_at IS NULL')
        .get(rt.book_id) as
        | { id: number; title: string; current_page: number; total_pages: number; status: string; medium: string | null }
        | undefined;

      if (bookRow) {
        const countsForStudyGoal = getSettingValue<boolean>(db, 'readingCountsTowardStudyGoal', true) ? 1 : 0;
        const startPage = Math.max(0, Number(bookRow.current_page ?? 0));
        const endPageRaw = readingOpts?.bookEndPage;
        const endPage =
          typeof endPageRaw === 'number' && Number.isFinite(endPageRaw)
            ? Math.max(0, Math.min(Math.max(1, Number(bookRow.total_pages)), Math.round(endPageRaw)))
            : startPage;
        const pagesRead = Math.max(0, endPage - startPage);
        const medium = (readingOpts?.bookMedium || bookRow.medium || 'fisico') as ReadingMedium;
        const primarySessionId = savedIds[0];

        const insDetail = db.prepare(
          `INSERT OR REPLACE INTO reading_session_details
           (session_id, book_id, start_page, end_page, pages_read, medium, focus_rating, place, counts_for_study_goal, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        savedIds.forEach((sid, idx) => {
          insDetail.run(
            sid,
            bookRow.id,
            idx === 0 ? startPage : endPage,
            endPage,
            idx === 0 ? pagesRead : 0,
            medium,
            readingOpts?.bookFocus ?? null,
            readingOpts?.bookPlace?.trim() || null,
            countsForStudyGoal,
            now
          );
        });

        if (endPage !== startPage || readingOpts?.bookEndPage !== undefined) {
          const nextStatus =
            endPage >= Number(bookRow.total_pages)
              ? 'done'
              : bookRow.status === 'want'
                ? 'reading'
                : bookRow.status;
          db.prepare('UPDATE books SET current_page = ?, status = ?, medium = COALESCE(?, medium), updated_at = ? WHERE id = ?').run(
            endPage,
            nextStatus,
            readingOpts?.bookMedium ?? null,
            now,
            bookRow.id
          );
          if (pagesRead !== 0) {
            db.prepare(
              'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, session_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).run(
              bookRow.id,
              segments[0].studyDay,
              startPage,
              endPage,
              pagesRead,
              medium,
              primarySessionId,
              effectiveNote || 'Sessão cronometrada de leitura',
              now
            );
          }
        }

        if (readingOpts?.bookHighlight && readingOpts.bookHighlight.trim().length >= 3) {
          db.prepare(
            'INSERT INTO book_highlights (book_id, page, quote, comment, tags_json, axes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(
            bookRow.id,
            endPage > 0 ? endPage : null,
            readingOpts.bookHighlight.trim(),
            effectiveNote,
            '[]',
            '[]',
            now,
            now
          );
        }
      }
    }

    if (completeTask && rt.task_id) {
      db.prepare('UPDATE tasks SET done = 1, done_at = ?, updated_at = ? WHERE id = ?').run(now, now, rt.task_id);
    }

    const sub = db.prepare('SELECT name FROM subjects WHERE id = ?').get(rt.subject_id) as { name: string } | undefined;
    const totalSec = segments.reduce((a, b) => a + b.durationSec, 0);
    const min = Math.round(totalSec / 60);
    logActivity(db, 'study_session', savedIds[0], 'create', `Sessão de ${sub?.name ?? 'Estudo'} (${min} min) registrada pelo timer`);

    const grace: ContinuousGraceState = {
      accumulatedSec: existingBase + totalSec,
      expiresAt: now + TIMER_GRACE_PERIOD_MS,
      lastSubjectName: sub?.name ?? null,
      updatedAt: now,
    };
    writeGraceState(grace, now);

    return { savedIds, discarded: false, totalSec, continuousGrace: grace };
  }

  router.get('/timer', (_req, res) => {
    res.json(getActiveTimerPayload());
  });

  router.get('/timer/grace', (_req, res) => {
    res.json(readGraceState(Date.now()));
  });

  router.post('/timer/grace/reset', (_req, res) => {
    writeGraceState(null, Date.now());
    res.json({ ok: true });
  });

  router.post('/timer/start', (req, res) => {
    const schema = z.object({
      subject_id: z.number().int().optional(),
      book_id: z.number().int().nullable().optional(),
      task_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      mode: z.enum(['stopwatch', 'pomodoro']).default('stopwatch'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Matéria inválida' } });
      return;
    }
    const now = Date.now();
    const d = parsed.data;
    let effectiveSubjectId = d.subject_id ?? 0;
    if (!effectiveSubjectId && d.book_id) {
      const bk = db.prepare('SELECT subject_id FROM books WHERE id = ? AND deleted_at IS NULL').get(d.book_id) as
        | { subject_id: number }
        | undefined;
      if (bk) effectiveSubjectId = bk.subject_id;
    }
    if (!effectiveSubjectId) {
      const leitura = db.prepare("SELECT id FROM subjects WHERE LOWER(name) = 'leitura' AND deleted_at IS NULL LIMIT 1").get() as
        | { id: number }
        | undefined;
      effectiveSubjectId = leitura?.id ?? 0;
    }
    if (!effectiveSubjectId) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Matéria inválida' } });
      return;
    }

    let effectiveSyllabusKey: string | null = d.syllabus_key ? d.syllabus_key.trim() || null : null;
    if (!effectiveSyllabusKey && d.task_id) {
      const taskRow = db
        .prepare('SELECT syllabus_key FROM tasks WHERE id = ? AND deleted_at IS NULL')
        .get(d.task_id) as { syllabus_key: string | null } | undefined;
      if (taskRow?.syllabus_key) effectiveSyllabusKey = taskRow.syllabus_key;
    }

    const tx = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM running_timer WHERE id = 1').get();
      let previousResult: unknown = null;
      if (existing) {
        previousResult = finalizeRunningTimer(now);
      }
      const grace = readGraceState(now);
      const inheritedBaseSec = grace ? grace.accumulatedSec : 0;
      const resumedFromGrace = Boolean(grace && grace.accumulatedSec > 0);
      writeGraceState(null, now);

      db.prepare(
        'INSERT INTO running_timer (id, subject_id, book_id, task_id, syllabus_key, started_at, paused_total_sec, paused_at, mode, pomodoro_state, continuous_base_sec, updated_at) VALUES (1, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?)'
      ).run(
        effectiveSubjectId,
        d.book_id ?? null,
        d.task_id ?? null,
        effectiveSyllabusKey,
        now,
        d.mode,
        d.mode === 'pomodoro' ? 'focus' : null,
        inheritedBaseSec,
        now
      );
      return { previousResult, resumedFromGrace, continuousBaseSec: inheritedBaseSec };
    });
    const out = tx();
    platform.onTimerChanged?.();
    res.json({
      timer: getActiveTimerPayload(),
      previous: out.previousResult,
      resumedFromGrace: out.resumedFromGrace,
      continuousBaseSec: out.continuousBaseSec,
    });
  });

  router.post('/timer/pause', (_req, res) => {
    const rt = db.prepare('SELECT * FROM running_timer WHERE id = 1').get() as { paused_at: number | null } | undefined;
    if (!rt) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Nenhum timer ativo' } });
      return;
    }
    if (rt.paused_at === null) {
      const now = Date.now();
      db.prepare('UPDATE running_timer SET paused_at = ?, updated_at = ? WHERE id = 1').run(now, now);
      platform.onTimerChanged?.();
    }
    res.json(getActiveTimerPayload());
  });

  router.post('/timer/resume', (_req, res) => {
    const rt = db.prepare('SELECT * FROM running_timer WHERE id = 1').get() as
      | { paused_at: number | null; paused_total_sec: number }
      | undefined;
    if (!rt) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Nenhum timer ativo' } });
      return;
    }
    if (rt.paused_at !== null) {
      const now = Date.now();
      const extraPaused = Math.max(0, Math.floor((now - rt.paused_at) / 1000));
      db.prepare('UPDATE running_timer SET paused_total_sec = paused_total_sec + ?, paused_at = NULL, updated_at = ? WHERE id = 1').run(
        extraPaused,
        now
      );
      platform.onTimerChanged?.();
    }
    res.json(getActiveTimerPayload());
  });

  router.post('/timer/stop', (req, res) => {
    const body = req.body || {};
    const note = typeof body.note === 'string' ? body.note : undefined;
    const taskId = typeof body.task_id === 'number' ? body.task_id : undefined;
    const explicitSyllabusKey =
      typeof body.syllabus_key === 'string' ? body.syllabus_key.trim() || null : body.syllabus_key === null ? null : undefined;
    const completeTask = Boolean(body.complete_task);
    const readingOpts = {
      bookEndPage:
        body.book_end_page !== undefined && body.book_end_page !== null && body.book_end_page !== ''
          ? Number(body.book_end_page)
          : null,
      bookMedium: typeof body.book_medium === 'string' ? (body.book_medium as ReadingMedium) : null,
      bookFocus:
        body.book_focus !== undefined && body.book_focus !== null && body.book_focus !== ''
          ? Number(body.book_focus)
          : null,
      bookPlace: typeof body.book_place === 'string' ? body.book_place : null,
      bookNote: typeof body.book_note === 'string' ? body.book_note : null,
      bookHighlight: typeof body.book_highlight === 'string' ? body.book_highlight : null,
      saveToReadingSession: body.save_to_reading_session !== false,
    };
    const now = Date.now();
    const beforeMilestones = buildMilestoneSummary();
    const beforeGam = buildGamificationSummary();
    const beforeSet = new Set(beforeMilestones.unlockedIds);
    const beforeAchSet = new Set(beforeGam.achievements.filter((a) => a.unlocked).map((a) => a.id));
    const tx = db.transaction(() => {
      if (taskId) {
        db.prepare('UPDATE running_timer SET task_id = ? WHERE id = 1').run(taskId);
      }
      if (explicitSyllabusKey !== undefined) {
        db.prepare('UPDATE running_timer SET syllabus_key = ? WHERE id = 1').run(explicitSyllabusKey);
      } else if (taskId) {
        const cur = db.prepare('SELECT syllabus_key FROM running_timer WHERE id = 1').get() as { syllabus_key?: string | null } | undefined;
        if (!cur?.syllabus_key) {
          const tRow = db.prepare('SELECT syllabus_key FROM tasks WHERE id = ?').get(taskId) as { syllabus_key?: string | null } | undefined;
          if (tRow?.syllabus_key) {
            db.prepare('UPDATE running_timer SET syllabus_key = ? WHERE id = 1').run(tRow.syllabus_key);
          }
        }
      }
      return finalizeRunningTimer(now, note, completeTask, readingOpts);
    });
    const result = tx();
    platform.onTimerChanged?.();
    const afterMilestones = buildMilestoneSummary();
    const afterGam = buildGamificationSummary();
    const newlyUnlockedMilestones = afterMilestones.milestones.filter(
      (m) => m.unlocked && !beforeSet.has(m.id)
    );
    const newlyUnlockedAchievements = afterGam.achievements.filter(
      (a) => a.unlocked && !beforeAchSet.has(a.id)
    );
    res.json({
      ...result,
      newlyUnlockedMilestones,
      newlyUnlockedAchievements,
      xpGained: Math.max(0, afterGam.totalXp - beforeGam.totalXp),
      leveledUp: afterGam.level > beforeGam.level,
      newLevel: afterGam.level,
      newRankTitle: afterGam.rankTitle,
    });
  });

  router.post('/timer/discard', (_req, res) => {
    db.prepare('DELETE FROM running_timer WHERE id = 1').run();
    writeGraceState(null, Date.now());
    platform.onTimerChanged?.();
    res.json({ ok: true });
  });

  // Study Sessions CRUD
  router.get('/sessions', (req, res) => {
    const day = req.query.day ? String(req.query.day) : null;
    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const syllabusKey = req.query.syllabusKey ? String(req.query.syllabusKey) : null;

    let sql = `SELECT ss.*, s.name as subject_name, s.color as subject_color
               FROM study_sessions ss
               JOIN subjects s ON s.id = ss.subject_id
               WHERE ss.deleted_at IS NULL`;
    const params: unknown[] = [];

    if (day) {
      sql += ' AND ss.study_day = ?';
      params.push(day);
    } else if (from && to) {
      sql += ' AND ss.study_day BETWEEN ? AND ?';
      params.push(from, to);
    }
    if (subjectId) {
      sql += ' AND ss.subject_id = ?';
      params.push(subjectId);
    }
    if (syllabusKey) {
      sql += ' AND ss.syllabus_key = ?';
      params.push(syllabusKey);
    }

    sql += ' ORDER BY ss.started_at DESC';
    res.json(db.prepare(sql).all(...params));
  });

  router.post('/sessions', (req, res) => {
    const schema = z.object({
      subject_id: z.number().int(),
      book_id: z.number().int().nullable().optional(),
      task_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      started_at: z.number(),
      ended_at: z.number(),
      note: z.string().max(300).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados da sessão inválidos' } });
      return;
    }
    const d = parsed.data;
    if (d.ended_at - d.started_at < 5000) {
      res.status(400).json({ error: { code: 'TOO_SHORT', message: 'A sessão deve ter pelo menos 5 segundos.' } });
      return;
    }

    const candidates = db
      .prepare('SELECT id, started_at, ended_at, study_day FROM study_sessions WHERE deleted_at IS NULL AND started_at < ? AND ended_at > ?')
      .all(d.ended_at, d.started_at) as Array<{ id: number; started_at: number; ended_at: number; study_day: string }>;

    const conflict = candidates.find((c) => sessionsOverlap(d.started_at, d.ended_at, c.started_at, c.ended_at));
    if (conflict) {
      res.status(409).json({
        error: { code: 'OVERLAP', message: 'Este horário se sobrepõe a outra sessão já registrada.' },
        conflict,
      });
      return;
    }

    const segments = splitSessionAcrossRollover(d.started_at, d.ended_at, getRollover(), 0);
    const now = Date.now();
    const ids: number[] = [];
    const tx = db.transaction(() => {
      const stmt = db.prepare(
        "INSERT INTO study_sessions (subject_id, book_id, task_id, syllabus_key, started_at, ended_at, duration_sec, study_day, note, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)"
      );
      for (const seg of segments) {
        const info = stmt.run(
          d.subject_id,
          d.book_id ?? null,
          d.task_id ?? null,
          d.syllabus_key ? d.syllabus_key.trim() || null : null,
          seg.startedAt,
          seg.endedAt,
          seg.durationSec,
          seg.studyDay,
          d.note ?? null,
          now,
          now
        );
        ids.push(Number(info.lastInsertRowid));
      }
      logActivity(db, 'study_session', ids[0], 'create', `Sessão manual adicionada (${segments[0]?.studyDay})`);
    });
    tx();
    res.status(201).json({ ids });
  });

  router.patch('/sessions/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM study_sessions WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { subject_id: number; started_at: number; ended_at: number; note: string | null; syllabus_key?: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão não encontrada' } });
      return;
    }

    const subjectId = req.body.subject_id !== undefined ? Number(req.body.subject_id) : existing.subject_id;
    const startedAt = req.body.started_at !== undefined ? Number(req.body.started_at) : existing.started_at;
    const endedAt = req.body.ended_at !== undefined ? Number(req.body.ended_at) : existing.ended_at;
    const note = req.body.note !== undefined ? req.body.note : existing.note;
    const syllabusKey =
      req.body.syllabus_key !== undefined
        ? (typeof req.body.syllabus_key === 'string' ? req.body.syllabus_key.trim() || null : null)
        : (existing.syllabus_key ?? null);

    if (endedAt - startedAt < 5000) {
      res.status(400).json({ error: { code: 'TOO_SHORT', message: 'Duração mínima de 5 segundos.' } });
      return;
    }
    const candidates = db
      .prepare('SELECT id, started_at, ended_at FROM study_sessions WHERE deleted_at IS NULL AND id != ? AND started_at < ? AND ended_at > ?')
      .all(id, endedAt, startedAt) as Array<{ id: number; started_at: number; ended_at: number }>;
    if (candidates.some((c) => sessionsOverlap(startedAt, endedAt, c.started_at, c.ended_at))) {
      res.status(409).json({ error: { code: 'OVERLAP', message: 'Horário em conflito com outra sessão.' } });
      return;
    }

    const durationSec = Math.round((endedAt - startedAt) / 1000);
    const studyDay = computeStudyDay(startedAt, getRollover());
    db.prepare(
      'UPDATE study_sessions SET subject_id = ?, started_at = ?, ended_at = ?, duration_sec = ?, study_day = ?, note = ?, syllabus_key = ?, updated_at = ? WHERE id = ?'
    ).run(subjectId, startedAt, endedAt, durationSec, studyDay, note, syllabusKey, Date.now(), id);
    logActivity(db, 'study_session', id, 'update', `Sessão #${id} editada`);
    res.json(db.prepare('SELECT * FROM study_sessions WHERE id = ?').get(id));
  });

  router.delete('/sessions/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE study_sessions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    logActivity(db, 'study_session', id, 'delete', `Sessão #${id} movida para a lixeira`);
    res.json({ ok: true });
  });

  // Books DELETE (GET/POST/PATCH live in readingAndRepertoireRoutes.ts)
  router.delete('/books/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('UPDATE books SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare("UPDATE events SET deleted_at = ?, updated_at = ? WHERE linked_type = 'book' AND linked_id = ? AND deleted_at IS NULL").run(
        now,
        now,
        id
      );
      logActivity(db, 'book', id, 'delete', `Livro #${id} movido para a lixeira`);
    });
    tx();
    res.json({ ok: true });
  });

  function buildDayHourGrid(studyDay: string) {
    const rollover = getRollover();
    const [y, m, d] = studyDay.split('-').map(Number);
    const dayStartMs = new Date(y, m - 1, d, rollover, 0, 0, 0).getTime();

    const sessions = db
      .prepare(
        `SELECT ss.*, s.name as subject_name, s.color as subject_color
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.study_day = ? AND ss.deleted_at IS NULL
         ORDER BY ss.started_at ASC`
      )
      .all(studyDay) as Array<{
      id: number;
      subject_id: number;
      subject_name: string;
      subject_color: string;
      started_at: number;
      ended_at: number;
      duration_sec: number;
      note: string | null;
    }>;

    const grid: Array<{
      hour: number;
      label: string;
      slots: Array<{
        slotIndex: number;
        timeRange: string;
        subjectId: number | null;
        subjectName: string | null;
        color: string | null;
        minutes: number;
        sessionId: number | null;
      }>;
    }> = [];

    for (let hIdx = 0; hIdx < 24; hIdx++) {
      const realHour = (rollover + hIdx) % 24;
      const displayHour = realHour === 0 ? '12' : String(realHour > 12 ? realHour - 12 : realHour);
      const slots = [];
      for (let sIdx = 0; sIdx < 6; sIdx++) {
        const slotStart = dayStartMs + (hIdx * 60 + sIdx * 10) * 60 * 1000;
        const slotEnd = slotStart + 10 * 60 * 1000;

        let bestOverlap = 0;
        let dominant: (typeof sessions)[number] | null = null;
        for (const sess of sessions) {
          const ov = Math.min(slotEnd, sess.ended_at) - Math.max(slotStart, sess.started_at);
          if (ov > bestOverlap) {
            bestOverlap = ov;
            dominant = sess;
          }
        }

        const startMin = sIdx * 10;
        const endMin = startMin + 10;
        const hh = String(realHour).padStart(2, '0');
        const endHh = endMin === 60 ? String((realHour + 1) % 24).padStart(2, '0') : hh;
        const timeRange = `${hh}:${String(startMin).padStart(2, '0')}–${endHh}:${String(endMin % 60).padStart(2, '0')}`;

        slots.push({
          slotIndex: sIdx,
          timeRange,
          subjectId: dominant?.subject_id ?? null,
          subjectName: dominant?.subject_name ?? null,
          color: dominant?.subject_color ?? null,
          minutes: Math.round(bestOverlap / 60000),
          sessionId: dominant?.id ?? null,
        });
      }
      grid.push({ hour: realHour, label: displayHour, slots });
    }

    return { sessions, grid };
  }

  router.get('/stats/day/:date', (req, res) => {
    const date = String(req.params.date);
    const { sessions, grid } = buildDayHourGrid(date);

    const bySubjectMap = new Map<number, { subject_id: number; name: string; color: string; total_sec: number }>();
    let totalSec = 0;
    for (const s of sessions) {
      totalSec += s.duration_sec;
      const prev = bySubjectMap.get(s.subject_id) ?? {
        subject_id: s.subject_id,
        name: s.subject_name,
        color: s.subject_color,
        total_sec: 0,
      };
      prev.total_sec += s.duration_sec;
      bySubjectMap.set(s.subject_id, prev);
    }

    const tasks = getTasksForDate(date);
    const essays = db
      .prepare('SELECT id, theme, exam_board, max_score, total, status FROM essays WHERE deleted_at IS NULL AND done_date = ?')
      .all(date);
    const exams = db
      .prepare("SELECT e.id, e.name, e.status, e.exam_board, e.shift_kind, e.enem_year, e.enem_day, COALESCE(SUM(b.correct),0) as correct, COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))),0) as questions, COALESCE(SUM(COALESCE(b.annulled, 0)),0) as annulled FROM exams e LEFT JOIN exam_blocks b ON b.exam_id = e.id WHERE e.deleted_at IS NULL AND e.date = ? GROUP BY e.id")
      .all(date);
    const events = db
      .prepare('SELECT * FROM events WHERE deleted_at IS NULL AND ? BETWEEN start_date AND end_date')
      .all(date);
    const dayOff = (db.prepare('SELECT * FROM day_offs WHERE date = ?').get(date) as { date: string; note: string | null; created_at: number } | undefined) ?? null;

    res.json({
      date,
      total_sec: totalSec,
      by_subject: Array.from(bySubjectMap.values()).sort((a, b) => b.total_sec - a.total_sec),
      sessions,
      grid,
      tasks,
      essays,
      exams,
      events,
      dayOff,
    });
  });

  // Day Offs
  router.get('/day-offs', (_req, res) => {
    res.json(db.prepare('SELECT * FROM day_offs ORDER BY date DESC').all());
  });

  router.put('/day-offs/:date', (req, res) => {
    const date = String(req.params.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Data inválida' } });
      return;
    }
    const note = req.body?.note ? String(req.body.note).trim().slice(0, 200) : null;
    const now = Date.now();
    db.prepare(
      'INSERT INTO day_offs (date, note, created_at) VALUES (?, ?, ?) ON CONFLICT(date) DO UPDATE SET note = excluded.note'
    ).run(date, note, now);
    logActivity(db, 'day_off', null, 'create', `Day Off registrado para ${date}${note ? ` (${note})` : ''}`);
    res.json(db.prepare('SELECT * FROM day_offs WHERE date = ?').get(date));
  });

  router.delete('/day-offs/:date', (req, res) => {
    const date = String(req.params.date);
    db.prepare('DELETE FROM day_offs WHERE date = ?').run(date);
    logActivity(db, 'day_off', null, 'delete', `Day Off removido de ${date}`);
    res.json({ ok: true });
  });

  router.get('/stats/heatmap', (req, res) => {
    const monthStr = String(req.query.month || computeStudyDay(Date.now(), getRollover()).slice(0, 7));
    const [yr, mo] = monthStr.split('-').map(Number);
    const { from, to } = getMonthBounds(yr, mo - 1);

    const rows = db
      .prepare('SELECT study_day, SUM(duration_sec) as total_sec FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ? GROUP BY study_day')
      .all(from, to) as Array<{ study_day: string; total_sec: number }>;

    const essayDays = db
      .prepare('SELECT done_date, COUNT(*) as c FROM essays WHERE deleted_at IS NULL AND done_date BETWEEN ? AND ? GROUP BY done_date')
      .all(from, to) as Array<{ done_date: string; c: number }>;

    const examDays = db
      .prepare("SELECT date, COUNT(*) as c FROM exams WHERE deleted_at IS NULL AND status = 'done' AND date BETWEEN ? AND ? GROUP BY date")
      .all(from, to) as Array<{ date: string; c: number }>;

    const dayOffRows = db
      .prepare('SELECT date, note FROM day_offs WHERE date BETWEEN ? AND ?')
      .all(from, to) as Array<{ date: string; note: string | null }>;

    const map: Record<string, { total_sec: number; level: number; essays: number; exams: number; isDayOff?: boolean; dayOffNote?: string | null }> = {};
    for (const r of rows) {
      map[r.study_day] = { total_sec: r.total_sec, level: getHeatmapLevel(r.total_sec), essays: 0, exams: 0 };
    }
    for (const e of essayDays) {
      map[e.done_date] = map[e.done_date] ?? { total_sec: 0, level: 0, essays: 0, exams: 0 };
      map[e.done_date].essays = e.c;
    }
    for (const ex of examDays) {
      map[ex.date] = map[ex.date] ?? { total_sec: 0, level: 0, essays: 0, exams: 0 };
      map[ex.date].exams = ex.c;
    }
    for (const dOff of dayOffRows) {
      map[dOff.date] = map[dOff.date] ?? { total_sec: 0, level: 0, essays: 0, exams: 0 };
      map[dOff.date].isDayOff = true;
      map[dOff.date].dayOffNote = dOff.note ?? null;
    }

    const monthTotalSec = rows.reduce((a, b) => a + b.total_sec, 0);
    res.json({ month: monthStr, from, to, monthTotalSec, days: map });
  });

  router.get('/stats/study', (req, res) => {
    const granularity = String(req.query.granularity || 'week');
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const from = String(req.query.from || getWeekBounds(todayIso).from);
    const to = String(req.query.to || getWeekBounds(todayIso).to);
    const subjectIdsParam = req.query.subjectIds ? String(req.query.subjectIds).split(',').map(Number).filter(Boolean) : [];

    const subjectFilterSql = subjectIdsParam.length > 0 ? `AND ss.subject_id IN (${subjectIdsParam.map(() => '?').join(',')})` : '';

    const sessions = db
      .prepare(
        `SELECT ss.study_day, ss.subject_id, s.name as subject_name, s.color as subject_color, SUM(ss.duration_sec) as total_sec
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${subjectFilterSql}
         GROUP BY ss.study_day, ss.subject_id
         ORDER BY ss.study_day ASC`
      )
      .all(from, to, ...subjectIdsParam) as Array<{
      study_day: string;
      subject_id: number;
      subject_name: string;
      subject_color: string;
      total_sec: number;
    }>;

    const spanDays = Math.max(1, computeDaysDiff(from, to) + 1);
    const prevTo = addDaysISO(from, -1);
    const prevFrom = addDaysISO(prevTo, -(spanDays - 1));
    const prevTotalRow = db
      .prepare(
        `SELECT COALESCE(SUM(ss.duration_sec), 0) as total_sec
         FROM study_sessions ss
         WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${subjectFilterSql}`
      )
      .get(prevFrom, prevTo, ...subjectIdsParam) as { total_sec: number };

    const totalSec = sessions.reduce((a, b) => a + b.total_sec, 0);
    const dayTotals = new Map<string, number>();
    const subjectTotals = new Map<number, { subject_id: number; name: string; color: string; total_sec: number }>();

    for (const row of sessions) {
      dayTotals.set(row.study_day, (dayTotals.get(row.study_day) ?? 0) + row.total_sec);
      const prev = subjectTotals.get(row.subject_id) ?? {
        subject_id: row.subject_id,
        name: row.subject_name,
        color: row.subject_color,
        total_sec: 0,
      };
      prev.total_sec += row.total_sec;
      subjectTotals.set(row.subject_id, prev);
    }

    const activeDays = dayTotals.size;
    let bestDay: { date: string; total_sec: number } | null = null;
    for (const [date, sec] of dayTotals.entries()) {
      if (!bestDay || sec > bestDay.total_sec) bestDay = { date, total_sec: sec };
    }

    const dailySeries: Array<Record<string, unknown>> = [];
    for (let i = 0; i < spanDays && i < 370; i++) {
      const date = addDaysISO(from, i);
      const dayRows = sessions.filter((s) => s.study_day === date);
      const entry: Record<string, unknown> = {
        date,
        label: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
        total_sec: dayTotals.get(date) ?? 0,
        total_hours: Number(((dayTotals.get(date) ?? 0) / 3600).toFixed(2)),
      };
      for (const dr of dayRows) {
        entry[`sub_${dr.subject_id}`] = Number((dr.total_sec / 3600).toFixed(2));
      }
      dailySeries.push(entry);
    }

    const year = Number(req.query.year || todayIso.slice(0, 4));
    const monthsGrid: Array<{ month: number; monthKey: string; total_sec: number; level: number }> = [];
    const monthTotalsRaw = db
      .prepare(
        "SELECT substr(study_day, 1, 7) as ym, SUM(duration_sec) as total_sec FROM study_sessions WHERE deleted_at IS NULL AND substr(study_day, 1, 4) = ? GROUP BY ym"
      )
      .all(String(year)) as Array<{ ym: string; total_sec: number }>;
    const monthMap = new Map(monthTotalsRaw.map((r) => [r.ym, r.total_sec]));
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      const sec = monthMap.get(key) ?? 0;
      monthsGrid.push({
        month: m - 1,
        monthKey: key,
        total_sec: sec,
        level: getHeatmapLevel(Math.round(sec / 20)),
      });
    }

    const quarter = Number(req.query.quarter || Math.floor((Number(todayIso.slice(5, 7)) - 1) / 3) + 1);
    const qStartMonth = (quarter - 1) * 3;
    const qFirstDay = formatDateISO(new Date(year, qStartMonth, 1, 12));
    const qLastDay = formatDateISO(new Date(year, qStartMonth + 3, 0, 12));
    const firstWeek = getWeekBounds(qFirstDay);
    const weeksGrid: Array<{ from: string; to: string; label: string; total_sec: number; level: number }> = [];
    let cursor = firstWeek.from;
    while (cursor <= qLastDay && weeksGrid.length < 15) {
      const wEnd = addDaysISO(cursor, 6);
      const row = db
        .prepare('SELECT COALESCE(SUM(duration_sec), 0) as total_sec FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ?')
        .get(cursor, wEnd) as { total_sec: number };
      weeksGrid.push({
        from: cursor,
        to: wEnd,
        label: `${cursor.slice(8, 10)}/${cursor.slice(5, 7)} ~`,
        total_sec: row.total_sec,
        level: getHeatmapLevel(Math.round(row.total_sec / 5)),
      });
      cursor = addDaysISO(cursor, 7);
    }

    const insights = computeLocalInsights(todayIso);
    const analytics = computeHourlyAndConsistency(from, to, todayIso, subjectIdsParam);

    res.json({
      granularity,
      from,
      to,
      total_sec: totalSec,
      prev_total_sec: prevTotalRow.total_sec,
      avg_daily_sec: Math.round(totalSec / spanDays),
      active_days: activeDays,
      best_day: bestDay,
      by_subject: Array.from(subjectTotals.values()).sort((a, b) => b.total_sec - a.total_sec),
      area_distribution: analytics.areaDistribution,
      hourly_distribution: analytics.hourlyDistribution,
      consistency_stats: analytics.consistencyStats,
      daily_series: dailySeries,
      months_grid: monthsGrid,
      weeks_grid: weeksGrid,
      quarter,
      year,
      insights,
    });
  });

  function computeHourlyAndConsistency(from: string, to: string, todayIso: string, subjectIdsParam: number[] = []) {
    const subjectFilterSql = subjectIdsParam.length > 0 ? `AND ss.subject_id IN (${subjectIdsParam.map(() => '?').join(',')})` : '';

    const rawSessions = db
      .prepare(
        `SELECT ss.started_at, ss.ended_at, ss.duration_sec, s.area
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${subjectFilterSql}`
      )
      .all(from, to, ...subjectIdsParam) as Array<{ started_at: number; ended_at: number; duration_sec: number; area: EnemArea }>;

    const hourBuckets = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: `${String(h).padStart(2, '0')}h`,
      minutes: 0,
    }));

    const areaMap = new Map<EnemArea, number>();
    for (const s of rawSessions) {
      areaMap.set(s.area, (areaMap.get(s.area) ?? 0) + s.duration_sec);
      const startHour = new Date(s.started_at).getHours();
      if (s.duration_sec <= 3600) {
        hourBuckets[startHour].minutes += Math.round(s.duration_sec / 60);
      } else {
        let rem = s.duration_sec;
        let h = startHour;
        let safety = 0;
        while (rem > 0 && safety < 24) {
          const slice = Math.min(rem, 3600);
          hourBuckets[h % 24].minutes += Math.round(slice / 60);
          rem -= slice;
          h++;
          safety++;
        }
      }
    }

    const areaDistribution = Array.from(areaMap.entries())
      .map(([area, total_sec]) => ({ area, total_sec }))
      .sort((a, b) => b.total_sec - a.total_sec);

    const minStreakSec = getSettingValue<number>(db, 'minStreakMinutes', 15) * 60;
    const allDays = db
      .prepare('SELECT study_day, SUM(duration_sec) as s FROM study_sessions WHERE deleted_at IS NULL GROUP BY study_day ORDER BY study_day ASC')
      .all() as Array<{ study_day: string; s: number }>;
    const qualifiedSet = new Set(allDays.filter((d) => d.s >= minStreakSec).map((d) => d.study_day));
    const dayOffRows = db.prepare('SELECT date FROM day_offs').all() as Array<{ date: string }>;
    const dayOffSet = new Set(dayOffRows.map((d) => d.date));

    let currentStreak = 0;
    let cursorDay = todayIso;
    if (!qualifiedSet.has(cursorDay) && !dayOffSet.has(cursorDay)) {
      cursorDay = addDaysISO(todayIso, -1);
    }
    for (let guard = 0; guard < 1200; guard++) {
      if (qualifiedSet.has(cursorDay)) {
        currentStreak++;
        cursorDay = addDaysISO(cursorDay, -1);
      } else if (dayOffSet.has(cursorDay)) {
        cursorDay = addDaysISO(cursorDay, -1);
      } else {
        break;
      }
    }

    const bridgesViaDayOff = (prevIso: string, nextIso: string) => {
      const gap = computeDaysDiff(prevIso, nextIso);
      if (gap <= 1) return gap === 1;
      if (gap > 14) return false;
      for (let i = 1; i < gap; i++) {
        if (!dayOffSet.has(addDaysISO(prevIso, i))) return false;
      }
      return true;
    };

    let bestStreak = 0;
    let run = 0;
    let prevIso: string | null = null;
    for (const d of allDays) {
      if (d.s < minStreakSec) continue;
      if (prevIso && bridgesViaDayOff(prevIso, d.study_day)) {
        run++;
      } else {
        run = 1;
      }
      if (run > bestStreak) bestStreak = run;
      prevIso = d.study_day;
    }

    const last14Start = addDaysISO(todayIso, -13);
    const activeDays14d = allDays.filter((d) => d.study_day >= last14Start && d.study_day <= todayIso && d.s > 0).length;

    return {
      hourlyDistribution: hourBuckets,
      areaDistribution,
      consistencyStats: {
        currentStreak,
        bestStreak,
        activeDays14d,
        totalActiveDays: allDays.filter((d) => d.s > 0).length,
      },
    };
  }

  function getTasksForDate(targetDate: string) {
    const allTasks = db
      .prepare(
        `SELECT t.*, s.name as subject_name, s.color as subject_color
         FROM tasks t
         JOIN subjects s ON s.id = t.subject_id
         WHERE t.deleted_at IS NULL
         ORDER BY t.position ASC, t.id ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const occRows = db.prepare('SELECT task_id, done, done_at FROM task_occurrences WHERE date = ?').all(targetDate) as Array<{
      task_id: number;
      done: number;
      done_at: number | null;
    }>;
    const occMap = new Map(occRows.map((o) => [o.task_id, o]));

    const result = [];
    for (const t of allTasks) {
      const rule = parseJsonSafe<RepeatRule | null>(t.repeat_rule as string | null, null);
      const baseDate = String(t.date);
      if (taskOccursOnDate(baseDate, rule, targetDate)) {
        const occ = occMap.get(Number(t.id));
        const isRepeating = Boolean(rule && rule.type !== 'none');
        result.push({
          ...t,
          repeat_rule: rule,
          done: isRepeating ? (occ ? occ.done : 0) : Number(t.done),
          done_at: isRepeating ? (occ?.done_at ?? null) : t.done_at,
        });
      }
    }
    return result;
  }

  router.get('/tasks', (req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const date = String(req.query.date || todayIso);
    const weekFrom = req.query.weekFrom ? String(req.query.weekFrom) : null;

    if (weekFrom) {
      const weekSummary: Array<{ date: string; total: number; done: number }> = [];
      for (let i = 0; i < 7; i++) {
        const d = addDaysISO(weekFrom, i);
        const list = getTasksForDate(d);
        weekSummary.push({
          date: d,
          total: list.length,
          done: list.filter((x) => x.done === 1).length,
        });
      }
      const tasks = getTasksForDate(date);
      const overdue = db
        .prepare(
          `SELECT t.*, s.name as subject_name, s.color as subject_color
           FROM tasks t
           JOIN subjects s ON s.id = t.subject_id
           WHERE t.deleted_at IS NULL AND t.done = 0 AND t.date < ? AND (t.repeat_rule IS NULL OR t.repeat_rule = 'null' OR t.repeat_rule LIKE '%"none"%')
           ORDER BY t.date ASC`
        )
        .all(todayIso);
      res.json({ date, tasks, weekSummary, overdue });
      return;
    }

    res.json({ date, tasks: getTasksForDate(date) });
  });

  router.post('/tasks', (req, res) => {
    const schema = z.object({
      subject_id: z.number().int(),
      title: z.string().trim().min(1, 'Informe a tarefa').max(200),
      date: z.string(),
      start_time: z.string().nullable().optional(),
      duration_min: z.number().int().min(1).max(720).nullable().optional(),
      repeat_rule: z.any().nullable().optional(),
      notes: z.string().nullable().optional(),
      priority: z.enum(['low', 'medium', 'high']).default('medium'),
      planned_start: z.string().nullable().optional(),
      linked_type: z.enum(['exam', 'essay', 'book']).nullable().optional(),
      linked_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados da tarefa inválidos' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const info = db
      .prepare(
        'INSERT INTO tasks (subject_id, title, date, start_time, duration_min, done, repeat_rule, notes, priority, planned_start, linked_type, linked_id, syllabus_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        d.subject_id,
        d.title,
        d.date,
        d.start_time ?? null,
        d.duration_min ?? null,
        d.repeat_rule ? JSON.stringify(d.repeat_rule) : null,
        d.notes ?? null,
        d.priority,
        d.planned_start ?? d.start_time ?? null,
        d.linked_type ?? null,
        d.linked_id ?? null,
        d.syllabus_key ? d.syllabus_key.trim() || null : null,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'task', id, 'create', `Tarefa "${d.title}" adicionada`);
    res.status(201).json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
  });

  router.patch('/tasks/:id', (req, res) => {
    const id = Number(req.params.id);
    const t = req.body;
    const hasSyllabusKey = Object.prototype.hasOwnProperty.call(t, 'syllabus_key');
    const nextSyllabusKey =
      hasSyllabusKey && typeof t.syllabus_key === 'string' ? t.syllabus_key.trim() || null : null;
    db.prepare(
      `UPDATE tasks SET
        subject_id = COALESCE(?, subject_id),
        title = COALESCE(?, title),
        date = COALESCE(?, date),
        start_time = COALESCE(?, start_time),
        duration_min = COALESCE(?, duration_min),
        repeat_rule = COALESCE(?, repeat_rule),
        notes = COALESCE(?, notes),
        priority = COALESCE(?, priority),
        planned_start = ?,
        linked_type = CASE WHEN ? = 1 THEN ? ELSE linked_type END,
        linked_id = CASE WHEN ? = 1 THEN ? ELSE linked_id END,
        syllabus_key = CASE WHEN ? = 1 THEN ? ELSE syllabus_key END,
        updated_at = ?
       WHERE id = ?`
    ).run(
      t.subject_id ?? null,
      t.title ?? null,
      t.date ?? null,
      t.start_time ?? null,
      t.duration_min ?? null,
      t.repeat_rule !== undefined ? JSON.stringify(t.repeat_rule) : null,
      t.notes ?? null,
      t.priority ?? null,
      t.planned_start !== undefined ? t.planned_start : t.start_time ?? null,
      t.linked_type !== undefined ? 1 : 0, t.linked_type ?? null,
      t.linked_id !== undefined ? 1 : 0, t.linked_id ?? null,
      hasSyllabusKey ? 1 : 0, nextSyllabusKey,
      Date.now(),
      id
    );
    logActivity(db, 'task', id, 'update', `Tarefa #${id} atualizada`);
    res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
  });

  router.post('/tasks/:id/toggle', (req, res) => {
    const id = Number(req.params.id);
    const targetDate = String(req.body?.date || computeStudyDay(Date.now(), getRollover()));
    const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; title: string; done: number; repeat_rule: string | null }
      | undefined;
    if (!task) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tarefa não encontrada' } });
      return;
    }

    const rule = parseJsonSafe<RepeatRule | null>(task.repeat_rule, null);
    const now = Date.now();
    if (rule && rule.type !== 'none') {
      const occ = db.prepare('SELECT done FROM task_occurrences WHERE task_id = ? AND date = ?').get(id, targetDate) as
        | { done: number }
        | undefined;
      const nextDone = occ?.done === 1 ? 0 : 1;
      db.prepare(
        'INSERT INTO task_occurrences (task_id, date, done, done_at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, date) DO UPDATE SET done = excluded.done, done_at = excluded.done_at'
      ).run(id, targetDate, nextDone, nextDone ? now : null);
      res.json({ id, done: nextDone });
    } else {
      const nextDone = task.done === 1 ? 0 : 1;
      db.prepare('UPDATE tasks SET done = ?, done_at = ?, updated_at = ? WHERE id = ?').run(nextDone, nextDone ? now : null, now, id);
      res.json({ id, done: nextDone });
    }
  });

  router.post('/tasks/reschedule-overdue', (req, res) => {
    const todayIso = String(req.body?.today || computeStudyDay(Date.now(), getRollover()));
    const now = Date.now();
    db.prepare(
      "UPDATE tasks SET date = ?, updated_at = ? WHERE deleted_at IS NULL AND done = 0 AND date < ? AND (repeat_rule IS NULL OR repeat_rule = 'null' OR repeat_rule LIKE '%\"none\"%')"
    ).run(todayIso, now, todayIso);
    logActivity(db, 'task', null, 'update', 'Tarefas atrasadas reagendadas para hoje');
    res.json({ ok: true });
  });

  router.delete('/tasks/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    logActivity(db, 'task', id, 'delete', `Tarefa #${id} movida para a lixeira`);
    res.json({ ok: true });
  });

  // Events & Calendar
  router.get('/events', (_req, res) => {
    res.json(db.prepare('SELECT * FROM events WHERE deleted_at IS NULL ORDER BY start_date ASC').all());
  });

  router.post('/events', (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(160),
      start_date: z.string(),
      end_date: z.string().optional(),
      all_day: z.boolean().default(true),
      start_time: z.string().nullable().optional(),
      end_time: z.string().nullable().optional(),
      color: z.string().default('#FF7A1F'),
      category: z.enum(['feriados', 'enem', 'simulados', 'redacoes', 'tarefas', 'leituras', 'pessoal']).default('pessoal'),
      notes: z.string().nullable().optional(),
      google_event_id: z.string().nullable().optional(),
      google_calendar_id: z.string().nullable().optional(),
      synced_at: z.number().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados do evento inválidos' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const info = db
      .prepare(
        'INSERT INTO events (title, start_date, end_date, all_day, start_time, end_time, color, category, notes, google_event_id, google_calendar_id, synced_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        d.title,
        d.start_date,
        d.end_date ?? d.start_date,
        d.all_day ? 1 : 0,
        d.start_time ?? null,
        d.end_time ?? null,
        d.color,
        d.category,
        d.notes ?? null,
        d.google_event_id ?? null,
        d.google_calendar_id ?? null,
        d.synced_at ?? null,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'event', id, 'create', `Evento "${d.title}" adicionado ao calendário`);
    res.status(201).json(db.prepare('SELECT * FROM events WHERE id = ?').get(id));
  });

  router.patch('/events/:id', (req, res) => {
    const id = Number(req.params.id);
    const e = req.body;
    db.prepare(
      'UPDATE events SET title = COALESCE(?, title), start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date), all_day = COALESCE(?, all_day), start_time = COALESCE(?, start_time), end_time = COALESCE(?, end_time), color = COALESCE(?, color), category = COALESCE(?, category), notes = COALESCE(?, notes), google_event_id = COALESCE(?, google_event_id), google_calendar_id = COALESCE(?, google_calendar_id), synced_at = COALESCE(?, synced_at), updated_at = ? WHERE id = ?'
    ).run(
      e.title ?? null,
      e.start_date ?? null,
      e.end_date ?? null,
      e.all_day !== undefined ? (e.all_day ? 1 : 0) : null,
      e.start_time ?? null,
      e.end_time ?? null,
      e.color ?? null,
      e.category ?? null,
      e.notes ?? null,
      e.google_event_id ?? null,
      e.google_calendar_id ?? null,
      e.synced_at ?? null,
      Date.now(),
      id
    );
    res.json(db.prepare('SELECT * FROM events WHERE id = ?').get(id));
  });

  router.delete('/events/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    logActivity(db, 'event', id, 'delete', `Evento #${id} movido para a lixeira`);
    res.json({ ok: true });
  });

  router.get('/calendar', (req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const from = String(req.query.from || addDaysISO(todayIso, -15));
    const to = String(req.query.to || addDaysISO(todayIso, 45));
    const categories = req.query.categories ? String(req.query.categories).split(',').filter(Boolean) : [];

    const catSql = categories.length > 0 ? `AND category IN (${categories.map(() => '?').join(',')})` : '';
    const events = db
      .prepare(`SELECT * FROM events WHERE deleted_at IS NULL AND end_date >= ? AND start_date <= ? ${catSql} ORDER BY start_date ASC`)
      .all(from, to, ...categories);

    const scheduledExams = db
      .prepare("SELECT id, name, date, status, color FROM exams WHERE deleted_at IS NULL AND status != 'done' AND date BETWEEN ? AND ?")
      .all(from, to);

    const studyDays = db
      .prepare('SELECT study_day, SUM(duration_sec) as total_sec FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ? GROUP BY study_day')
      .all(from, to) as Array<{ study_day: string; total_sec: number }>;

    const essayDays = db
      .prepare('SELECT done_date, COUNT(*) as count FROM essays WHERE deleted_at IS NULL AND done_date BETWEEN ? AND ? GROUP BY done_date')
      .all(from, to) as Array<{ done_date: string; count: number }>;

    const examDoneDays = db
      .prepare("SELECT date, COUNT(*) as count FROM exams WHERE deleted_at IS NULL AND status = 'done' AND date BETWEEN ? AND ? GROUP BY date")
      .all(from, to) as Array<{ date: string; count: number }>;

    const upcomingEvents = db
      .prepare('SELECT * FROM events WHERE deleted_at IS NULL AND start_date >= ? ORDER BY start_date ASC LIMIT 5')
      .all(todayIso);

    const dayOffs = db
      .prepare('SELECT * FROM day_offs WHERE date BETWEEN ? AND ? ORDER BY date ASC')
      .all(from, to);

    res.json({
      events,
      scheduledExams,
      upcomingEvents,
      dayOffs,
      history: { studyDays, essayDays, examDoneDays },
    });
  });

  // D-Days CRUD
  router.get('/ddays', (_req, res) => {
    res.json(db.prepare('SELECT * FROM ddays WHERE deleted_at IS NULL AND archived = 0 ORDER BY pinned DESC, date ASC').all());
  });

  router.post('/ddays', (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(80),
      date: z.string(),
      color: z.string().default('#FF7A1F'),
      pinned: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados do D-Day inválidos' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const info = db
      .prepare('INSERT INTO ddays (title, date, color, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
      .run(d.title, d.date, d.color, d.pinned ? 1 : 0, now, now);
    res.status(201).json(db.prepare('SELECT * FROM ddays WHERE id = ?').get(Number(info.lastInsertRowid)));
  });

  router.patch('/ddays/:id', (req, res) => {
    const id = Number(req.params.id);
    const d = req.body;
    db.prepare(
      'UPDATE ddays SET title = COALESCE(?, title), date = COALESCE(?, date), color = COALESCE(?, color), pinned = COALESCE(?, pinned), archived = COALESCE(?, archived), updated_at = ? WHERE id = ?'
    ).run(d.title ?? null, d.date ?? null, d.color ?? null, d.pinned !== undefined ? (d.pinned ? 1 : 0) : null, d.archived !== undefined ? (d.archived ? 1 : 0) : null, Date.now(), id);
    res.json(db.prepare('SELECT * FROM ddays WHERE id = ?').get(id));
  });

  router.delete('/ddays/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE ddays SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    res.json({ ok: true });
  });

  function computeLocalInsights(todayIso: string) {
    const insights: Array<{ id: string; tone: 'info' | 'warning' | 'success'; text: string; route: string }> = [];

    const lastEssays = db
      .prepare("SELECT c1, c2, c3, c4, c5 FROM essays WHERE deleted_at IS NULL AND COALESCE(exam_board, 'ENEM') = 'ENEM' AND status = 'graded' ORDER BY done_date DESC LIMIT 5")
      .all() as Array<{ c1: number; c2: number; c3: number; c4: number; c5: number }>;
    if (lastEssays.length > 0) {
      const avgs = ['c1', 'c2', 'c3', 'c4', 'c5'].map((k) => ({
        code: k.toUpperCase(),
        avg: lastEssays.reduce((acc, r) => acc + Number((r as Record<string, number>)[k] ?? 0), 0) / lastEssays.length,
      }));
      avgs.sort((a, b) => a.avg - b.avg);
      if (avgs[0].avg < 180) {
        insights.push({
          id: 'weak-comp',
          tone: 'warning',
          text: `Sua ${avgs[0].code} é a competência com menor média (${Math.round(avgs[0].avg)} pts) nas últimas ${lastEssays.length} redações.`,
          route: '/redacoes',
        });
      }
    }

    const sevenDaysAgo = addDaysISO(todayIso, -7);
    const neglected = db
      .prepare(
        `SELECT s.id, s.name, MAX(ss.study_day) as last_day
         FROM subjects s
         LEFT JOIN study_sessions ss ON ss.subject_id = s.id AND ss.deleted_at IS NULL
         WHERE s.deleted_at IS NULL AND s.archived = 0 AND s.area != 'OUTRA'
         GROUP BY s.id
         HAVING last_day IS NULL OR last_day < ?
         LIMIT 2`
      )
      .all(sevenDaysAgo) as Array<{ id: number; name: string; last_day: string | null }>;
    if (neglected.length > 0) {
      insights.push({
        id: 'neglected-subject',
        tone: 'info',
        text: `${neglected[0].name} está sem registro de estudo há 7 dias ou mais.`,
        route: '/timer',
      });
    }

    const inThreeDays = addDaysISO(todayIso, 3);
    const soonExam = db
      .prepare("SELECT id, name, date FROM exams WHERE deleted_at IS NULL AND status != 'done' AND date BETWEEN ? AND ? ORDER BY date ASC LIMIT 1")
      .get(todayIso, inThreeDays) as { id: number; name: string; date: string } | undefined;
    if (soonExam) {
      insights.push({
        id: 'soon-exam',
        tone: 'success',
        text: `Simulado agendado em breve: "${soonExam.name}" (${soonExam.date.split('-').reverse().join('/')}).`,
        route: `/simulados/${soonExam.id}`,
      });
    }

    return insights;
  }

  router.get('/dashboard', (req, res) => {
    const rollover = getRollover();
    const todayIso = computeStudyDay(Date.now(), rollover);
    const range = String(req.query.range || getSettingValue(db, 'dashboardRange', 'week'));

    let from = todayIso;
    let to = todayIso;
    if (range === 'week') {
      const wb = getWeekBounds(todayIso);
      from = wb.from;
      to = wb.to;
    } else if (range === 'month') {
      const dt = parseDateISO(todayIso);
      const mb = getMonthBounds(dt.getFullYear(), dt.getMonth());
      from = mb.from;
      to = mb.to;
    } else if (range === 'cycle') {
      const cyc = db.prepare('SELECT start_date, end_date FROM cycles WHERE active = 1 LIMIT 1').get() as
        | { start_date: string; end_date: string }
        | undefined;
      if (cyc) {
        from = cyc.start_date;
        to = cyc.end_date;
      }
    } else if (range === 'all') {
      const bounds = db
        .prepare(
          `SELECT MIN(dt) as min_dt, MAX(dt) as max_dt FROM (
            SELECT study_day as dt FROM study_sessions WHERE deleted_at IS NULL
            UNION ALL
            SELECT done_date as dt FROM essays WHERE deleted_at IS NULL
            UNION ALL
            SELECT date as dt FROM exams WHERE deleted_at IS NULL AND status != 'scheduled'
            UNION ALL
            SELECT date as dt FROM tasks WHERE deleted_at IS NULL AND date IS NOT NULL
            UNION ALL
            SELECT date as dt FROM day_offs
          ) WHERE dt IS NOT NULL AND dt != ''`
        )
        .get() as { min_dt: string | null; max_dt: string | null } | undefined;
      from = bounds?.min_dt && bounds.min_dt < todayIso ? bounds.min_dt : todayIso;
      to = bounds?.max_dt && bounds.max_dt > todayIso ? bounds.max_dt : todayIso;
    } else if (range === 'custom' && req.query.from && req.query.to) {
      from = String(req.query.from);
      to = String(req.query.to);
    }

    const spanDays = Math.max(1, computeDaysDiff(from, to) + 1);
    const prevTo = addDaysISO(from, -1);
    const prevFrom = addDaysISO(prevTo, -(spanDays - 1));

    const countsReading = getSettingValue<boolean>(db, 'readingCountsTowardStudyGoal', true);
    const readingGoalClause = countsReading
      ? ''
      : 'AND (ss.book_id IS NULL AND NOT EXISTS (SELECT 1 FROM subjects s_r WHERE s_r.id = ss.subject_id AND LOWER(s_r.name) = \'leitura\'))';

    const studyCur = Number(
      (
        db
          .prepare(`SELECT COALESCE(SUM(ss.duration_sec), 0) as s FROM study_sessions ss WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${readingGoalClause}`)
          .get(from, to) as { s: number }
      ).s
    );
    const studyPrev =
      range === 'all'
        ? 0
        : Number(
            (
              db
                .prepare(`SELECT COALESCE(SUM(ss.duration_sec), 0) as s FROM study_sessions ss WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${readingGoalClause}`)
                .get(prevFrom, prevTo) as { s: number }
            ).s
          );

    const dashAnalytics = computeHourlyAndConsistency(from, to, todayIso);
    const streak = dashAnalytics.consistencyStats.currentStreak;

    const essayStats = db
      .prepare(
        `SELECT COUNT(*) as c,
          AVG(CASE WHEN COALESCE(exam_board, 'ENEM') = 'ENEM' THEN total END) as avg_total,
          AVG(CASE WHEN COALESCE(max_score, 1000) > 0 THEN (total * 100.0 / COALESCE(max_score, 1000)) END) as avg_percent
         FROM essays
         WHERE deleted_at IS NULL AND status IN ('graded','zero') AND done_date BETWEEN ? AND ?`
      )
      .get(from, to) as { c: number; avg_total: number | null; avg_percent: number | null };

    const examStats = db
      .prepare(
        `SELECT COUNT(DISTINCT e.id) as c,
          COALESCE(SUM(b.correct),0) as correct,
          COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))),0) as questions,
          COALESCE(SUM(COALESCE(b.annulled, 0)),0) as annulled
         FROM exams e
         LEFT JOIN exam_blocks b ON b.exam_id = e.id
         WHERE e.deleted_at IS NULL AND e.status = 'done' AND e.date BETWEEN ? AND ?`
      )
      .get(from, to) as { c: number; correct: number; questions: number; annulled: number };

    const todayTasks = getTasksForDate(todayIso);
    const todayTasksDone = todayTasks.filter((t) => t.done === 1).length;

    const curWeek = getWeekBounds(todayIso);
    const weekSec = Number(
      (
        db
          .prepare(`SELECT COALESCE(SUM(ss.duration_sec), 0) as s FROM study_sessions ss WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${readingGoalClause}`)
          .get(curWeek.from, curWeek.to) as { s: number }
      ).s
    );
    const weeklyGoalHours = getSettingValue<number>(db, 'weeklyGoalHours', 30);

    const bySubject = db
      .prepare(
        `SELECT s.id as subject_id, s.name, s.color, s.area, COALESCE(SUM(ss.duration_sec), 0) as total_sec
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ?
         GROUP BY s.id
         ORDER BY total_sec DESC`
      )
      .all(from, to);

    let chartStart = spanDays > 31 ? addDaysISO(to, -30) : from;
    let chartEnd = to;
    let preChartHours = 0;
    if (range === 'all') {
      const studyBounds = db
        .prepare('SELECT MIN(study_day) as min_day, MAX(study_day) as max_day FROM study_sessions WHERE deleted_at IS NULL')
        .get() as { min_day: string | null; max_day: string | null } | undefined;
      chartEnd = studyBounds?.max_day && studyBounds.max_day > todayIso ? studyBounds.max_day : todayIso;
      const earliestStudy = studyBounds?.min_day && studyBounds.min_day < chartEnd ? studyBounds.min_day : addDaysISO(chartEnd, -6);
      const totalSpan = computeDaysDiff(earliestStudy, chartEnd) + 1;
      chartStart = totalSpan > 366 ? addDaysISO(chartEnd, -365) : earliestStudy;
      if (earliestStudy < chartStart) {
        const preSec = Number(
          (
            db
              .prepare('SELECT COALESCE(SUM(duration_sec), 0) as s FROM study_sessions WHERE deleted_at IS NULL AND study_day < ?')
              .get(chartStart) as { s: number }
          ).s
        );
        preChartHours = Number((preSec / 3600).toFixed(2));
      }
    }

    const rawDaily = db
      .prepare(
        `SELECT ss.study_day, ss.subject_id, s.name as subject_name, s.color, SUM(ss.duration_sec) as total_sec
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ?
         GROUP BY ss.study_day, ss.subject_id
         ORDER BY ss.study_day ASC`
      )
      .all(chartStart, chartEnd) as Array<{ study_day: string; subject_id: number; subject_name: string; color: string; total_sec: number }>;

    const dailyMap = new Map<string, Record<string, unknown>>();
    const maxSeriesDays = range === 'all' ? 366 : 31;
    const chartSpan = Math.min(maxSeriesDays, Math.max(1, computeDaysDiff(chartStart, chartEnd) + 1));
    for (let i = 0; i < chartSpan; i++) {
      const d = addDaysISO(chartStart, i);
      dailyMap.set(d, { date: d, label: `${d.slice(8, 10)}/${d.slice(5, 7)}`, total_hours: 0, cumulative_hours: 0 });
    }
    for (const r of rawDaily) {
      const entry = dailyMap.get(r.study_day);
      if (entry) {
        const hrs = Number((r.total_sec / 3600).toFixed(2));
        entry[`sub_${r.subject_id}`] = hrs;
        entry.total_hours = Number(((entry.total_hours as number) + hrs).toFixed(2));
      }
    }
    let runningHours = preChartHours;
    for (const entry of dailyMap.values()) {
      runningHours = Number((runningHours + Number(entry.total_hours || 0)).toFixed(2));
      entry.cumulative_hours = runningHours;
    }

    const sevenOut = addDaysISO(todayIso, 7);
    const upcomingExams = db
      .prepare("SELECT id, name, date, color, status FROM exams WHERE deleted_at IS NULL AND status != 'done' AND date BETWEEN ? AND ? ORDER BY date ASC")
      .all(todayIso, sevenOut);
    const upcomingEvents = db
      .prepare("SELECT id, title, start_date, start_time, color, category FROM events WHERE deleted_at IS NULL AND category != 'feriados' AND start_date BETWEEN ? AND ? ORDER BY start_date ASC LIMIT 8")
      .all(todayIso, sevenOut);
    const upcomingTasks = db
      .prepare(
        `SELECT t.id, t.title, t.date, t.start_time, t.done, s.name as subject_name, s.color as subject_color
         FROM tasks t JOIN subjects s ON s.id = t.subject_id
         WHERE t.deleted_at IS NULL AND t.done = 0 AND t.date BETWEEN ? AND ?
         ORDER BY t.date ASC, t.start_time ASC LIMIT 8`
      )
      .all(addDaysISO(todayIso, 1), sevenOut);

    const essaysEvolution = db
      .prepare(
        `SELECT e.id, e.theme, e.exam_board, e.max_score, e.line_count, e.done_date, e.c1, e.c2, e.c3, e.c4, e.c5, e.total, e.status, g.name as grader_name
         FROM essays e
         LEFT JOIN essay_graders g ON g.id = e.grader_id
         WHERE e.deleted_at IS NULL AND e.status IN ('graded', 'zero')
         ORDER BY e.done_date ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const examsEvolution = db
      .prepare(
        `SELECT e.id, e.name, e.date, e.exam_board, e.shift_kind, e.foreign_language, e.enem_year, e.enem_day,
          SUM(CASE WHEN b.area = 'LC' THEN b.correct ELSE 0 END) as lc_correct,
          SUM(CASE WHEN b.area = 'CH' THEN b.correct ELSE 0 END) as ch_correct,
          SUM(CASE WHEN b.area = 'CN' THEN b.correct ELSE 0 END) as cn_correct,
          SUM(CASE WHEN b.area = 'MT' THEN b.correct ELSE 0 END) as mt_correct,
          SUM(b.correct) as total_correct,
          SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))) as total_questions,
          SUM(COALESCE(b.annulled, 0)) as total_annulled
         FROM exams e
         JOIN exam_blocks b ON b.exam_id = e.id
         WHERE e.deleted_at IS NULL AND e.status = 'done'
         GROUP BY e.id
         ORDER BY e.date ASC`
      )
      .all();

    const ddays = db.prepare('SELECT * FROM ddays WHERE deleted_at IS NULL AND archived = 0 ORDER BY pinned DESC, date ASC').all();
    const recentActivity = db.prepare('SELECT * FROM activity_log ORDER BY ts DESC, id DESC LIMIT 12').all();
    const backupStatus = getBackupStatus(db, platform.defaultBackupDir);
    const insights = computeLocalInsights(todayIso);

    const dtToday = parseDateISO(todayIso);
    const monthStr = `${dtToday.getFullYear()}-${String(dtToday.getMonth() + 1).padStart(2, '0')}`;
    const mb = getMonthBounds(dtToday.getFullYear(), dtToday.getMonth());
    const heatRows = db
      .prepare('SELECT study_day, SUM(duration_sec) as total_sec FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ? GROUP BY study_day')
      .all(mb.from, mb.to) as Array<{ study_day: string; total_sec: number }>;
    const heatEssays = db
      .prepare('SELECT done_date, COUNT(*) as c FROM essays WHERE deleted_at IS NULL AND done_date BETWEEN ? AND ? GROUP BY done_date')
      .all(mb.from, mb.to) as Array<{ done_date: string; c: number }>;
    const heatExams = db
      .prepare("SELECT date, COUNT(*) as c FROM exams WHERE deleted_at IS NULL AND status = 'done' AND date BETWEEN ? AND ? GROUP BY date")
      .all(mb.from, mb.to) as Array<{ date: string; c: number }>;
    const heatDayOffs = db
      .prepare('SELECT date, note FROM day_offs WHERE date BETWEEN ? AND ?')
      .all(mb.from, mb.to) as Array<{ date: string; note: string | null }>;

    const heatmap: Record<string, { total_sec: number; level: number; essays: number; exams: number; isDayOff?: boolean; dayOffNote?: string | null }> = {};
    for (const r of heatRows) {
      heatmap[r.study_day] = { total_sec: r.total_sec, level: getHeatmapLevel(r.total_sec), essays: 0, exams: 0 };
    }
    for (const e of heatEssays) {
      heatmap[e.done_date] = heatmap[e.done_date] ?? { total_sec: 0, level: 0, essays: 0, exams: 0 };
      heatmap[e.done_date].essays = e.c;
    }
    for (const ex of heatExams) {
      heatmap[ex.date] = heatmap[ex.date] ?? { total_sec: 0, level: 0, essays: 0, exams: 0 };
      heatmap[ex.date].exams = ex.c;
    }
    for (const dOff of heatDayOffs) {
      heatmap[dOff.date] = heatmap[dOff.date] ?? { total_sec: 0, level: 0, essays: 0, exams: 0 };
      heatmap[dOff.date].isDayOff = true;
      heatmap[dOff.date].dayOffNote = dOff.note ?? null;
    }

    const essaysRecent = db
      .prepare(
        `SELECT e.id, e.theme, e.exam_board, e.max_score, e.line_count, e.done_date, e.total, e.status, e.c1, e.c2, e.c3, e.c4, e.c5, g.name as grader_name, g.color as grader_color
         FROM essays e
         LEFT JOIN essay_graders g ON g.id = e.grader_id
         WHERE e.deleted_at IS NULL
         ORDER BY e.done_date DESC, e.id DESC
         LIMIT 5`
      )
      .all();

    const examsRecent = db
      .prepare(
        `SELECT e.id, e.name, e.date, e.status, e.exam_board, e.shift_kind, e.foreign_language, e.exam_edition, e.enem_year, e.enem_day, e.delivery_mode, e.booklet_color, e.duration_sec,
          COALESCE(SUM(b.correct), 0) as total_correct,
          COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))), 0) as total_questions,
          COALESCE(SUM(COALESCE(b.annulled, 0)), 0) as total_annulled,
          AVG(b.tri_score) as avg_tri
         FROM exams e
         LEFT JOIN exam_blocks b ON b.exam_id = e.id
         WHERE e.deleted_at IS NULL AND e.status = 'done'
         GROUP BY e.id
         ORDER BY e.date DESC, e.id DESC
         LIMIT 5`
      )
      .all() as Array<{
        id: number;
        name: string;
        date: string;
        status: string;
        exam_board: string | null;
        shift_kind: string | null;
        foreign_language: string | null;
        exam_edition: string | null;
        enem_year: number | null;
        enem_day: number | null;
        delivery_mode: string;
        booklet_color: string | null;
        duration_sec: number;
        total_correct: number;
        total_questions: number;
        total_annulled: number;
        avg_tri: number | null;
      }>;

    const areaStudyMap = new Map(dashAnalytics.areaDistribution.map((a) => [a.area, a.total_sec]));
    const areaExamRows = db
      .prepare(
        `SELECT b.area,
          COUNT(DISTINCT e.id) as exams_count,
          COALESCE(SUM(b.correct), 0) as correct,
          COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))), 0) as valid_questions,
          COALESCE(SUM(COALESCE(b.annulled, 0)), 0) as annulled,
          AVG(b.tri_score) as avg_tri
         FROM exam_blocks b
         JOIN exams e ON e.id = b.exam_id
         WHERE e.deleted_at IS NULL AND e.status = 'done'
         GROUP BY b.area`
      )
      .all() as Array<{
        area: ExamArea;
        exams_count: number;
        correct: number;
        valid_questions: number;
        annulled: number;
        avg_tri: number | null;
      }>;
    const areaExamMap = new Map(areaExamRows.map((r) => [r.area, r]));
    const areaPerformance = (['LC', 'CH', 'CN', 'MT'] as const).map((area) => {
      const ex = areaExamMap.get(area);
      const lastTriRow = db
        .prepare(
          `SELECT b.tri_score FROM exam_blocks b
           JOIN exams e ON e.id = b.exam_id
           WHERE e.deleted_at IS NULL AND e.status = 'done' AND b.area = ? AND b.tri_score IS NOT NULL
           ORDER BY e.date DESC, e.id DESC LIMIT 1`
        )
        .get(area) as { tri_score: number } | undefined;
      return {
        area,
        study_sec: areaStudyMap.get(area) ?? 0,
        exams_count: ex?.exams_count ?? 0,
        correct: ex?.correct ?? 0,
        valid_questions: ex?.valid_questions ?? 0,
        annulled: ex?.annulled ?? 0,
        avg_pct: ex && ex.valid_questions > 0 ? Math.round((ex.correct / ex.valid_questions) * 100) : null,
        avg_tri: ex?.avg_tri ? Math.round(ex.avg_tri * 10) / 10 : null,
        last_tri: lastTriRow?.tri_score ?? null,
      };
    });

    const gradedEssays = essaysEvolution.filter(
      (e) => e.status === 'graded' && (!e.exam_board || e.exam_board === 'ENEM')
    );
    let competencyStats: {
      count: number;
      avgTotal: number | null;
      averages: Record<'c1' | 'c2' | 'c3' | 'c4' | 'c5', number>;
      weakest: { code: string; avg: number } | null;
      strongest: { code: string; avg: number } | null;
    } | null = null;
    if (gradedEssays.length > 0) {
      const sums = { c1: 0, c2: 0, c3: 0, c4: 0, c5: 0, total: 0 };
      for (const ge of gradedEssays) {
        sums.c1 += Number(ge.c1 ?? 0);
        sums.c2 += Number(ge.c2 ?? 0);
        sums.c3 += Number(ge.c3 ?? 0);
        sums.c4 += Number(ge.c4 ?? 0);
        sums.c5 += Number(ge.c5 ?? 0);
        sums.total += Number(ge.total ?? 0);
      }
      const n = gradedEssays.length;
      const averages = {
        c1: Math.round(sums.c1 / n),
        c2: Math.round(sums.c2 / n),
        c3: Math.round(sums.c3 / n),
        c4: Math.round(sums.c4 / n),
        c5: Math.round(sums.c5 / n),
      };
      const sorted = (['c1', 'c2', 'c3', 'c4', 'c5'] as const)
        .map((k) => ({ code: k.toUpperCase(), avg: averages[k] }))
        .sort((a, b) => a.avg - b.avg);
      competencyStats = {
        count: n,
        avgTotal: Math.round(sums.total / n),
        averages,
        weakest: sorted[0],
        strongest: sorted[sorted.length - 1],
      };
    }

    const allDoneExams = db
      .prepare(
        `SELECT e.id, e.delivery_mode, e.duration_sec,
          COALESCE(SUM(b.correct), 0) as correct,
          COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))), 0) as valid_questions
         FROM exams e
         LEFT JOIN exam_blocks b ON b.exam_id = e.id
         WHERE e.deleted_at IS NULL AND e.status = 'done'
         GROUP BY e.id`
      )
      .all() as Array<{ id: number; delivery_mode: string; duration_sec: number; correct: number; valid_questions: number }>;

    let printedCount = 0;
    let digitalCount = 0;
    let printedCorrect = 0;
    let printedQ = 0;
    let digitalCorrect = 0;
    let digitalQ = 0;
    let totalTimedExamSec = 0;
    let totalTimedExamQ = 0;

    for (const ex of allDoneExams) {
      if (ex.delivery_mode === 'printed') {
        printedCount++;
        printedCorrect += ex.correct;
        printedQ += ex.valid_questions;
      } else {
        digitalCount++;
        digitalCorrect += ex.correct;
        digitalQ += ex.valid_questions;
      }
      if (ex.duration_sec > 0 && ex.valid_questions > 0) {
        totalTimedExamSec += ex.duration_sec;
        totalTimedExamQ += ex.valid_questions;
      }
    }

    const deliveryStats = {
      printed: printedCount,
      digital: digitalCount,
      printedAvgPct: printedQ > 0 ? Math.round((printedCorrect / printedQ) * 100) : null,
      digitalAvgPct: digitalQ > 0 ? Math.round((digitalCorrect / digitalQ) * 100) : null,
    };

    const paceStats = {
      totalExamSec: totalTimedExamSec,
      totalQuestionsAnswered: totalTimedExamQ,
      avgMinPerQuestion: totalTimedExamQ > 0 ? Number((totalTimedExamSec / 60 / totalTimedExamQ).toFixed(2)) : null,
      enemBenchmarkMin: 3.0,
    };

    const dayOffAllCount = Number((db.prepare('SELECT COUNT(*) as c FROM day_offs').get() as { c: number }).c);
    const isTodayDayOff = Boolean(db.prepare('SELECT 1 FROM day_offs WHERE date = ?').get(todayIso));
    const dayOffStats = {
      totalInMonth: heatDayOffs.length,
      totalAll: dayOffAllCount,
      isTodayDayOff,
    };

    const goalRows = db
      .prepare('SELECT id, title, target_value, current_value, unit FROM goals WHERE deleted_at IS NULL AND active = 1 ORDER BY id ASC')
      .all() as Array<{ id: number; title: string; target_value: number; current_value: number; unit: string }>;
    const goalsCompleted = goalRows.filter((g) => g.target_value > 0 && g.current_value >= g.target_value).length;
    const goalsAvgPct =
      goalRows.length > 0
        ? Math.round(
            goalRows.reduce((acc, g) => acc + Math.min(100, (g.current_value / Math.max(1, g.target_value)) * 100), 0) /
              goalRows.length
          )
        : 0;

    const errorRows = db
      .prepare('SELECT area, reason, reviewed, next_review_date FROM errors WHERE deleted_at IS NULL')
      .all() as Array<{ area: string; reason: string; reviewed: number; next_review_date: string | null }>;

    const byReason: Record<string, number> = {};
    const byArea: Record<string, number> = {};
    let dueToday = 0;
    let reviewedCount = 0;
    for (const er of errorRows) {
      byReason[er.reason] = (byReason[er.reason] ?? 0) + 1;
      byArea[er.area] = (byArea[er.area] ?? 0) + 1;
      if (er.reviewed > 0) reviewedCount++;
      if (!er.next_review_date || er.next_review_date <= todayIso) dueToday++;
    }

    const readingOverview = buildReadingStatsData(db, todayIso, 30);
    const activeBooksTop = readingOverview.books
      .filter((b) => b.status === 'reading')
      .slice(0, 3)
      .map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        cover_path: b.cover_path,
        color: b.color,
        current_page: b.current_page,
        total_pages: b.total_pages,
        medium: b.medium,
        purpose: b.purpose,
        pace: computeRequiredReadingPace(b as Book, todayIso),
      }));

    const repTotal = Number((db.prepare('SELECT COUNT(*) as c FROM repertoires WHERE deleted_at IS NULL').get() as { c: number }).c);
    const repDue = Number(
      (
        db
          .prepare('SELECT COUNT(*) as c FROM repertoires WHERE deleted_at IS NULL AND (next_review_date IS NULL OR next_review_date <= ?)')
          .get(todayIso) as { c: number }
      ).c
    );
    const repAxesCovered = Number(
      (
        db
          .prepare('SELECT COUNT(DISTINCT axis_id) as c FROM repertoires WHERE deleted_at IS NULL AND axis_id IS NOT NULL')
          .get() as { c: number }
      ).c
    );

    const streakSum = buildStudyStreakSummary(todayIso);

    const enemEssaysForAvg = essaysEvolution.filter(
      (e) => (!e.exam_board || e.exam_board === 'ENEM') && e.total !== null && e.total !== undefined
    );
    let essaysAvgFormatted: string | null = null;
    if (enemEssaysForAvg.length >= 2) {
      const avgEnem =
        enemEssaysForAvg.reduce((acc, e) => acc + Number(e.total ?? 0), 0) / enemEssaysForAvg.length;
      essaysAvgFormatted = formatEssayScore(Math.round(avgEnem), 1000, 'ENEM');
    } else if (essaysEvolution.length >= 2) {
      const latestBoard = (essaysEvolution[essaysEvolution.length - 1]?.exam_board || 'ENEM') as ExamBoard;
      const sameBoardEssays = essaysEvolution.filter(
        (e) => (e.exam_board || 'ENEM') === latestBoard && e.total !== null && e.total !== undefined
      );
      if (sameBoardEssays.length >= 2) {
        const avgBoard =
          sameBoardEssays.reduce((acc, e) => acc + Number(e.total ?? 0), 0) / sameBoardEssays.length;
        const maxBoard = Number(sameBoardEssays[0]?.max_score ?? (latestBoard === 'UNIRV' ? 8 : latestBoard === 'UFG' ? 24 : 1000));
        essaysAvgFormatted = formatEssayScore(avgBoard, maxBoard, latestBoard);
      }
    }

    const totalAllExamCorrect = allDoneExams.reduce((acc, ex) => acc + Number(ex.correct || 0), 0);
    const totalAllExamValidQ = allDoneExams.reduce((acc, ex) => acc + Number(ex.valid_questions || 0), 0);
    const examsAvgPctAll =
      totalAllExamValidQ > 0 ? Math.round((totalAllExamCorrect / totalAllExamValidQ) * 100) : null;
    const lastDoneExam = examsRecent[0];
    const lastExamSummary =
      lastDoneExam && Number(lastDoneExam.total_questions || 0) > 0
        ? {
            correct: Number(lastDoneExam.total_correct || 0),
            total: Number(lastDoneExam.total_questions || 0),
          }
        : null;

    const allSessionsForPeak = db
      .prepare('SELECT started_at, duration_sec FROM study_sessions WHERE deleted_at IS NULL')
      .all() as Array<{ started_at: number; duration_sec: number }>;
    const allHourMinutes = new Array<number>(24).fill(0);
    let totalAllStudySecForPeak = 0;
    for (const s of allSessionsForPeak) {
      const dur = Math.max(0, Number(s.duration_sec || 0));
      totalAllStudySecForPeak += dur;
      const startHour = new Date(s.started_at).getHours();
      if (dur <= 3600) {
        allHourMinutes[startHour] += Math.round(dur / 60);
      } else {
        let rem = dur;
        let h = startHour;
        let safety = 0;
        while (rem > 0 && safety < 24) {
          const slice = Math.min(rem, 3600);
          allHourMinutes[h % 24] += Math.round(slice / 60);
          rem -= slice;
          h++;
          safety++;
        }
      }
    }
    let greetingPeakHour: number | null = null;
    if (Math.floor(totalAllStudySecForPeak / 60) >= 300) {
      let bestHour = 0;
      let bestMinutes = -1;
      for (let h = 0; h < 24; h++) {
        if (allHourMinutes[h] > bestMinutes) {
          bestMinutes = allHourMinutes[h];
          bestHour = h;
        }
      }
      if (bestMinutes > 0) greetingPeakHour = bestHour;
    }

    const greetingContext: DashboardGreetingContext = {
      todayStudyMinutes: streakSum.todayStudyMinutes,
      streakAtRisk: streakSum.streakAtRisk,
      remainingMinutesToday: streakSum.remainingMinutesToday,
      nextTierLabel: streakSum.nextTier?.label ?? null,
      daysToNextTier: streakSum.daysToNextTier,
      essaysAvgFormatted,
      essaysGradedCount: essaysEvolution.length,
      weakestCompetency: gradedEssays.length >= 2 ? (competencyStats?.weakest ?? null) : null,
      strongestCompetency: gradedEssays.length >= 2 ? (competencyStats?.strongest ?? null) : null,
      examsAvgPct: examsAvgPctAll,
      lastExam: lastExamSummary,
      peakHour: greetingPeakHour,
    };

    res.json(
      ok({
        todayIso,
        range,
        from,
        to,
        kpis: {
          study_sec: studyCur,
          study_prev_sec: studyPrev,
          streak,
          essays_count: Number(essayStats.c),
          essays_avg: essayStats.avg_total ? Math.round(essayStats.avg_total) : null,
          essays_avg_percent: essayStats.avg_percent ? Math.round(essayStats.avg_percent * 10) / 10 : null,
          exams_count: Number(examStats.c),
          exams_avg_percent: examStats.questions > 0 ? Math.round((examStats.correct / examStats.questions) * 100) : null,
          tasks_done: todayTasksDone,
          tasks_total: todayTasks.length,
          week_sec: weekSec,
          weekly_goal_hours: weeklyGoalHours,
        },
        todayTasks,
        upcoming: {
          exams: upcomingExams,
          events: upcomingEvents,
          tasks: upcomingTasks,
        },
        heatmap: { month: monthStr, days: heatmap },
        bySubject,
        dailySeries: Array.from(dailyMap.values()),
        essaysEvolution,
        examsEvolution,
        essaysRecent,
        examsRecent,
        areaPerformance,
        competencyStats,
        deliveryStats,
        paceStats,
        dayOffStats,
        goalsSummary: {
          total: goalRows.length,
          completed: goalsCompleted,
          avgPct: goalsAvgPct,
          items: goalRows.slice(0, 4),
        },
        errorStats: {
          total: errorRows.length,
          dueToday,
          reviewedCount,
          byReason,
          byArea,
        },
        readingSummary: {
          activeCount: readingOverview.kpis.reading,
          doneCount: readingOverview.kpis.done,
          pagesToday: readingOverview.kpis.pagesToday,
          pagesWeek: readingOverview.kpis.pagesWeek,
          secWeek: readingOverview.kpis.secWeek,
          streak: readingOverview.kpis.currentStreak,
          readingCountsTowardStudyGoal: countsReading,
          activeBooks: activeBooksTop,
        },
        repertoireSummary: {
          total: repTotal,
          dueToday: repDue,
          axesCovered: repAxesCovered,
        },
        milestoneSummary: buildMilestoneSummary(todayIso),
        gamification: buildGamificationSummary(todayIso),
        studyStreak: streakSum,
        greetingContext,
        hourlyDistribution: dashAnalytics.hourlyDistribution,
        areaStudyDistribution: dashAnalytics.areaDistribution,
        consistencyStats: dashAnalytics.consistencyStats,
        ddays,
        recentActivity,
        backupStatus,
        insights,
      })
    );
  });
}
