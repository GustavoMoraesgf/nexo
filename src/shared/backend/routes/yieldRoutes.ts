import { z } from 'zod';
import {
  addDaysISO,
  computeStudyDay,
  getMonthBounds,
  getWeekBounds,
  parseDateISO,
} from '../../rules.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import { buildYieldAnalysis, parseCheckinBedWakeSleepHours } from '../../yieldAnalytics.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import type { ExamBlock, StudyCheckin } from '../../types.ts';

function computeYieldBounds(
  db: DbLike,
  todayIso: string,
  rawRange: string,
  customFrom?: string,
  customTo?: string
): { from: string; to: string; range: string } {
  const range = rawRange || 'all';
  let from = todayIso;
  let to = todayIso;

  if (range === '7d' || range === 'week') {
    if (range === 'week') {
      const wb = getWeekBounds(todayIso);
      from = wb.from;
      to = wb.to;
    } else {
      from = addDaysISO(todayIso, -6);
      to = todayIso;
    }
  } else if (range === '30d' || range === 'month') {
    if (range === 'month') {
      const dt = parseDateISO(todayIso);
      const mb = getMonthBounds(dt.getFullYear(), dt.getMonth());
      from = mb.from;
      to = mb.to;
    } else {
      from = addDaysISO(todayIso, -29);
      to = todayIso;
    }
  } else if (range === '90d') {
    from = addDaysISO(todayIso, -89);
    to = todayIso;
  } else if (range === 'cycle') {
    const cyc = db
      .prepare('SELECT start_date, end_date FROM cycles WHERE active = 1 AND deleted_at IS NULL LIMIT 1')
      .get() as { start_date: string; end_date: string } | undefined;
    if (cyc) {
      from = cyc.start_date;
      to = cyc.end_date > todayIso ? todayIso : cyc.end_date;
    } else {
      from = addDaysISO(todayIso, -29);
      to = todayIso;
    }
  } else if (range === 'custom' && customFrom && customTo) {
    from = customFrom <= customTo ? customFrom : customTo;
    to = customFrom <= customTo ? customTo : customFrom;
  } else {
    const bounds = db
      .prepare(
        `SELECT MIN(dt) as min_dt, MAX(dt) as max_dt FROM (
          SELECT study_day as dt FROM study_sessions WHERE deleted_at IS NULL
          UNION ALL
          SELECT done_date as dt FROM essays WHERE deleted_at IS NULL
          UNION ALL
          SELECT date as dt FROM exams WHERE deleted_at IS NULL AND status = 'done'
          UNION ALL
          SELECT date as dt FROM study_checkins
          UNION ALL
          SELECT date as dt FROM day_offs
        ) WHERE dt IS NOT NULL AND dt != ''`
      )
      .get() as { min_dt: string | null; max_dt: string | null } | undefined;

    const minCandidate = bounds?.min_dt && bounds.min_dt < todayIso ? bounds.min_dt : addDaysISO(todayIso, -13);
    const maxCandidate = bounds?.max_dt && bounds.max_dt > todayIso ? bounds.max_dt : todayIso;
    from = minCandidate;
    to = maxCandidate;
    return { from, to, range: 'all' };
  }

  return { from, to, range };
}

