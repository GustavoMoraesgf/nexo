import test from 'node:test';
import assert from 'node:assert/strict';
import { buildYieldAnalysis, classifyLoadZone, parseCheckinBedWakeSleepHours } from './yieldAnalytics.ts';

function localTs(dayIso: string, hour: number, min = 0): number {
  const [y, m, d] = dayIso.split('-').map(Number);
  return new Date(y, m - 1, d, hour, min, 0, 0).getTime();
}

test('classifyLoadZone and parseCheckinBedWakeSleepHours map boundaries accurately', () => {
  assert.equal(classifyLoadZone(0), 'rest');
  assert.equal(classifyLoadZone(3.5), 'light');
  assert.equal(classifyLoadZone(8), 'balanced');
  assert.equal(classifyLoadZone(10.5), 'heavy');
  assert.equal(classifyLoadZone(16), 'overload');

  assert.equal(parseCheckinBedWakeSleepHours('23:30', '06:30'), 7);
  assert.equal(parseCheckinBedWakeSleepHours('01:30', '06:30'), 5);
  assert.equal(parseCheckinBedWakeSleepHours('invalid', '07:00'), null);
});

test('buildYieldAnalysis detects 16h Tuesday overload vs 8h Friday balanced pre-exam correlation', () => {
  // 2026-04-07 is Tuesday, 2026-04-08 is Wednesday (overload exam)
  // 2026-04-10 is Friday, 2026-04-11 is Saturday (balanced exam)
  const tue = '2026-04-07';
  const wed = '2026-04-08';
  const fri = '2026-04-10';
  const sat = '2026-04-11';

  const result = buildYieldAnalysis({
    from: tue,
    to: sat,
    todayIso: sat,
    range: 'all',
    rolloverHour: 5,
    sessions: [
      // Tuesday: 16h total study
      {
        id: 1,
        subject_id: 1,
        started_at: localTs(tue, 7, 0),
        ended_at: localTs(tue, 15, 0),
        duration_sec: 8 * 3600,
        study_day: tue,
      },
      {
        id: 2,
        subject_id: 2,
        started_at: localTs(tue, 15, 30),
        ended_at: localTs(tue, 23, 30),
        duration_sec: 8 * 3600,
        study_day: tue,
      },
      // Wednesday morning recovery session after exam
      {
        id: 3,
        subject_id: 1,
        started_at: localTs(wed, 8, 0),
        ended_at: localTs(wed, 10, 0),
        duration_sec: 2 * 3600,
        study_day: wed,
      },
      // Friday: 8h balanced study (finishes at 20:00)
      {
        id: 4,
        subject_id: 1,
        started_at: localTs(fri, 8, 0),
        ended_at: localTs(fri, 12, 0),
        duration_sec: 4 * 3600,
        study_day: fri,
      },
      {
        id: 5,
        subject_id: 3,
        started_at: localTs(fri, 16, 0),
        ended_at: localTs(fri, 20, 0),
        duration_sec: 4 * 3600,
        study_day: fri,
      },
      // Saturday morning start 07:30 -> 11.5h overnight gap
      {
        id: 6,
        subject_id: 2,
        started_at: localTs(sat, 7, 30),
        ended_at: localTs(sat, 8, 30),
        duration_sec: 3600,
        study_day: sat,
      },
    ],
    exams: [
      {
        id: 101,
        name: 'Simulado ENEM Quarta',
        date: wed,
        status: 'done',
        duration_sec: 18000,
        percent: 58,
        avg_tri: 612.4,
        min_per_question: 3.3,
        essay_total: null,
      },
      {
        id: 102,
        name: 'Simulado ENEM Sábado',
        date: sat,
        status: 'done',
        duration_sec: 16200,
        percent: 79,
        avg_tri: 718.6,
        min_per_question: 3.0,
        essay_total: null,
      },
    ],
    essays: [],
    tasks: [],
    taskOccurrences: [],
    errors: [],
    dayOffs: [],
    checkins: [],
  });

  const wedCorr = result.examCorrelations.find((c) => c.id === 101);
  const satCorr = result.examCorrelations.find((c) => c.id === 102);
  assert.ok(wedCorr);
  assert.ok(satCorr);

  assert.equal(wedCorr.prevDayHours, 16);
  assert.equal(wedCorr.loadZone, 'overload');
  assert.equal(satCorr.prevDayHours, 8);
  assert.equal(satCorr.loadZone, 'balanced');
  assert.ok(satCorr.readinessScore > wedCorr.readinessScore);

  const overloadZone = result.byPrevDayZone.find((z) => z.zone === 'overload');
  const balancedZone = result.byPrevDayZone.find((z) => z.zone === 'balanced');
  assert.equal(overloadZone?.avgExamPercent, 58);
  assert.equal(balancedZone?.avgExamPercent, 79);

  // Overload delta should be -21 p.p. (58 - 79)
  assert.equal(result.kpis.overloadImpactDeltaPct, -21);

  const overloadPanorama = result.panoramas.find((p) => p.id === 'overload-contrast');
  assert.ok(overloadPanorama);
  assert.match(overloadPanorama.summary, /16h/);
  assert.match(overloadPanorama.summary, /8h/);
});

