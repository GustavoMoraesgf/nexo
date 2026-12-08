import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  computeContentRetrievability,
  computeContentSrsNext,
  suggestScheduleSlotForReview,
} from './contentSrs.ts';
import { DEFAULT_WEEKLY_TIME_SLOTS, getMondayOfWeekISO } from './weeklySchedule.ts';
import { createLocalBackend } from '../lib/localBackend/browserRouter.ts';
import type {
  AppUpdatesPayload,
  ContentReviewItem,
  ContentReviewsOverviewPayload,
  Subject,
  WeeklyScheduleEntry,
  WeeklyScheduleTemplate,
} from './types.ts';

test('computeContentSrsNext schedules short interval for <50% and multi-week spacing for 100%', () => {
  const todayIso = '2026-12-08';

  const weak = computeContentSrsNext({
    totalQuestions: 20,
    correctQuestions: 6,
    feeling: 'muito_dificil',
    todayIso,
  });
  assert.equal(weak.accuracyPct, 30);
  assert.equal(weak.wrongQuestions, 14);
  assert.equal(weak.performanceTier, 'critico');
  assert.equal(weak.intervalDays, 1);
  assert.equal(weak.nextReviewDate, '2026-12-09');

  const round1 = computeContentSrsNext({
    totalQuestions: 20,
    correctQuestions: 20,
    feeling: 'dominado',
    todayIso,
  });
  assert.equal(round1.accuracyPct, 100);
  assert.equal(round1.performanceTier, 'gabaritado');
  assert.ok(round1.intervalDays >= 7, `Expected >= 7d on 100% + dominado, got ${round1.intervalDays}`);

  const round2 = computeContentSrsNext({
    totalQuestions: 25,
    correctQuestions: 25,
    feeling: 'dominado',
    todayIso: round1.nextReviewDate,
    state: {
      easeFactor: round1.easeFactor,
      difficultyScore: round1.difficultyScore,
      stabilityDays: round1.stabilityDays,
      intervalDays: round1.intervalDays,
      repetitions: round1.repetitions,
      lapses: round1.lapses,
    },
  });
  assert.ok(round2.intervalDays >= 21, `Expected multi-week spacing on 2nd 100% round, got ${round2.intervalDays}`);

  assert.equal(computeContentRetrievability(0, 10), 100);
  const atStability = computeContentRetrievability(10, 10);
  assert.ok(atStability >= 88 && atStability <= 92, `Expected ~90% at t=S, got ${atStability}`);
  assert.ok(computeContentRetrievability(30, 10) < atStability);
});

test('suggestScheduleSlotForReview aligns with matching subject weekday and avoids occupied slots', () => {
  const todayIso = '2026-12-07'; // Monday
  const monday = getMondayOfWeekISO(todayIso);
  const templates: WeeklyScheduleTemplate[] = [
    {
      id: 1,
      title: 'Matemática',
      block_type: 'study',
      day_of_week: 3, // Wednesday (2026-12-09)
      start_time: '08:00',
      end_time: '09:00',
      subject_id: 10,
      syllabus_key: null,
      notes: null,
      color: '#B71C1C',
      priority: 'normal',
      active: 1,
      deleted_at: null,
      created_at: 1,
      updated_at: 1,
    },
  ];
  const wedEntry: WeeklyScheduleEntry = {
    id: 50,
    week_start: monday,
    entry_date: '2026-12-09',
    template_id: 1,
    day_of_week: 3,
    start_time: '08:00',
    end_time: '09:00',
    title: 'Matemática',
    block_type: 'study',
    subject_id: 10,
    syllabus_key: null,
    color: '#B71C1C',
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
    created_at: 1,
    updated_at: 1,
  };
  const weekMap = new Map<string, WeeklyScheduleEntry[]>([[monday, [wedEntry]]]);

  const suggestion = suggestScheduleSlotForReview({
    todayIso,
    idealDateIso: '2026-12-10', // Thursday -> closest Math weekday is Wednesday 2026-12-09
    intervalDays: 3,
    subjectId: 10,
    templates,
    weekEntriesMap: weekMap,
    timeSlots: DEFAULT_WEEKLY_TIME_SLOTS,
  });

  assert.equal(suggestion.matchedSubjectDay, true);
  assert.equal(suggestion.suggestedDate, '2026-12-09');
  assert.notEqual(suggestion.startTime, '08:00', 'Should pick an open slot instead of colliding with 08:00-09:00');
});