export function registerYieldRoutes(router: AppRouterLike, db: DbLike, _platform: BackendPlatform) {
  router.get('/yield/full', (req, res) => {
    const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(Date.now(), rolloverHour);
    const rawRange = String(req.query.range || 'all');
    const customFrom = typeof req.query.from === 'string' ? req.query.from : undefined;
    const customTo = typeof req.query.to === 'string' ? req.query.to : undefined;

    const { from, to, range } = computeYieldBounds(db, todayIso, rawRange, customFrom, customTo);
    const extFrom = addDaysISO(from, -2);

    const ignoreLeisureNightReading = getSettingValue<boolean>(db, 'ignoreLeisureNightReading', false);

    const rawSessions = db
      .prepare(
        `SELECT ss.id, ss.subject_id, ss.book_id, ss.started_at, ss.ended_at, ss.duration_sec, ss.study_day,
                b.purpose as book_purpose, b.purposes_json as book_purposes_json
         FROM study_sessions ss
         LEFT JOIN books b ON b.id = ss.book_id
         WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ?
         ORDER BY ss.started_at ASC`
      )
      .all(extFrom, to) as Array<{
      id: number;
      subject_id: number;
      book_id: number | null;
      started_at: number;
      ended_at: number;
      duration_sec: number;
      study_day: string;
      book_purpose: string | null;
      book_purposes_json: string | null;
    }>;

    const sessions = rawSessions
      .filter((ss) => {
        if (!ignoreLeisureNightReading || !ss.book_id) return true;
        const startHour = new Date(ss.started_at).getHours();
        const isNight = startHour >= 22 || startHour < rolloverHour;
        if (!isNight) return true;
        const pMain = (ss.book_purpose || '').toLowerCase();
        const pJson = (ss.book_purposes_json || '').toLowerCase();
        const isLeisure = pMain.includes('lazer') || pJson.includes('lazer');
        return !isLeisure;
      })
      .map(({ id, subject_id, started_at, ended_at, duration_sec, study_day }) => ({
        id,
        subject_id,
        started_at,
        ended_at,
        duration_sec,
        study_day,
      }));

    const examRows = db
      .prepare(
        `SELECT e.id, e.name, e.date, e.status, e.duration_sec, es2.total as essay_score
         FROM exams e
         LEFT JOIN essays es2 ON es2.id = e.essay_id AND es2.deleted_at IS NULL
         WHERE e.deleted_at IS NULL AND e.status = 'done'
         ORDER BY e.date ASC, e.id ASC`
      )
      .all() as Array<{
      id: number;
      name: string;
      date: string;
      status: string;
      duration_sec: number;
      essay_score: number | null;
    }>;

    const blocks = db
      .prepare('SELECT id, exam_id, area, questions, correct, blank, annulled, tri_score, time_sec FROM exam_blocks ORDER BY id ASC')
      .all() as ExamBlock[];
    const blocksByExam = new Map<number, ExamBlock[]>();
    for (const b of blocks) {
      const list = blocksByExam.get(b.exam_id) ?? [];
      list.push(b);
      blocksByExam.set(b.exam_id, list);
    }

    const exams = examRows.map((e) => {
      const exBlocks = blocksByExam.get(e.id) ?? [];
      let totalCorrect = 0;
      let totalValid = 0;
      const tris: number[] = [];
      for (const b of exBlocks) {
        const ann = Math.max(0, Number(b.annulled ?? 0));
        const valid = Math.max(0, Number(b.questions ?? 45) - ann);
        totalCorrect += Math.max(0, Math.min(valid, Number(b.correct ?? 0)));
        totalValid += valid;
        if (typeof b.tri_score === 'number' && !Number.isNaN(b.tri_score)) {
          tris.push(b.tri_score);
        }
      }
      const percent = totalValid > 0 ? Math.round((totalCorrect / totalValid) * 100) : null;
      const avg_tri = tris.length > 0 ? Number((tris.reduce((a, b) => a + b, 0) / tris.length).toFixed(1)) : null;
      const min_per_question =
        e.duration_sec > 0 && totalValid > 0 ? Number((e.duration_sec / 60 / totalValid).toFixed(2)) : null;

      return {
        id: e.id,
        name: e.name,
        date: e.date,
        status: e.status,
        duration_sec: Number(e.duration_sec ?? 0),
        percent,
        avg_tri,
        min_per_question,
        essay_total: e.essay_score !== null && e.essay_score !== undefined ? Number(e.essay_score) : null,
      };
    });

    const essays = db
      .prepare(
        `SELECT id, theme, done_date, total, status, time_spent_sec
         FROM essays
         WHERE deleted_at IS NULL
         ORDER BY done_date ASC, id ASC`
      )
      .all() as Array<{
      id: number;
      theme: string;
      done_date: string;
      total: number | null;
      status: string;
      time_spent_sec: number | null;
    }>;

    const tasks = db
      .prepare('SELECT id, date, repeat_rule, done, duration_min FROM tasks WHERE deleted_at IS NULL')
      .all() as Array<{
      id: number;
      date: string;
      repeat_rule: string | null;
      done: number;
      duration_min: number | null;
    }>;

    const taskOccurrences = db
      .prepare('SELECT task_id, date as occ_date, done FROM task_occurrences WHERE date BETWEEN ? AND ?')
      .all(from, to) as Array<{
      task_id: number;
      occ_date: string;
      done: number;
    }>;

    const errors = db
      .prepare('SELECT id, reason, created_at FROM errors WHERE deleted_at IS NULL')
      .all() as Array<{
      id: number;
      reason: string;
      created_at: number;
    }>;

    const dayOffs = db.prepare('SELECT date FROM day_offs').all() as Array<{ date: string }>;
    const checkins = db
      .prepare('SELECT * FROM study_checkins ORDER BY date DESC')
      .all() as StudyCheckin[];
    const scheduleTemplates = db
      .prepare('SELECT day_of_week, start_time, end_time, active FROM weekly_schedule_templates WHERE deleted_at IS NULL')
      .all() as Array<{ day_of_week: number; start_time: string; end_time: string; active: number }>;
    const scheduleEntries = db
      .prepare(
        `SELECT entry_date, day_of_week, start_time, end_time, status, feedback_focus, feedback_fatigue
         FROM weekly_schedule_entries
         WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ?`
      )
      .all(from, to) as Array<{
      entry_date: string;
      day_of_week: number;
      start_time: string;
      end_time: string;
      status: string;
      feedback_focus: number | null;
      feedback_fatigue: number | null;
    }>;

    const payload = buildYieldAnalysis({
      from,
      to,
      todayIso,
      range,
      rolloverHour,
      sessions,
      exams,
      essays,
      tasks,
      taskOccurrences,
      errors,
      dayOffs,
      checkins,
      scheduleTemplates,
      scheduleEntries,
    });

    const easyWrongQuestions = db
      .prepare(
        `SELECT eq.updated_at
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         WHERE eq.deleted_at IS NULL
           AND eq.difficulty = 'facil'
           AND eq.is_correct = 0
           AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))`
      )
      .all() as Array<{ updated_at: number }>;

    if (easyWrongQuestions.length > 0) {
      const deprivedDates = new Set(
        payload.trajectory.filter((d) => d.sleepStatus === 'deprived').map((d) => d.date)
      );
      let deprivedEasyWrong = 0;
      for (const row of easyWrongQuestions) {
        if (!row.updated_at) continue;
        const day = computeStudyDay(Number(row.updated_at), rolloverHour);
        if (deprivedDates.has(day)) deprivedEasyWrong += 1;
      }
      if (deprivedEasyWrong > 0) {
        payload.panoramas.push({
          id: 'question-bank-sleep-easy-errors',
          kind: 'warning',
          badge: 'Banco de Questões × Sono',
          title: `Você errou ${deprivedEasyWrong} questão(ões) fáceis em dias com <6h de sono`,
          summary: `Das ${easyWrongQuestions.length} questões fáceis erradas no Banco de Questões, ${deprivedEasyWrong} ocorreram em dias classificados como privação de sono.`,
          metricLeft: `${deprivedEasyWrong} erro(s) fáceis`,
          metricRight: `${deprivedDates.size} dia(s) com <6h de sono`,
        });
      }
    }

    res.json({
      ...payload,
      settings: { ignoreLeisureNightReading },
    });
  });

  router.get('/yield/checkins', (_req, res) => {
    const rows = db.prepare('SELECT * FROM study_checkins ORDER BY date DESC').all() as StudyCheckin[];
    res.json(rows);
  });

  router.post('/yield/checkin', (req, res) => {
    const schema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      sleep_hours: z.number().min(0).max(24).nullable().optional(),
      sleep_quality: z.number().int().min(1).max(5).nullable().optional(),
      energy_level: z.number().int().min(1).max(5).nullable().optional(),
      fatigue_level: z.number().int().min(1).max(5).nullable().optional(),
      bedtime: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .nullable()
        .optional()
        .or(z.literal('')),
      wake_time: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .nullable()
        .optional()
        .or(z.literal('')),
      caffeine_late: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      notes: z.string().max(400).nullable().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'INVALID', message: 'Dados do check-in de sono inválidos.' } });
    }

    const d = parsed.data;
    const now = Date.now();
    const bedtime = d.bedtime && d.bedtime.trim() ? d.bedtime.trim() : null;
    const wakeTime = d.wake_time && d.wake_time.trim() ? d.wake_time.trim() : null;
    const derivedSleep = parseCheckinBedWakeSleepHours(bedtime, wakeTime);
    const sleepHours =
      typeof d.sleep_hours === 'number' && !Number.isNaN(d.sleep_hours)
        ? Number(d.sleep_hours.toFixed(1))
        : derivedSleep;
    const caffeineLate = d.caffeine_late === true || d.caffeine_late === 1 ? 1 : 0;

    db.prepare(
      `INSERT INTO study_checkins (
        date, sleep_hours, sleep_quality, energy_level, fatigue_level,
        bedtime, wake_time, caffeine_late, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET
        sleep_hours = excluded.sleep_hours,
        sleep_quality = excluded.sleep_quality,
        energy_level = excluded.energy_level,
        fatigue_level = excluded.fatigue_level,
        bedtime = excluded.bedtime,
        wake_time = excluded.wake_time,
        caffeine_late = excluded.caffeine_late,
        notes = excluded.notes,
        updated_at = excluded.updated_at`
    ).run(
      d.date,
      sleepHours ?? null,
      d.sleep_quality ?? null,
      d.energy_level ?? null,
      d.fatigue_level ?? null,
      bedtime,
      wakeTime,
      caffeineLate,
      d.notes?.trim() || null,
      now,
      now
    );

    logActivity(db, 'checkin', null, 'upsert', `Check-in de sono/energia registrado em ${d.date}`, true);
    const saved = db.prepare('SELECT * FROM study_checkins WHERE date = ?').get(d.date) as StudyCheckin;
    res.json(saved);
  });

  router.delete('/yield/checkin/:date', (req, res) => {
    const date = String(req.params.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: { code: 'INVALID_DATE', message: 'Data inválida.' } });
    }
    db.prepare('DELETE FROM study_checkins WHERE date = ?').run(date);
    logActivity(db, 'checkin', null, 'delete', `Check-in de sono removido (${date})`, true);
    res.json({ ok: true });
  });
}