test('buildYieldAnalysis identifies late-night study followed by early morning start and sleep deprivation', () => {
  const d1 = '2026-04-14';
  const d2 = '2026-04-15';

  // Studied from 23:15 of d1 until 01:45 of d2 (rollover=5 -> study_day is d1), then started at 06:45 on d2 (gap = 5h)
  const result = buildYieldAnalysis({
    from: d1,
    to: d2,
    todayIso: d2,
    range: 'all',
    rolloverHour: 5,
    sessions: [
      {
        id: 10,
        subject_id: 1,
        started_at: localTs(d1, 23, 15),
        ended_at: localTs(d2, 1, 45),
        duration_sec: 9000,
        study_day: d1,
      },
      {
        id: 11,
        subject_id: 1,
        started_at: localTs(d2, 6, 45),
        ended_at: localTs(d2, 8, 15),
        duration_sec: 5400,
        study_day: d2,
      },
    ],
    exams: [
      {
        id: 201,
        name: 'Simulado Matinal',
        date: d2,
        status: 'done',
        duration_sec: 15000,
        percent: 61,
        avg_tri: null,
        min_per_question: 2.8,
        essay_total: null,
      },
    ],
    essays: [],
    tasks: [
      { id: 1, date: d2, repeat_rule: 'none', done: 0, duration_min: 45 },
    ],
    taskOccurrences: [],
    errors: [
      { id: 1, reason: 'desatencao', created_at: localTs(d2, 10, 0) },
    ],
    dayOffs: [],
    checkins: [],
  });

  const day2Point = result.trajectory.find((p) => p.date === d2);
  assert.ok(day2Point);
  assert.equal(day2Point.lateNightStudy, true);
  assert.equal(day2Point.earlyStart, true);
  assert.equal(day2Point.lateNightThenEarly, true);
  assert.equal(day2Point.sleepSource, 'inferred');
  assert.equal(day2Point.sleepStatus, 'deprived');
  assert.ok((day2Point.overnightGapHours ?? 99) <= 5.1);
  assert.equal(day2Point.distractionErrorsCount, 1);

  assert.equal(result.lateNightEpisodes.length, 1);
  assert.equal(result.lateNightEpisodes[0].latestEndClock, '01:45');
  assert.equal(result.lateNightEpisodes[0].nextStartClock, '06:45');
  assert.equal(result.kpis.lateNightThenEarlyCount, 1);
});

test('buildYieldAnalysis applies explicit checkins over inferred sleep and calculates sleep delta', () => {
  const d1 = '2026-04-20';
  const d2 = '2026-04-21';

  const result = buildYieldAnalysis({
    from: d1,
    to: d2,
    todayIso: d2,
    range: 'all',
    rolloverHour: 5,
    sessions: [
      {
        id: 1,
        subject_id: 1,
        started_at: localTs(d1, 9, 0),
        ended_at: localTs(d1, 14, 0),
        duration_sec: 5 * 3600,
        study_day: d1,
      },
      {
        id: 2,
        subject_id: 1,
        started_at: localTs(d2, 9, 0),
        ended_at: localTs(d2, 15, 0),
        duration_sec: 6 * 3600,
        study_day: d2,
      },
    ],
    exams: [
      {
        id: 301,
        name: 'Prova Descansado',
        date: d1,
        status: 'done',
        duration_sec: 14000,
        percent: 84,
        avg_tri: 740,
        min_per_question: 2.6,
        essay_total: null,
      },
      {
        id: 302,
        name: 'Prova Sem Sono',
        date: d2,
        status: 'done',
        duration_sec: 16000,
        percent: 62,
        avg_tri: 630,
        min_per_question: 3.1,
        essay_total: null,
      },
    ],
    essays: [],
    tasks: [],
    taskOccurrences: [],
    errors: [],
    dayOffs: [],
    checkins: [
      {
        date: d1,
        sleep_hours: 8.2,
        sleep_quality: 5,
        energy_level: 5,
        fatigue_level: 1,
        bedtime: '22:30',
        wake_time: '06:45',
        caffeine_late: 0,
        notes: 'Dormi muito bem',
        created_at: localTs(d1, 7, 0),
        updated_at: localTs(d1, 7, 0),
      },
      {
        date: d2,
        sleep_hours: 4.5,
        sleep_quality: 2,
        energy_level: 2,
        fatigue_level: 5,
        bedtime: '02:00',
        wake_time: '06:30',
        caffeine_late: 1,
        notes: 'Insônia pré-simulado',
        created_at: localTs(d2, 7, 0),
        updated_at: localTs(d2, 7, 0),
      },
    ],
  });

  const p1 = result.trajectory.find((p) => p.date === d1)!;
  const p2 = result.trajectory.find((p) => p.date === d2)!;
  assert.equal(p1.sleepSource, 'checkin');
  assert.equal(p1.sleepStatus, 'rested');
  assert.equal(p2.sleepSource, 'checkin');
  assert.equal(p2.sleepStatus, 'deprived');
  assert.equal(p2.caffeineLate, true);
  assert.ok(p1.readinessScore > p2.readinessScore + 25);
  assert.equal(result.kpis.sleepImpactDeltaPct, 22);
});

test('buildYieldAnalysis handles empty dataset gracefully with no NaN', () => {
  const result = buildYieldAnalysis({
    from: '2026-04-01',
    to: '2026-04-07',
    todayIso: '2026-04-07',
    range: '7d',
    rolloverHour: 5,
    sessions: [],
    exams: [],
    essays: [],
    tasks: [],
    taskOccurrences: [],
    errors: [],
    dayOffs: [],
    checkins: [],
  });

  assert.equal(result.trajectory.length, 7);
  assert.equal(Number.isNaN(result.kpis.avgReadiness), false);
  assert.equal(result.kpis.sleepImpactDeltaPct, null);
  assert.equal(result.kpis.overloadImpactDeltaPct, null);
  assert.ok(result.panoramas.length >= 1);
});
