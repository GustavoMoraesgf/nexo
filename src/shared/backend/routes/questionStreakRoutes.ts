import { z } from 'zod';
import { logActivity } from '../schema.ts';
import { getSettingValue } from '../backup.ts';
import { computeStudyDay } from '../../rules.ts';
import {
  computeQuestionStreakSummary,
  isValidDateIso,
  isValidMonthIso,
} from '../../questionStreak.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';

function buildPayload(db: DbLike, month: string, todayIso: string) {
  const monthGoals = db
    .prepare('SELECT month, daily_goal, created_at, updated_at FROM question_streak_goals ORDER BY month ASC')
    .all() as Array<{ month: string; daily_goal: number; created_at?: number; updated_at?: number }>;

  const dayRecords = db
    .prepare('SELECT date, count, timer_count, note, updated_at FROM question_streak_days ORDER BY date ASC')
    .all() as Array<{
      date: string;
      count: number;
      timer_count?: number;
      note?: string | null;
      updated_at?: number;
    }>;

  return computeQuestionStreakSummary({
    month,
    todayIso,
    monthGoals,
    dayRecords,
  });
}

export function registerQuestionStreakRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
) {
  const getTodayIso = () => {
    const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
    return computeStudyDay(Date.now(), rollover);
  };

  router.get('/question-streak', (req, res) => {
    const todayRaw = typeof req.query.today === 'string' && isValidDateIso(req.query.today)
      ? req.query.today
      : getTodayIso();
    const monthRaw = typeof req.query.month === 'string' && isValidMonthIso(req.query.month)
      ? req.query.month
      : todayRaw.slice(0, 7);

    res.json(buildPayload(db, monthRaw, todayRaw));
  });

  router.put('/question-streak/goal', (req, res) => {
    const schema = z.object({
      month: z.string().refine(isValidMonthIso, 'Mês inválido (use YYYY-MM)'),
      daily_goal: z.coerce.number().int().min(1).max(2000),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION',
          message: 'Meta diária inválida. Escolha um número entre 1 e 2000 questões.',
        },
      });
      return;
    }

    const { month, daily_goal } = parsed.data;
    const now = Date.now();
    db.prepare(
      `INSERT INTO question_streak_goals (month, daily_goal, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(month) DO UPDATE SET
         daily_goal = excluded.daily_goal,
         updated_at = excluded.updated_at`
    ).run(month, daily_goal, now, now);

    logActivity(
      db,
      'question_streak_goal',
      null,
      'update',
      `Meta diária de ${month} definida para ${daily_goal} questões`
    );

    const todayIso = getTodayIso();
    res.json({
      ok: true,
      month,
      daily_goal,
      payload: buildPayload(db, month, todayIso),
    });
  });

  router.put('/question-streak/day', (req, res) => {
    const schema = z.object({
      date: z.string().refine(isValidDateIso, 'Data inválida (use YYYY-MM-DD)'),
      count: z.union([z.null(), z.coerce.number().int().min(0).max(5000)]),
      note: z.string().max(240).nullable().optional(),
      month: z.string().refine(isValidMonthIso).optional(),
      today: z.string().refine(isValidDateIso).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION',
          message: 'Dados inválidos. Informe uma data válida e quantidade entre 0 e 5000.',
        },
      });
      return;
    }

    const { date, count, note } = parsed.data;
    const todayIso = parsed.data.today || getTodayIso();

    if (date > todayIso) {
      res.status(400).json({
        error: {
          code: 'FUTURE_DATE',
          message: 'Não é possível registrar questões para dias futuros.',
        },
      });
      return;
    }

    const now = Date.now();
    const targetMonth = parsed.data.month || date.slice(0, 7);

    if (count === null) {
      db.prepare('DELETE FROM question_streak_days WHERE date = ?').run(date);
      logActivity(
        db,
        'question_streak',
        null,
        'delete',
        `Registro de questões de ${date} removido (dia voltou para sem registro)`
      );
    } else {
      const cleanNote = note !== undefined ? (note ? note.trim() || null : null) : null;
      const existing = db
        .prepare('SELECT timer_count, note FROM question_streak_days WHERE date = ?')
        .get(date) as { timer_count?: number; note?: string | null } | undefined;

      const nextTimerCount = Math.min(Math.max(0, Number(existing?.timer_count) || 0), count);
      const nextNote = note !== undefined ? cleanNote : (existing?.note ?? null);

      db.prepare(
        `INSERT INTO question_streak_days (date, count, timer_count, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET
           count = excluded.count,
           timer_count = excluded.timer_count,
           note = excluded.note,
           updated_at = excluded.updated_at`
      ).run(date, count, nextTimerCount, nextNote, now, now);

      logActivity(
        db,
        'question_streak',
        null,
        'update',
        `Ofensiva de Questões (${date}): ${count} questões registradas`
      );
    }

    res.json({
      ok: true,
      date,
      count,
      payload: buildPayload(db, targetMonth, todayIso),
    });
  });
}
