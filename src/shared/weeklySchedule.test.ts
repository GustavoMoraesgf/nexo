import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScheduleTableGrid,
  computeBlockDurationMinutes,
  findNextAvailableSlotInWeek,
  formatDurationHM,
  generateTimeSlotsRange,
  getMondayOfWeekISO,
  normalizeAndSortTimeSlots,
  numberTempoItems,
  resolveBlockTypeMeta,
  summarizeWeeklySchedule,
  summarizeWeeklyTempo,
  tempoTemplatesToComparableEntries,
} from './weeklySchedule.ts';
import {
  computeProjectedEndClock,
  formatClockHM,
  resolveExamTargetSeconds,
} from './examTimers.ts';
import type { Exam, WeeklyCustomBlockType, WeeklyScheduleEntry, WeeklyTempoTemplate } from './types.ts';

function makeEntry(overrides: Partial<WeeklyScheduleEntry>): WeeklyScheduleEntry {
  return {
    id: 1,
    week_start: '2026-11-30',
    entry_date: '2026-11-30',
    template_id: 1,
    day_of_week: 1,
    start_time: '08:00',
    end_time: '10:00',
    title: 'Matemática',
    block_type: 'study',
    subject_id: 1,
    subject_name: 'Matemática',
    subject_color: '#EA6A12',
    syllabus_key: null,
    color: '#EA6A12',
    notes: null,
    priority: 'normal',
    status: 'pending',
    rescheduled_from_id: null,
    rescheduled_from_day: null,
    rescheduled_to_entry_id: null,
    feedback_focus: null,
    feedback_fatigue: null,
    feedback_note: null,
    actual_minutes: null,
    deleted_at: null,
    created_at: 1000,
    updated_at: 1000,
    ...overrides,
  };
}

test('getMondayOfWeekISO normalizes mid-week and Sunday dates to Monday', () => {
  assert.equal(getMondayOfWeekISO('2026-12-02'), '2026-11-30'); // Wednesday -> Monday
  assert.equal(getMondayOfWeekISO('2026-12-06'), '2026-11-30'); // Sunday -> Monday
  assert.equal(getMondayOfWeekISO('2026-11-30'), '2026-11-30');
});

test('findNextAvailableSlotInWeek skips occupied intervals without overlap and returns null on Sunday', () => {
  const missedMonday = makeEntry({
    id: 10,
    day_of_week: 1,
    start_time: '08:00',
    end_time: '10:00',
    title: 'Matemática',
  });
  const tuesdayMorning = makeEntry({
    id: 11,
    day_of_week: 2,
    entry_date: '2026-12-01',
    start_time: '08:00',
    end_time: '11:00',
    title: 'Biologia',
  });

  const slot = findNextAvailableSlotInWeek({
    missedEntry: missedMonday,
    weekEntries: [missedMonday, tuesdayMorning],
    weekStart: '2026-11-30',
  });

  assert.ok(slot);
  assert.equal(slot.targetDayOfWeek, 2);
  assert.equal(slot.targetDate, '2026-12-01');
  // Respects 15m buffer after Tuesday 11:00 -> 11:15 to 13:15 (2h duration preserved)
  assert.equal(slot.startTime, '11:15');
  assert.equal(slot.endTime, '13:15');
  assert.equal(computeBlockDurationMinutes(slot.startTime, slot.endTime), 120);

  const missedSunday = makeEntry({
    id: 12,
    day_of_week: 7,
    entry_date: '2026-12-06',
    start_time: '14:00',
    end_time: '16:00',
  });
  const sundaySlot = findNextAvailableSlotInWeek({
    missedEntry: missedSunday,
    weekEntries: [missedSunday],
    weekStart: '2026-11-30',
  });
  assert.equal(sundaySlot, null);
});

