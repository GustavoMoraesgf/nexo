import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import type {
  ExamQuestion,
  PracticeFile,
  QuestionBankStats,
  QuestionTrainAnswerResult,
  SearchResult,
} from '../types.ts';

test('Question Bank routes: rejects UNIRV/UFG/FUVEST, manages practice files, answers atomically, bulk errors, flashcards, search & trash restore', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: false,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    const db = backend.controller.db;

    // 1. Unsupported boards (UNIRV, UFG, FUVEST) must return HTTP 400 on GET /exams/:id/questions and POST /question-transcribe
    const pastSess = await backend.dispatch('POST', '/exam-sessions', {
      name: 'UniRV Past',
      kind: 'unirv_past',
    });
    assert.equal(pastSess.status, 201);
    const unirvSessId = (pastSess.data as { id: number }).id;

    const today = new Date().toISOString().slice(0, 10);
    const unirvExamRes = await backend.dispatch('POST', '/exams', {
      session_id: unirvSessId,
      name: 'UniRV 2024',
      date: today,
      exam_board: 'UNIRV',
      split_mode: 'area',
      areas: ['UNIRV_BIO'],
      questions_per_area: { UNIRV_BIO: 10 },
    });
    assert.equal(unirvExamRes.status, 201);
    const unirvExamId = (unirvExamRes.data as { id: number }).id;

    const blockedGet = await backend.dispatch('GET', `/exams/${unirvExamId}/questions`);
    assert.equal(blockedGet.status, 400);

    // Insert synthetic exam_file on UNIRV exam to ensure POST /question-transcribe is also blocked
    const efUnirvInfo = db
      .prepare(
        "INSERT INTO exam_files (exam_id, kind, path, original_name, mime, size, created_at) VALUES (?, 'prova', 'unirv.pdf', 'unirv.pdf', 'application/pdf', 100, ?)"
      )
      .run(unirvExamId, Date.now());
    const blockedTranscribe = await backend.dispatch(
      'POST',
      `/question-transcribe/exam_file/${Number(efUnirvInfo.lastInsertRowid)}`,
      {}
    );
    assert.equal(blockedTranscribe.status, 400);

    // 2. Upload practice_file (Questões Avulsas) via FormData with PNG magic header
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const form = new FormData();
    form.append('files', new File([pngBytes], 'lista-porcentagem.png', { type: 'image/png' }));
    form.append('kind', 'lista');
    form.append('title', 'Lista Porcentagem Avulsa');

    const uploadRes = await backend.dispatch('POST', '/practice-files', form);
    assert.equal(uploadRes.status, 201);
    const createdFiles = uploadRes.data as PracticeFile[];
    assert.equal(createdFiles.length, 1);
    const pfId = createdFiles[0].id;

    // 3. Seed two transcribed exam_questions (one ENEM simulado facil, one avulsa dificil)
    const enemSess = await backend.dispatch('POST', '/exam-sessions', {
      name: 'Simulados ENEM',
      kind: 'personalizado',
    });
    const enemExamRes = await backend.dispatch('POST', '/exams', {
      session_id: (enemSess.data as { id: number }).id,
      name: 'Simulado SAS 01',
      date: today,
      exam_board: 'ENEM',
      split_mode: 'area',
      areas: ['MT'],
      questions_per_area: { MT: 45 },
    });
    const enemExamId = (enemExamRes.data as { id: number }).id;

    const now = Date.now();
    const q1Info = db
      .prepare(
        `INSERT INTO exam_questions
         (exam_id, source_kind, question_number, area, syllabus_key, statement, alternatives_json, official_answer, difficulty, difficulty_score, difficulty_source, difficulty_reasons_json, page_number, status, created_at, updated_at)
         VALUES (?, 'exam', 136, 'MT', 'enem:mt:basica:porcentagem', 'Calcule 20% de desconto em um produto de R$ 250,00.', ?, 'B', 'facil', 24, 'estimada', '["Enunciado direto (-9)"]', 2, 'ok', ?, ?)`
      )
      .run(
        enemExamId,
        JSON.stringify([
          { letter: 'A', text: 'R$ 180,00' },
          { letter: 'B', text: 'R$ 200,00' },
        ]),
        now,
        now
      );
    const q1Id = Number(q1Info.lastInsertRowid);

    const q2Info = db
      .prepare(
        `INSERT INTO exam_questions
         (practice_file_id, source_kind, question_number, area, syllabus_key, statement, alternatives_json, official_answer, difficulty, difficulty_score, difficulty_source, difficulty_reasons_json, page_number, status, created_at, updated_at)
         VALUES (?, 'practice', 1, 'MT', 'enem:mt:basica:porcentagem', 'Questão avançada com juros compostos e desconto sucessivo.', ?, 'A', 'dificil', 78, 'estimada', '["Alta complexidade"]', 1, 'ok', ?, ?)`
      )
      .run(
        pfId,
        JSON.stringify([
          { letter: 'A', text: '28%' },
          { letter: 'B', text: '30%' },
        ]),
        now,
        now
      );
    const q2Id = Number(q2Info.lastInsertRowid);

    // 4. GET /exams/:id/questions returns q1 + stats
    const examQs = await backend.dispatch('GET', `/exams/${enemExamId}/questions`);
    assert.equal(examQs.status, 200);
    const examPayload = examQs.data as { questions: ExamQuestion[]; stats: QuestionBankStats };
    assert.equal(examPayload.questions.length, 1);
    assert.equal(examPayload.stats.total, 1);
    assert.equal(examPayload.stats.byDifficulty.facil.total, 1);

    // 5. Answer q1 WRONG -> creates error in Caderno de Erros, inserts practice_log, increments question_streak_days
    const wrongAnswerRes = await backend.dispatch('POST', `/questions/${q1Id}/answer`, {
      my_answer: 'A',
      time_sec: 95,
      is_guess: false,
      perceived_difficulty: 2,
    });
    assert.equal(wrongAnswerRes.status, 200);
    const wrongPayload = wrongAnswerRes.data as QuestionTrainAnswerResult;
    assert.equal(wrongPayload.is_correct, false);
    assert.equal(wrongPayload.pedagogical_label, 'Erro de base');
    assert.ok(wrongPayload.created_error_id);
    assert.ok(wrongPayload.practice_log_id);
    assert.equal(wrongPayload.streak_updated, true);

    // Answer q2 CORRECT with guess -> creates fragile hit
    const guessHitRes = await backend.dispatch('POST', `/questions/${q2Id}/answer`, {
      my_answer: 'A',
      time_sec: 140,
      is_guess: true,
      perceived_difficulty: 3,
    });
    assert.equal(guessHitRes.status, 200);
    const guessPayload = guessHitRes.data as QuestionTrainAnswerResult;
    assert.equal(guessPayload.is_correct, true);
    assert.equal(guessPayload.pedagogical_label, 'Acerto frágil');
    assert.ok(guessPayload.created_fragile_hit_id);

    // 6. PATCH /questions/:id manual difficulty override + bulk to errors + flashcard creation
    const patchRes = await backend.dispatch('PATCH', `/questions/${q1Id}`, {
      difficulty: 'media',
    });
    assert.equal(patchRes.status, 200);
    const patchedQ = patchRes.data as ExamQuestion;
    assert.equal(patchedQ.difficulty, 'media');
    assert.equal(patchedQ.difficulty_source, 'manual');

    const bulkErrRes = await backend.dispatch('POST', '/questions/to-errors/bulk', {
      question_ids: [q2Id],
    });
    assert.equal(bulkErrRes.status, 200);
    assert.equal((bulkErrRes.data as { created_count: number }).created_count, 1);

    const flashRes = await backend.dispatch('POST', `/questions/${q2Id}/to-flashcard`, {});
    assert.equal(flashRes.status, 201);
    assert.ok((flashRes.data as { flashcard_id: number }).flashcard_id > 0);

    // 7. Global /search finds transcribed question and /trash restores soft-deleted question
    const searchRes = await backend.dispatch('GET', '/search?q=desconto');
    assert.equal(searchRes.status, 200);
    const searchData = searchRes.data as SearchResult;
    assert.ok(searchData.exam_questions.length >= 1);

    const delRes = await backend.dispatch('DELETE', `/questions/${q1Id}`);
    assert.equal(delRes.status, 200);
    const restoreRes = await backend.dispatch('POST', `/trash/exam_questions/${q1Id}/restore`);
    assert.equal(restoreRes.status, 200);

    const afterRestore = await backend.dispatch('GET', `/questions?exam_id=${enemExamId}`);
    assert.equal(afterRestore.status, 200);
    assert.equal((afterRestore.data as ExamQuestion[]).length, 1);

    // 8. POST /errors/batch auto-pulls statement, syllabus_key, topic, and links exam_questions.error_id
    const batchRes = await backend.dispatch('POST', '/errors/batch', {
      origin: 'Simulado SAS 01',
      exam_id: enemExamId,
      board: 'ENEM',
      area: 'MT',
      error_date: today,
      defaultReason: 'lacuna',
      items: [
        {
          questionNumber: 136,
          choice: 'A',
          question_id: q1Id,
        },
      ],
    });
    assert.equal(batchRes.status, 201);
    assert.deepEqual(batchRes.data, { ok: true, inserted: 1 });

    const createdErr = db
      .prepare('SELECT id, topic, syllabus_key, question_note FROM errors WHERE exam_id = ? ORDER BY id DESC LIMIT 1')
      .get(enemExamId) as {
      id: number;
      topic: string;
      syllabus_key: string | null;
      question_note: string | null;
    };
    assert.equal(createdErr.syllabus_key, 'enem:mt:basica:porcentagem');
    assert.ok(createdErr.topic.toLowerCase().includes('porcentagem'));
    assert.ok(createdErr.question_note?.includes('Calcule 20% de desconto'));

    const linkedQ1 = db.prepare('SELECT error_id, my_answer FROM exam_questions WHERE id = ?').get(q1Id) as {
      error_id: number | null;
      my_answer: string | null;
    };
    assert.equal(linkedQ1.error_id, createdErr.id);

    // Check exam official_answers hydration
    db.prepare('UPDATE exams SET official_answers_json = ? WHERE id = ?').run(
      JSON.stringify({ '136': { official_answer: 'B', is_annulled: false } }),
      enemExamId
    );
    const hydratedExamRes = await backend.dispatch('GET', `/exams/${enemExamId}`);
    assert.equal(hydratedExamRes.status, 200);
    const hydratedExam = hydratedExamRes.data as {
      official_answers?: Record<string, { official_answer: string | null; is_annulled: boolean }> | null;
    };
    assert.equal(hydratedExam.official_answers?.['136']?.official_answer, 'B');

    // 9. Transcription status endpoint responds cleanly
    const statusRes = await backend.dispatch('GET', `/question-transcribe/status/${pfId}?kind=practice_file`);
    assert.equal(statusRes.status, 200);

    // 10. POST /questions manual creation sets status='conferida', edited_manually=1, difficulty_source='manual'
    const blockedCreate = await backend.dispatch('POST', '/questions', {
      exam_id: unirvExamId,
      question_number: 1,
      statement: 'Questão em banca bloqueada não deve ser aceita.',
    });
    assert.equal(blockedCreate.status, 400);

    const manualCreateRes = await backend.dispatch('POST', '/questions', {
      exam_id: enemExamId,
      question_number: 140,
      area: 'MT',
      syllabus_key: 'enem:mt:basica:porcentagem',
      statement: 'Uma loja aplicou aumento de 10% seguido de desconto de 10% sobre R$ 100,00.',
      alternatives: [
        { letter: 'A', text: 'R$ 99,00' },
        { letter: 'B', text: 'R$ 100,00' },
        { letter: 'C', text: 'R$ 101,00' },
        { letter: 'D', text: 'R$ 90,00' },
        { letter: 'E', text: 'R$ 110,00' },
      ],
      official_answer: 'A',
      difficulty: 'facil',
    });
    assert.equal(manualCreateRes.status, 201);
    const manualQ = manualCreateRes.data as ExamQuestion;
    assert.equal(manualQ.status, 'conferida');
    assert.equal(manualQ.edited_manually, 1);
    assert.equal(manualQ.difficulty_source, 'manual');
    assert.equal(manualQ.difficulty, 'facil');

    // 11. PATCH /questions/:id with status='conferida', visual_description, language
    const conferidaPatch = await backend.dispatch('PATCH', `/questions/${q1Id}`, {
      status: 'conferida',
      visual_description: 'Gráfico de barras comparando vendas trimestrais.',
      language: 'ingles',
    });
    assert.equal(conferidaPatch.status, 200);
    const conferredQ = conferidaPatch.data as ExamQuestion;
    assert.equal(conferredQ.status, 'conferida');
    assert.equal(conferredQ.edited_manually, 1);
    assert.equal(conferredQ.visual_description, 'Gráfico de barras comparando vendas trimestrais.');
    assert.equal(conferredQ.language, 'ingles');

    // 12. POST /question-transcribe/:fileId/retry-missing guards & empty missing check
    const retryBlocked = await backend.dispatch(
      'POST',
      `/question-transcribe/${Number(efUnirvInfo.lastInsertRowid)}/retry-missing`,
      { kind: 'exam_file' }
    );
    assert.equal(retryBlocked.status, 400);

    const retryNoneMissing = await backend.dispatch(
      'POST',
      `/question-transcribe/${pfId}/retry-missing`,
      { kind: 'practice_file' }
    );
    assert.equal(retryNoneMissing.status, 200);
    assert.deepEqual(retryNoneMissing.data, {
      jobId: 0,
      status: 'done',
      skippedCache: true,
      only_numbers: [],
    });

    // 13. PUT /exams/:examId/foreign-language swaps Q1-5 official_answers_json and updates is_correct
    const day1ExamRes = await backend.dispatch('POST', '/exams', {
      session_id: (enemSess.data as { id: number }).id,
      name: 'ENEM Dia 1 Idioma Teste',
      date: today,
      exam_board: 'ENEM',
      enem_day: 1,
      foreign_language: 'Inglês',
      split_mode: 'area',
      areas: ['LC', 'CH'],
      questions_per_area: { LC: 45, CH: 45 },
    });
    assert.equal(day1ExamRes.status, 201);
    const day1ExamId = (day1ExamRes.data as { id: number }).id;

    db.prepare('UPDATE exams SET official_answers_json = ? WHERE id = ?').run(
      JSON.stringify({
        '1': {
          official_answer: 'B',
          is_annulled: false,
          by_language: {
            ingles: { official_answer: 'B', is_annulled: false },
            espanhol: { official_answer: 'D', is_annulled: false },
          },
        },
      }),
      day1ExamId
    );
    const langQInfo = db
      .prepare(
        `INSERT INTO exam_questions
         (exam_id, source_kind, question_number, area, language, statement, alternatives_json, official_answer, my_answer, is_correct, status, created_at, updated_at)
         VALUES (?, 'exam', 1, 'LC', 'ingles', 'Question 1 foreign language swap test statement.', '[]', 'B', 'D', 0, 'ok', ?, ?)`
      )
      .run(day1ExamId, now, now);
    const langQId = Number(langQInfo.lastInsertRowid);

    const blockedLangSwap = await backend.dispatch('PUT', `/exams/${unirvExamId}/foreign-language`, {
      foreign_language: 'Espanhol',
      reprocess_questions: false,
    });
    assert.equal(blockedLangSwap.status, 400);

    const swapLangRes = await backend.dispatch('PUT', `/exams/${day1ExamId}/foreign-language`, {
      foreign_language: 'Espanhol',
      reprocess_questions: false,
    });
    assert.equal(swapLangRes.status, 200);
    assert.equal((swapLangRes.data as { foreign_language: string }).foreign_language, 'Espanhol');

    const swappedExamRow = db
      .prepare('SELECT foreign_language, official_answers_json FROM exams WHERE id = ?')
      .get(day1ExamId) as { foreign_language: string; official_answers_json: string };
    assert.equal(swappedExamRow.foreign_language, 'Espanhol');
    const swappedOff = JSON.parse(swappedExamRow.official_answers_json) as Record<
      string,
      { official_answer: string | null }
    >;
    assert.equal(swappedOff['1'].official_answer, 'D');

    const swappedQRow = db
      .prepare('SELECT official_answer, is_correct FROM exam_questions WHERE id = ?')
      .get(langQId) as { official_answer: string; is_correct: number };
    assert.equal(swappedQRow.official_answer, 'D');
    assert.equal(swappedQRow.is_correct, 1);

    // 14. Custom POST /questions/:id/to-flashcard with deck_id, front, back, explanation
    const customDeckRes = await backend.dispatch('POST', '/flashcards/decks', {
      title: 'Baralho Personalizado Questões',
      area: 'MT',
      board: 'ENEM',
    });
    assert.equal(customDeckRes.status, 201);
    const customDeckId = (customDeckRes.data as { id: number }).id;

    const customFlashRes = await backend.dispatch('POST', `/questions/${manualQ.id}/to-flashcard`, {
      deck_id: customDeckId,
      front: 'Frente editada para revisão',
      back: 'Verso editado: R$ 99,00',
      explanation: '1,1 * 0,9 = 0,99',
    });
    assert.equal(customFlashRes.status, 201);
    const customFlashData = customFlashRes.data as { flashcard_id: number; deck_id: number };
    assert.equal(customFlashData.deck_id, customDeckId);
    const savedCard = db
      .prepare('SELECT deck_id, front, back FROM flashcards WHERE id = ?')
      .get(customFlashData.flashcard_id) as { deck_id: number; front: string; back: string };
    assert.equal(savedCard.deck_id, customDeckId);
    assert.equal(savedCard.front, 'Frente editada para revisão');
    assert.equal(savedCard.back, 'Verso editado: R$ 99,00');

    // 15. POST /exams/:examId/submit-question-answers updates exam_questions and syncs exam_blocks + exams.status
    const chQInfo = db
      .prepare(
        `INSERT INTO exam_questions
         (exam_id, source_kind, question_number, area, statement, alternatives_json, official_answer, status, created_at, updated_at)
         VALUES (?, 'exam', 46, 'CH', 'Questão 46 de Ciências Humanas para envio ao gabarito.', '[]', 'C', 'ok', ?, ?)`
      )
      .run(day1ExamId, now, now);
    const chQId = Number(chQInfo.lastInsertRowid);

    const submitRes = await backend.dispatch('POST', `/exams/${day1ExamId}/submit-question-answers`, {
      answers: [
        { question_id: langQId, my_answer: 'D', is_guess: false }, // Q.1 LC: official is D -> Acerto
        { question_id: chQId, my_answer: 'A', is_guess: true }, // Q.46 CH: official is C -> Erro
      ],
    });
    assert.equal(submitRes.status, 200);
    const submitData = submitRes.data as {
      ok: boolean;
      questions: ExamQuestion[];
      summary: { submitted: number; correct: number; wrong: number; accuracyPct: number | null };
    };
    assert.equal(submitData.ok, true);
    assert.equal(submitData.summary.submitted, 2);
    assert.equal(submitData.summary.correct, 1);
    assert.equal(submitData.summary.wrong, 1);
    assert.equal(submitData.summary.accuracyPct, 50);

    const day1AfterSubmit = (await backend.dispatch('GET', `/exams/${day1ExamId}`)).data as {
      status: string;
      blocks: Array<{ area: string; correct: number; blank: number; answers_json?: string | null }>;
    };
    assert.equal(day1AfterSubmit.status, 'done');
    const lcBlock = day1AfterSubmit.blocks.find((b) => b.area === 'LC');
    const chBlock = day1AfterSubmit.blocks.find((b) => b.area === 'CH');
    assert.equal(lcBlock?.correct, 1);
    assert.equal(chBlock?.correct, 0);
    const chMap = JSON.parse(chBlock?.answers_json || '{}') as Record<string, { choice?: string; status?: string }>;
    assert.equal(chMap['46']?.choice, 'A');
    assert.equal(chMap['46']?.status, 'wrong');

    // 16. PATCH /questions/:id with is_correct + sync_exam_block flips block status from wrong -> correct
    const flipCorrectRes = await backend.dispatch('PATCH', `/questions/${chQId}`, {
      is_correct: 1,
      sync_exam_block: true,
    });
    assert.equal(flipCorrectRes.status, 200);
    const day1AfterFlip = (await backend.dispatch('GET', `/exams/${day1ExamId}`)).data as {
      blocks: Array<{ area: string; correct: number; answers_json?: string | null }>;
    };
    const chBlockFlipped = day1AfterFlip.blocks.find((b) => b.area === 'CH');
    assert.equal(chBlockFlipped?.correct, 1);
    const chMapFlipped = JSON.parse(chBlockFlipped?.answers_json || '{}') as Record<string, { status?: string }>;
    assert.equal(chMapFlipped['46']?.status, 'correct');

    // 17. Job expected_questions + progress_pct hydration (schema v26)
    db.prepare(
      `INSERT INTO exam_question_jobs (target_kind, target_id, status, expected_questions, progress_pct, questions_extracted, started_at, updated_at)
       VALUES ('exam_file', ?, 'processing', 45, 64, 29, ?, ?)`
    ).run(Number(efUnirvInfo.lastInsertRowid), now, now);
    const progressJobRes = await backend.dispatch(
      'GET',
      `/question-transcribe/status/${Number(efUnirvInfo.lastInsertRowid)}?kind=exam_file`
    );
    assert.equal(progressJobRes.status, 200);
    const pj = (progressJobRes.data as { job: { expected_questions: number; progress_pct: number } }).job;
    assert.equal(pj.expected_questions, 45);
    assert.equal(pj.progress_pct, 64);

    // 18. GET /questions/stats returns rich cross-module breakdown
    const statsRes = await backend.dispatch('GET', '/questions/stats');
    assert.equal(statsRes.status, 200);
    const stats = statsRes.data as QuestionBankStats;
    assert.ok(stats.total >= 4);
    assert.ok((stats.conferidaCount ?? 0) >= 2);
    assert.ok(Array.isArray(stats.byArea) && stats.byArea.length >= 1);
    assert.ok(Array.isArray(stats.byTopic) && stats.byTopic.length >= 1);
    assert.ok((stats.byLanguage?.ingles.total ?? 0) >= 1);
    assert.ok(stats.avgTimeByDifficulty && 'facil' in stats.avgTimeByDifficulty);
    assert.ok(Array.isArray(stats.hardEvolution));
    assert.ok(Array.isArray(stats.activeBaseErrors));
    assert.equal(typeof stats.dailyGeminiCalls, 'number');
  } finally {
    backend.close();
  }
});

