import type { Exam, ExamTimerConfig } from './types.ts';

export const DEFAULT_EXAM_TIMER_CONFIG: ExamTimerConfig = {
  enemDay1Min: 330, // 5h30
  enemDay2Min: 300, // 5h00
  enemCustomMin: 300, // 5h00
  unirvMin: 270, // 4h30
  ufgMatutinoMin: 240, // 4h00
  ufgVespertinoMin: 240, // 4h00
  ufgCompletoMin: 240, // 4h00
  fuvestFase1Min: 300, // 5h00
  fuvestFase2Min: 240, // 4h00
  customSessionMinutes: {},
};

function clampMinutes(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 10 || n > 1440) return fallback;
  return Math.round(n);
}

export function normalizeExamTimerConfig(raw: unknown): ExamTimerConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawCustom =
    obj.customSessionMinutes && typeof obj.customSessionMinutes === 'object'
      ? (obj.customSessionMinutes as Record<string, unknown>)
      : {};

  const customSessionMinutes: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawCustom)) {
    const num = Number(v);
    if (Number.isFinite(num) && num >= 10 && num <= 1440) {
      customSessionMinutes[String(k)] = Math.round(num);
    }
  }

  return {
    enemDay1Min: clampMinutes(obj.enemDay1Min, DEFAULT_EXAM_TIMER_CONFIG.enemDay1Min),
    enemDay2Min: clampMinutes(obj.enemDay2Min, DEFAULT_EXAM_TIMER_CONFIG.enemDay2Min),
    enemCustomMin: clampMinutes(obj.enemCustomMin, DEFAULT_EXAM_TIMER_CONFIG.enemCustomMin),
    unirvMin: clampMinutes(obj.unirvMin, DEFAULT_EXAM_TIMER_CONFIG.unirvMin),
    ufgMatutinoMin: clampMinutes(obj.ufgMatutinoMin, DEFAULT_EXAM_TIMER_CONFIG.ufgMatutinoMin),
    ufgVespertinoMin: clampMinutes(obj.ufgVespertinoMin, DEFAULT_EXAM_TIMER_CONFIG.ufgVespertinoMin),
    ufgCompletoMin: clampMinutes(obj.ufgCompletoMin, DEFAULT_EXAM_TIMER_CONFIG.ufgCompletoMin),
    fuvestFase1Min: clampMinutes(obj.fuvestFase1Min, DEFAULT_EXAM_TIMER_CONFIG.fuvestFase1Min),
    fuvestFase2Min: clampMinutes(obj.fuvestFase2Min, DEFAULT_EXAM_TIMER_CONFIG.fuvestFase2Min),
    customSessionMinutes,
  };
}

export function resolveExamTargetSeconds(
  exam: Pick<
    Exam,
    'target_duration_sec' | 'session_id' | 'session_kind' | 'exam_board' | 'enem_day' | 'shift_kind' | 'fuvest_phase' | 'blocks'
  >,
  settings?: Record<string, unknown> | null
): { seconds: number; source: 'exam_override' | 'session_custom' | 'board_default' } {
  if (typeof exam.target_duration_sec === 'number' && exam.target_duration_sec >= 60) {
    return { seconds: Math.round(exam.target_duration_sec), source: 'exam_override' };
  }

  const cfg = normalizeExamTimerConfig(settings?.examTimerConfig);

  if (exam.session_kind === 'custom' && exam.session_id) {
    const customMin = cfg.customSessionMinutes[String(exam.session_id)];
    if (typeof customMin === 'number' && customMin >= 10) {
      return { seconds: customMin * 60, source: 'session_custom' };
    }
  }

  const board =
    exam.exam_board ??
    (exam.session_kind === 'unirv_past'
      ? 'UNIRV'
      : exam.session_kind === 'ufg_past'
        ? 'UFG'
        : exam.session_kind === 'fuvest_past'
          ? 'FUVEST'
          : 'ENEM');
  if (board === 'UNIRV') {
    return { seconds: cfg.unirvMin * 60, source: 'board_default' };
  }

  if (board === 'UFG') {
    if (exam.shift_kind === 'matutino') {
      return { seconds: cfg.ufgMatutinoMin * 60, source: 'board_default' };
    }
    if (exam.shift_kind === 'vespertino') {
      return { seconds: cfg.ufgVespertinoMin * 60, source: 'board_default' };
    }
    return { seconds: cfg.ufgCompletoMin * 60, source: 'board_default' };
  }

  if (board === 'FUVEST') {
    if (exam.fuvest_phase === 'fase2_dia1' || exam.fuvest_phase === 'fase2_dia2') {
      return { seconds: cfg.fuvestFase2Min * 60, source: 'board_default' };
    }
    const blockAreas = (exam.blocks ?? []).map((b) => String(b.area));
    if (blockAreas.some((a) => a.startsWith('FUVEST_D1_') || a.startsWith('FUVEST_D2_'))) {
      return { seconds: cfg.fuvestFase2Min * 60, source: 'board_default' };
    }
    return { seconds: cfg.fuvestFase1Min * 60, source: 'board_default' };
  }

  // ENEM (Provas Anteriores or Simulados)
  const areas = new Set((exam.blocks ?? []).map((b) => b.area));
  const isDay1 = exam.enem_day === 1 || (areas.has('LC') && !areas.has('MT') && !areas.has('CN'));
  const isDay2 = exam.enem_day === 2 || (areas.has('MT') && !areas.has('LC') && !areas.has('CH'));

  if (isDay1) {
    return { seconds: cfg.enemDay1Min * 60, source: 'board_default' };
  }
  if (isDay2) {
    return { seconds: cfg.enemDay2Min * 60, source: 'board_default' };
  }
  if (exam.session_kind === 'enem_past') {
    return { seconds: cfg.enemDay2Min * 60, source: 'board_default' };
  }
  return { seconds: cfg.enemCustomMin * 60, source: 'board_default' };
}

export function formatClockHM(tsMs: number): string {
  const d = new Date(tsMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function computeProjectedEndClock(startMs: number, targetSec: number): string {
  return formatClockHM(startMs + Math.max(0, targetSec) * 1000);
}

export function formatMinutesCompact(totalMin: number): string {
  const mins = Math.max(0, Math.round(totalMin));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}min`;
}

export function splitMinutesToHM(totalMin: number): { hours: number; minutes: number } {
  const safe = Math.max(0, Math.round(totalMin));
  return {
    hours: Math.floor(safe / 60),
    minutes: safe % 60,
  };
}