test('summarizeWeeklySchedule identifies heaviest day, adherence, and custom block type totals', () => {
  const customTypes: WeeklyCustomBlockType[] = [
    {
      key: 'custom_monitoria',
      label: 'Monitoria Química',
      shortLabel: 'Monitoria',
      defaultColor: '#EC4899',
      description: 'Plantão de dúvidas ao vivo',
    },
  ];
  const resolvedCustom = resolveBlockTypeMeta('custom_monitoria', customTypes);
  assert.equal(resolvedCustom.label, 'Monitoria Química');
  assert.equal(resolvedCustom.defaultColor, '#EC4899');
  assert.equal(resolvedCustom.isCustom, true);

  const blocks: WeeklyScheduleEntry[] = [
    makeEntry({
      id: 1,
      day_of_week: 1,
      start_time: '08:00',
      end_time: '10:00',
      status: 'done',
      actual_minutes: 120,
      block_type: 'study',
    }),
    makeEntry({
      id: 2,
      day_of_week: 6,
      entry_date: '2026-12-05',
      start_time: '13:00',
      end_time: '18:30',
      title: 'Simulado ENEM',
      block_type: 'exam',
      subject_id: null,
      subject_name: null,
      status: 'pending',
    }),
    makeEntry({
      id: 3,
      day_of_week: 3,
      entry_date: '2026-12-02',
      start_time: '14:00',
      end_time: '15:30',
      status: 'missed',
    }),
    makeEntry({
      id: 4,
      day_of_week: 4,
      entry_date: '2026-12-03',
      start_time: '19:00',
      end_time: '20:00',
      title: 'Dúvidas de Estequiometria',
      block_type: 'custom_monitoria',
      subject_id: null,
      subject_name: null,
      color: '#EC4899',
      status: 'done',
      actual_minutes: 60,
    }),
  ];

  const sum = summarizeWeeklySchedule(blocks, '2026-11-30', customTypes);
  assert.equal(sum.totalPlannedMinutes, 120 + 330 + 60);
  assert.equal(sum.missedBlocks, 1);
  // Untouched ('pending') block #2 + explicit 'done' blocks #1 & #4 count as fulfilled ("se não clicar, fiz")
  assert.equal(sum.doneBlocks, 3);
  assert.equal(sum.totalCompletedMinutes, 120 + 330 + 60);
  assert.equal(sum.adherencePct, 75); // 3 fulfilled / (3 fulfilled + 1 missed)
  assert.equal(sum.heaviestDay?.dayOfWeek, 6);
  assert.equal(formatDurationHM(sum.heaviestDay?.plannedMinutes ?? 0), '5h30');
  const customTypeBreakdown = sum.byBlockType.find((b) => b.key === 'custom_monitoria');
  assert.ok(customTypeBreakdown);
  assert.equal(customTypeBreakdown.label, 'Monitoria Química');
  assert.equal(customTypeBreakdown.color, '#EC4899');
  assert.equal(customTypeBreakdown.plannedMinutes, 60);
});

test('generateTimeSlotsRange, normalizeAndSortTimeSlots, and buildScheduleTableGrid support merged spans and extra rows', () => {
  const generated = generateTimeSlotsRange('08:00', '11:00', 60);
  assert.equal(generated.length, 3);
  assert.deepEqual(
    generated.map((s) => `${s.start_time}-${s.end_time}`),
    ['08:00-09:00', '09:00-10:00', '10:00-11:00']
  );

  const deduped = normalizeAndSortTimeSlots([
    { id: 'b', start_time: '10:00', end_time: '11:00' },
    { id: 'a', start_time: '08:00', end_time: '09:00' },
    { id: 'dup', start_time: '08:00', end_time: '09:00' },
    { id: 'invalid', start_time: '12:00', end_time: '11:00' },
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].start_time, '08:00');

  const items = [
    // Spans 2 contiguous rows on Monday (08:00-09:00 + 09:00-10:00)
    makeEntry({ id: 1, day_of_week: 1, start_time: '08:00', end_time: '10:00', title: 'Matemática' }),
    // Fits single row on Wednesday (10:00-11:00)
    makeEntry({ id: 2, day_of_week: 3, start_time: '10:00', end_time: '11:00', title: 'História' }),
    // Unaligned rescheduled slot creates an extra row without hiding it
    makeEntry({ id: 3, day_of_week: 5, start_time: '13:15', end_time: '15:15', title: 'Física' }),
  ];

  const grid = buildScheduleTableGrid(generated, items);
  assert.equal(grid.length, 4); // 3 configured + 1 extra row (13:15-15:15)
  assert.equal(grid[0].isConfiguredRow, true);
  assert.equal(grid[0].cells[1].kind, 'item');
  assert.equal(grid[0].cells[1].rowSpan, 1);
  assert.equal(grid[0].cells[1].items[0].title, 'Matemática');
  assert.equal(grid[1].cells[1].kind, 'item');
  assert.equal(grid[1].cells[1].rowSpan, 1);
  assert.equal(grid[1].cells[1].items[0].title, 'Matemática');
  assert.equal(grid[2].cells[3].kind, 'item');
  assert.equal(grid[2].cells[3].rowSpan, 1);
  assert.equal(grid[3].isConfiguredRow, false);
  assert.equal(grid[3].slot.start_time, '13:15');
  assert.equal(grid[3].cells[5].kind, 'item');
  assert.equal(grid[3].cells[5].items[0].title, 'Física');

  const mergedGrid = buildScheduleTableGrid(generated, items, { repeatMultiHourRows: false });
  assert.equal(mergedGrid[0].cells[1].rowSpan, 2);
  assert.equal(mergedGrid[1].cells[1].kind, 'spanned');
});