test('End-to-end content reviews routes, Cronograma integration, PDF upload, and per-user updates modal', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: true,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    // 1. Bootstrap admin
    const boot = await backend.dispatch('POST', '/auth/bootstrap-admin', {
      password: 'AdminPass!2026',
      rememberDevice: true,
    });
    assert.equal(boot.status, 201);

    // 2. Fetch subjects & create a fixed Cronograma template for subject 1
    const subjectsRes = await backend.dispatch('GET', '/subjects');
    assert.equal(subjectsRes.status, 200);
    const subjects = subjectsRes.data as Subject[];
    assert.ok(subjects.length > 0);
    const targetSub = subjects[0];

    const tplRes = await backend.dispatch('POST', '/weekly-schedule/templates', {
      title: targetSub.name,
      block_type: 'study',
      day_of_week: 3,
      start_time: '08:00',
      end_time: '09:00',
      subject_id: targetSub.id,
      color: targetSub.color,
    });
    assert.equal(tplRes.status, 201);

    // 3. Preview endpoint
    const prevRes = await backend.dispatch('POST', '/content-reviews/preview', {
      subject_id: targetSub.id,
      syllabus_key: 'ENEM-MT-GEOM-01',
      total_questions: 20,
      correct_questions: 6,
      feeling: 'dificil',
    });
    assert.equal(prevRes.status, 200);
    const prevPayload = prevRes.data as {
      preview: { accuracyPct: number; intervalDays: number };
      scheduleSuggestion: { suggestedDate: string; startTime: string };
    };
    assert.equal(prevPayload.preview.accuracyPct, 30);
    assert.ok(prevPayload.preview.intervalDays >= 1);
    assert.ok(prevPayload.scheduleSuggestion.suggestedDate);

    // 4. Create content review synced to Cronograma + external link
    const createRes = await backend.dispatch('POST', '/content-reviews', {
      title: 'Geometria Espacial — Prismas',
      subject_id: targetSub.id,
      syllabus_key: 'ENEM-MT-GEOM-01',
      total_questions: 20,
      correct_questions: 7,
      feeling: 'muito_dificil',
      notes: 'Revisar relação de Euler',
      sync_schedule: true,
      external_list_url: 'https://exemplo.com/lista-prismas.pdf',
      external_list_name: 'Lista Prismas PDF',
    });
    assert.equal(createRes.status, 201);
    const created = createRes.data as ContentReviewItem;
    assert.equal(created.last_accuracy_pct, 35);
    assert.equal(created.last_wrong_questions, 13);
    assert.ok(created.linked_schedule_entry_id, 'Should create a linked weekly_schedule_entries row');
    assert.equal(created.files.length, 1);
    assert.equal(created.files[0].external_url, 'https://exemplo.com/lista-prismas.pdf');

    // 5. Upload a real PDF attachment and serve via /files/content_review/:id
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]); // %PDF-1.4
    const fd = new FormData();
    fd.append('kind', 'lista');
    fd.append('files', new File([pdfBytes], 'exercicios.pdf', { type: 'application/pdf' }));
    const uploadRes = await backend.dispatch('POST', `/content-reviews/${created.id}/files`, fd);
    assert.equal(uploadRes.status, 201);
    const uploadedFiles = uploadRes.data as Array<{ id: number; mime: string }>;
    assert.equal(uploadedFiles[0].mime, 'application/pdf');

    const serveRes = await backend.dispatch('GET', `/files/content_review/${uploadedFiles[0].id}`);
    assert.equal(serveRes.status, 200);
    assert.ok(serveRes.binary);

    // 6. Log a subsequent 100% review round
    const logRes = await backend.dispatch('POST', `/content-reviews/${created.id}/log`, {
      total_questions: 15,
      correct_questions: 15,
      feeling: 'dominado',
      note: 'Fechei a lista sem consultar!',
      sync_schedule: true,
    });
    assert.equal(logRes.status, 200);
    const afterLog = logRes.data as ContentReviewItem;
    assert.equal(afterLog.last_accuracy_pct, 100);
    assert.ok(afterLog.interval_days >= 5, `Expected expanded interval, got ${afterLog.interval_days}`);
    assert.equal(afterLog.logs_count, 2);

    // 7. Overview returns weekPreview (7 days) & calendarDays
    const overviewRes = await backend.dispatch('GET', '/content-reviews');
    assert.equal(overviewRes.status, 200);
    const overview = overviewRes.data as ContentReviewsOverviewPayload;
    assert.equal(overview.weekPreview.length, 7);
    assert.ok(overview.calendarDays[afterLog.next_review_date]);

    // 8. Platform updates first-visit flow & admin RBAC
    const adminUpdates1 = (await backend.dispatch('GET', '/auth/updates')).data as AppUpdatesPayload;
    assert.ok(adminUpdates1.unreadCount >= 1);

    const adminSeen = (await backend.dispatch('POST', '/auth/updates/mark-seen', { markAll: true }))
      .data as AppUpdatesPayload;
    assert.equal(adminSeen.unreadCount, 0);

    // Register a regular friend profile
    const reg = await backend.dispatch('POST', '/auth/register', {
      displayName: 'Maria Clara',
      username: 'maria',
      password: 'UserPass!123',
      rememberDevice: false,
    });
    assert.equal(reg.status, 201);

    // Regular user still sees updates unread independently of admin
    const userUpdates = (await backend.dispatch('GET', '/auth/updates')).data as AppUpdatesPayload;
    assert.ok(userUpdates.unreadCount >= 1);

    // Non-admin cannot publish platform updates
    const forbiddenPub = await backend.dispatch('POST', '/admin/updates', {
      title: 'Hack',
      summary: 'Nao pode',
      highlights: [],
    });
    assert.equal(forbiddenPub.status, 403);

    // Log back in as admin, publish a new update, and confirm user sees it as unread
    await backend.dispatch('POST', '/auth/login', {
      username: 'gustavo',
      password: 'AdminPass!2026',
      rememberDevice: false,
    });
    const pub = await backend.dispatch('POST', '/admin/updates', {
      title: 'Revisão de Conteúdos v2',
      versionLabel: 'Dez/2026',
      category: 'recurso',
      summary: 'Agora com calendário semanal e integração com o cronograma.',
      highlights: ['Cálculo híbrido SM-2 + FSRS', 'Prévia de 7 dias'],
    });
    assert.equal(pub.status, 201);

    await backend.dispatch('POST', '/auth/login', {
      username: 'maria',
      password: 'UserPass!123',
      rememberDevice: false,
    });
    const userUpdatesAfterPub = (await backend.dispatch('GET', '/auth/updates')).data as AppUpdatesPayload;
    assert.ok(userUpdatesAfterPub.unreadUpdates.some((u) => u.title === 'Revisão de Conteúdos v2'));

    // 9. Text-only announcement mode + Interactive Admin Surveys & RBAC privacy
    // Regular user cannot create surveys
    const forbiddenSurvey = await backend.dispatch('POST', '/admin/surveys', {
      title: 'Nao permitido',
      questionType: 'text',
    });
    assert.equal(forbiddenSurvey.status, 403);

    // Log in as admin
    await backend.dispatch('POST', '/auth/login', {
      username: 'gustavo',
      password: 'AdminPass!2026',
      rememberDevice: false,
    });

    // Admin publishes text-only announcement (no title/version/highlights required)
    const textPub = await backend.dispatch('POST', '/admin/updates', {
      displayMode: 'text',
      summary: 'Atenção pessoal: o cronograma de simulados de domingo já está atualizado!',
    });
    assert.equal(textPub.status, 201);
    const textPubPayload = textPub.data as { update: { display_mode: string; summary: string } };
    assert.equal(textPubPayload.update.display_mode, 'text');
    assert.match(textPubPayload.update.summary, /cronograma de simulados/);

    // Admin launches a choice survey and an open-text improvement survey
    const choiceSurveyRes = await backend.dispatch('POST', '/admin/surveys', {
      title: 'Qual vestibular você vai fazer este ano?',
      description: 'Ajuda a ajustar os editais prioritários.',
      questionType: 'single_choice',
      options: ['ENEM', 'UniRV', 'UFG'],
      allowCustomText: false,
    });
    assert.equal(choiceSurveyRes.status, 201);
    const choiceSurveyId = (choiceSurveyRes.data as { survey: { id: number } }).survey.id;

    const textSurveyRes = await backend.dispatch('POST', '/admin/surveys', {
      title: 'O que podemos melhorar no Nexo?',
      questionType: 'text',
    });
    assert.equal(textSurveyRes.status, 201);
    const textSurveyId = (textSurveyRes.data as { survey: { id: number } }).survey.id;

    // Regular user sees text announcement unread & both surveys pending, without seeing admin response lists
    await backend.dispatch('POST', '/auth/login', {
      username: 'maria',
      password: 'UserPass!123',
      rememberDevice: false,
    });
    const mariaBefore = (await backend.dispatch('GET', '/auth/updates')).data as AppUpdatesPayload;
    assert.ok(mariaBefore.unreadUpdates.some((u) => u.display_mode === 'text'));
    assert.equal(mariaBefore.pendingSurveysCount, 2);
    assert.equal(mariaBefore.surveys[0].responses, undefined);
    assert.equal(mariaBefore.surveys[0].optionStats, undefined);

    // User answers both surveys
    const respChoice = await backend.dispatch('POST', `/auth/surveys/${choiceSurveyId}/respond`, {
      selectedOptions: ['UniRV'],
    });
    assert.equal(respChoice.status, 200);
    assert.equal((respChoice.data as AppUpdatesPayload).pendingSurveysCount, 1);

    const respText = await backend.dispatch('POST', `/auth/surveys/${textSurveyId}/respond`, {
      selectedOptions: [],
      textAnswer: 'Adicionar mais filtros de matérias na revisão.',
    });
    assert.equal(respText.status, 200);
    const mariaAfter = respText.data as AppUpdatesPayload;
    assert.equal(mariaAfter.pendingSurveysCount, 0);
    assert.equal(mariaAfter.surveys.find((s) => s.id === choiceSurveyId)?.myResponse?.answered, true);
    assert.deepEqual(mariaAfter.surveys.find((s) => s.id === choiceSurveyId)?.myResponse?.selected_options, [
      'UniRV',
    ]);

    // Admin inspects results and individual responses, then closes one survey
    await backend.dispatch('POST', '/auth/login', {
      username: 'gustavo',
      password: 'AdminPass!2026',
      rememberDevice: false,
    });
    const adminPayload = (await backend.dispatch('GET', '/auth/updates')).data as AppUpdatesPayload;
    const adminChoiceSurvey = adminPayload.surveys.find((s) => s.id === choiceSurveyId);
    assert.ok(adminChoiceSurvey);
    assert.equal(adminChoiceSurvey.totalResponses, 1);
    assert.equal(adminChoiceSurvey.optionStats?.find((o) => o.option === 'UniRV')?.count, 1);
    assert.equal(adminChoiceSurvey.optionStats?.find((o) => o.option === 'UniRV')?.pct, 100);
    assert.equal(adminChoiceSurvey.responses?.[0].username, 'maria');
    assert.deepEqual(adminChoiceSurvey.responses?.[0].selected_options, ['UniRV']);

    const adminTextSurvey = adminPayload.surveys.find((s) => s.id === textSurveyId);
    assert.equal(adminTextSurvey?.responses?.[0].text_answer, 'Adicionar mais filtros de matérias na revisão.');

    const closeRes = await backend.dispatch('PATCH', `/admin/surveys/${choiceSurveyId}`, { active: false });
    assert.equal(closeRes.status, 200);

    // Regular user cannot respond to a closed survey
    await backend.dispatch('POST', '/auth/login', {
      username: 'maria',
      password: 'UserPass!123',
      rememberDevice: false,
    });
    const closedResp = await backend.dispatch('POST', `/auth/surveys/${choiceSurveyId}/respond`, {
      selectedOptions: ['ENEM'],
    });
    assert.equal(closedResp.status, 400);
  } finally {
    backend.close();
  }
});