test('resolveExamTargetSeconds honors exam override, custom session setting, and board defaults + projected end clock', () => {
  const customExam = {
    session_id: 42,
    session_kind: 'custom',
    exam_board: 'ENEM',
    enem_day: null,
    shift_kind: null,
    target_duration_sec: null,
    blocks: [{ area: 'CN' }, { area: 'MT' }],
  } as unknown as Exam;

  const settings = {
    examTimerConfig: {
      enemDay1Min: 345,
      enemDay2Min: 315,
      enemCustomMin: 240,
      unirvMin: 260,
      ufgMatutinoMin: 210,
      ufgVespertinoMin: 240,
      ufgCompletoMin: 255,
      customSessionMinutes: {
        '42': 195, // 3h15
      },
    },
  };

  assert.deepEqual(resolveExamTargetSeconds(customExam, settings), {
    seconds: 195 * 60,
    source: 'session_custom',
  });

  const day1Enem = {
    ...customExam,
    session_id: 1,
    session_kind: 'enem_past',
    enem_day: 1,
  } as unknown as Exam;
  assert.deepEqual(resolveExamTargetSeconds(day1Enem, settings), {
    seconds: 345 * 60,
    source: 'board_default',
  });

  const startMs = new Date(2026, 11, 2, 11, 10, 0).getTime();
  assert.equal(formatClockHM(startMs), '11:10');
  assert.equal(computeProjectedEndClock(startMs, 4 * 3600), '15:10');
});

test('numberTempoItems, tempoTemplatesToComparableEntries, and summarizeWeeklyTempo track numbered tempos and breaks accurately', () => {
  const templates: WeeklyTempoTemplate[] = [
    {
      id: 101,
      day_of_week: 1,
      position: 1,
      kind: 'tempo',
      title: 'Biologia',
      duration_min: 60,
      block_type: 'study',
      subject_id: 2,
      subject_name: 'Biologia',
      subject_color: '#10B981',
      syllabus_key: null,
      color: '#10B981',
      notes: null,
      priority: 'normal',
      active: 1,
      deleted_at: null,
      created_at: 1000,
      updated_at: 1000,
    },
    {
      id: 102,
      day_of_week: 1,
      position: 2,
      kind: 'intervalo',
      title: 'Intervalo',
      duration_min: 15,
      block_type: 'study',
      subject_id: null,
      subject_name: null,
      subject_color: null,
      syllabus_key: null,
      color: '#64748B',
      notes: null,
      priority: 'normal',
      active: 1,
      deleted_at: null,
      created_at: 1000,
      updated_at: 1000,
    },
    {
      id: 103,
      day_of_week: 1,
      position: 3,
      kind: 'tempo',
      title: 'Matemática',
      duration_min: 90,
      block_type: 'practice',
      subject_id: 1,
      subject_name: 'Matemática',
      subject_color: '#EA6A12',
      syllabus_key: null,
      color: '#EA6A12',
      notes: null,
      priority: 'high',
      active: 1,
      deleted_at: null,
      created_at: 1000,
      updated_at: 1000,
    },
    {
      id: 104,
      day_of_week: 2,
      position: 1,
      kind: 'tempo',
      title: 'Redação',
      duration_min: 60,
      block_type: 'essay',
      subject_id: null,
      subject_name: null,
      subject_color: null,
      syllabus_key: null,
      color: '#6366F1',
      notes: null,
      priority: 'normal',
      active: 0,
      deleted_at: null,
      created_at: 1000,
      updated_at: 1000,
    },
  ];

  const comparable = tempoTemplatesToComparableEntries(templates, '2026-11-30');
  assert.equal(comparable.length, 3); // active=0 filtered out
  assert.equal(comparable[0].entry_date, '2026-11-30');

  const numbered = numberTempoItems(comparable);
  assert.equal(numbered.get(101)?.ordinal, 1);
  assert.equal(numbered.get(101)?.label, '1º Tempo');
  assert.equal(numbered.get(102)?.ordinal, 0);
  assert.equal(numbered.get(102)?.label, 'Intervalo');
  assert.equal(numbered.get(103)?.ordinal, 2);
  assert.equal(numbered.get(103)?.label, '2º Tempo');

  comparable[2].status = 'missed';
  const summary = summarizeWeeklyTempo(comparable, '2026-11-30');
  assert.equal(summary.totalTempos, 2);
  assert.equal(summary.totalBreaks, 1);
  assert.equal(summary.totalStudyMinutes, 150);
  assert.equal(summary.totalBreakMinutes, 15);
  assert.equal(summary.totalCompletedMinutes, 60);
  assert.equal(summary.totalMissedMinutes, 90);
  assert.equal(summary.doneTempos, 1);
  assert.equal(summary.missedTempos, 1);
  assert.equal(summary.adherencePct, 40);
});

