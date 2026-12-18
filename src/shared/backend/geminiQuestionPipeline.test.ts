import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDatabase } from '../../../server/db/schema.ts';
import { ensureInitialData } from '../../../server/db/seed.ts';
import type {
  GeminiBatchExtractionResult,
  GeminiGabaritoExtractionResult,
  GeminiPipelineProvider,
  MediaAttachmentPart,
  UploadedGeminiMedia,
} from '../../../server/geminiQuestionService.ts';
import { QuestionTranscribeQueueManager } from '../../../server/questionTranscribeQueue.ts';
import type { DbLike } from './types.ts';

function makeValidAlts(prefix = 'Alternativa') {
  return (['A', 'B', 'C', 'D', 'E'] as const).map((letter) => ({
    letter,
    text: `${prefix} ${letter}`,
  }));
}

test('Gemini Question Pipeline: caches PDF URI, dedupes supports, retries missing up to 2x, preserves edited_manually, filters foreign language & non-destructively merges gabarito', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-gemini-pipeline-'));
  const { db: rawDb, paths } = initDatabase(tmpDir);
  const uploadsDir = paths.uploadsDir;
  const db = rawDb as unknown as DbLike;
  ensureInitialData(rawDb, paths.defaultBackupDir);

  try {
    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);

    // Seed ENEM Day 1 exam + PDF prova attachment
    const sessInfo = db
      .prepare(
        "INSERT INTO exam_sessions (name, kind, created_at, updated_at) VALUES ('ENEM Test', 'enem_past', ?, ?)"
      )
      .run(now, now);
    const examInfo = db
      .prepare(
        `INSERT INTO exams (session_id, name, date, exam_board, enem_year, enem_day, booklet_color, foreign_language, split_mode, created_at, updated_at)
         VALUES (?, 'ENEM 2024 Dia 1', ?, 'ENEM', 2024, 1, 'Azul', 'Inglês', 'area', ?, ?)`
      )
      .run(Number(sessInfo.lastInsertRowid), today, now, now);
    const examId = Number(examInfo.lastInsertRowid);

    const pdfFilename = 'enem-2024-dia1.pdf';
    fs.writeFileSync(path.join(uploadsDir, pdfFilename), Buffer.from('%PDF-1.4\n%MockENEM\n'));
    const provaFileInfo = db
      .prepare(
        `INSERT INTO exam_files (exam_id, kind, path, original_name, mime, size, created_at)
         VALUES (?, 'prova', ?, 'enem-2024-dia1.pdf', 'application/pdf', 24, ?)`
      )
      .run(examId, pdfFilename, now);
    const provaFileId = Number(provaFileInfo.lastInsertRowid);

    let uploadCalls = 0;
    const seenCachedUris: Array<string | null> = [];
    const requestedBatches: number[][] = [];
    let q3RetryMode: 'incomplete' | 'complete' = 'incomplete';
    let q1OverrideStatement = 'In the comic strip, the main idea conveys social irony clearly.';

    const mockProvider: GeminiPipelineProvider = {
      async prepareMedia(parts: MediaAttachmentPart[]): Promise<UploadedGeminiMedia> {
        const first = parts[0];
        seenCachedUris.push(first.cachedFileUri ?? null);
        if (first.cachedFileUri) {
          return {
            fileUri: first.cachedFileUri,
            expiresAt: first.cachedFileExpiresAt ?? Date.now() + 3600_000,
            contentBlocks: [{ type: 'document', uri: first.cachedFileUri, mime_type: 'application/pdf' }],
          };
        }
        uploadCalls += 1;
        const uri = `https://generativelanguage.googleapis.com/v1beta/files/mock-pdf-${uploadCalls}`;
        return {
          fileUri: uri,
          expiresAt: Date.now() + 44 * 3600_000,
          contentBlocks: [{ type: 'document', uri, mime_type: 'application/pdf' }],
        };
      },

      async inspectAttachment() {
        return {
          apiCalls: 1,
          result: {
            detected_kind: 'prova',
            detected_day: 1,
            detected_booklet_color: 'Amarelo',
            available_booklet_colors: ['Azul', 'Amarelo'],
            has_foreign_language_choice: true,
            total_pages: 12,
            question_numbers: [1, 2, 3],
            warnings: [],
          },
        };
      },

      async transcribeBatch(_media, context): Promise<{ result: GeminiBatchExtractionResult; apiCalls: number }> {
        requestedBatches.push([...context.questionNumbers]);
        const nums = new Set(context.questionNumbers);

        const supports = nums.has(2)
          ? [
              {
                support_ref: 'S1',
                title: 'Texto base compartilhado S1',
                text: 'Texto literário compartilhado entre as questões 2 e 3 sobre memória cultural.',
                source_label: 'Disponível em: exemplo.org',
                page_number: 2,
                has_visual: false,
                visual_description: null,
              },
            ]
          : [];

        const questions: GeminiBatchExtractionResult['questions'] = [];

        if (nums.has(1)) {
          questions.push({
            question_number: 1,
            area: 'LC',
            language: 'ingles',
            support_ref: null,
            support_text: null,
            source_label: null,
            statement: q1OverrideStatement,
            alternatives: makeValidAlts('English opt'),
            official_answer: null,
            is_annulled: false,
            syllabus_key: null,
            difficulty: 'facil',
            difficulty_score: 25,
            difficulty_reason: 'Vocabulário direto em inglês.',
            has_visual: false,
            visual_description: null,
            visual_bbox: null,
            page_number: 1,
            confidence: 0.94,
          });
          // Espanhol for Q1 must be filtered out when student selected Inglês
          questions.push({
            question_number: 1,
            area: 'LC',
            language: 'espanhol',
            support_ref: null,
            support_text: null,
            source_label: null,
            statement: 'En la tira cómica, la idea principal expresa ironía social.',
            alternatives: makeValidAlts('Opción'),
            official_answer: null,
            is_annulled: false,
            syllabus_key: null,
            difficulty: 'facil',
            difficulty_score: 20,
            difficulty_reason: 'Leitura direta em espanhol.',
            has_visual: false,
            visual_description: null,
            visual_bbox: null,
            page_number: 1,
            confidence: 0.9,
          });
        }

        if (nums.has(2)) {
          questions.push({
            question_number: 2,
            area: 'LC',
            language: null,
            support_ref: 'S1',
            support_text: null,
            source_label: null,
            statement: 'A respeito do texto-base sobre memória cultural, o autor destaca qual elemento?',
            alternatives: makeValidAlts('Item'),
            official_answer: null,
            is_annulled: false,
            syllabus_key: null,
            difficulty: 'media',
            difficulty_score: 52,
            difficulty_reason: 'Inferência interpretativa moderada.',
            has_visual: true,
            visual_description: 'Ilustração editorial em preto e branco',
            visual_bbox: [120, 80, 480, 920],
            page_number: 2,
            confidence: 0.9,
          });
        }

        // First call [1,2,3] omits Q3 to force retry; retries return incomplete or complete depending on mode
        if (nums.has(3) && context.questionNumbers.length === 1) {
          questions.push({
            question_number: 3,
            area: 'CH',
            language: null,
            support_ref: 'S1',
            support_text: null,
            source_label: null,
            statement: 'Considerando o contexto histórico descrito, assinale a transformação correta.',
            alternatives:
              q3RetryMode === 'incomplete'
                ? makeValidAlts('Parcial').slice(0, 3)
                : makeValidAlts('Completa'),
            official_answer: null,
            is_annulled: false,
            syllabus_key: null,
            difficulty: 'dificil',
            difficulty_score: 80,
            difficulty_reason: 'Exige síntese histórica aprofundada.',
            has_visual: false,
            visual_description: null,
            visual_bbox: null,
            page_number: 3,
            confidence: q3RetryMode === 'incomplete' ? 0.65 : 0.95,
          });
        }

        return { apiCalls: 1, result: { supports, questions } };
      },

      async parseGabarito(): Promise<{ result: GeminiGabaritoExtractionResult; apiCalls: number }> {
        return {
          apiCalls: 1,
          result: {
            detected_booklet_color: 'Azul',
            available_booklet_colors: ['Azul', 'Amarelo', 'Branco', 'Rosa'],
            detected_day: 1,
            warnings: [],
            items: [
              {
                question_number: 1,
                official_answer: 'B',
                is_annulled: false,
                language: 'ingles',
                by_language: {
                  ingles: { official_answer: 'B', is_annulled: false },
                  espanhol: { official_answer: 'D', is_annulled: false },
                },
              },
              {
                question_number: 2,
                official_answer: 'C',
                is_annulled: false,
              },
              {
                question_number: 3,
                official_answer: 'E',
                is_annulled: false,
              },
              {
                question_number: 4,
                official_answer: null,
                is_annulled: true,
              },
            ],
          },
        };
      },
    };

    const manager = new QuestionTranscribeQueueManager(mockProvider);

    // 1. Initial transcription run: batch [1,2,3] + 2 auto-retries for Q3 -> Q3 marked needs_review
    const run1 = await manager.enqueueAndAwait({
      db,
      uploadsDir,
      targetKind: 'exam_file',
      targetId: provaFileId,
      reprocess: false,
      foreignLanguage: 'Inglês',
    });
    assert.equal(run1.status, 'done');
    assert.equal(uploadCalls, 1);
    assert.deepEqual(requestedBatches, [[1, 2, 3], [3], [3]]);

    const jobAfterRun1 = db
      .prepare('SELECT * FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get('exam_file', provaFileId) as {
      status: string;
      gemini_file_uri: string | null;
      warnings_json: string;
      needs_review_count: number;
      missing_numbers_json: string;
      gemini_calls_count: number;
    };
    assert.equal(jobAfterRun1.status, 'done');
    assert.equal(
      jobAfterRun1.gemini_file_uri,
      'https://generativelanguage.googleapis.com/v1beta/files/mock-pdf-1'
    );
    assert.equal(jobAfterRun1.needs_review_count, 1);
    assert.deepEqual(JSON.parse(jobAfterRun1.missing_numbers_json), [3]);
    assert.equal(jobAfterRun1.gemini_calls_count, 4); // 1 inspect + 1 batch + 2 retries
    const warnings = JSON.parse(jobAfterRun1.warnings_json) as string[];
    assert.ok(warnings.some((w) => w.includes('Amarelo') && w.includes('Azul')));

    // Shared support S1 stored once
    const supports = db
      .prepare('SELECT * FROM exam_question_supports WHERE exam_id = ? AND deleted_at IS NULL')
      .all(examId) as Array<{ id: number; text: string }>;
    assert.equal(supports.length, 1);

    // Verify Q1, Q2, Q3 difficulty bands & foreign language filtering
    const qs1 = db
      .prepare('SELECT * FROM exam_questions WHERE exam_id = ? AND deleted_at IS NULL ORDER BY question_number ASC')
      .all(examId) as Array<{
      id: number;
      question_number: number;
      language: string | null;
      difficulty: string;
      difficulty_score: number;
      support_id: number | null;
      status: string;
      statement: string;
      visual_bbox_json: string | null;
    }>;
    assert.equal(qs1.length, 3);
    assert.equal(qs1[0].question_number, 1);
    assert.equal(qs1[0].language, 'ingles');
    assert.equal(qs1[0].difficulty, 'facil'); // score 25 <= 33
    assert.equal(qs1[1].question_number, 2);
    assert.equal(qs1[1].difficulty, 'media'); // score 52 in 34..66
    assert.equal(qs1[1].support_id, supports[0].id);
    assert.equal(qs1[1].visual_bbox_json, '[120,80,480,920]');
    assert.equal(qs1[2].question_number, 3);
    assert.equal(qs1[2].difficulty, 'dificil'); // score 80 >= 67
    assert.equal(qs1[2].status, 'needs_review');

    // 2. Incremental retry-missing (onlyNumbers: [3]) reuses cached Gemini URI without re-uploading!
    q3RetryMode = 'complete';
    requestedBatches.length = 0;
    const run2 = await manager.enqueueAndAwait({
      db,
      uploadsDir,
      targetKind: 'exam_file',
      targetId: provaFileId,
      reprocess: true,
      onlyNumbers: [3],
      foreignLanguage: 'Inglês',
    });
    assert.equal(run2.status, 'done');
    assert.equal(uploadCalls, 1); // No new upload!
    assert.equal(
      seenCachedUris[1],
      'https://generativelanguage.googleapis.com/v1beta/files/mock-pdf-1'
    );
    assert.deepEqual(requestedBatches, [[3]]);

    const q3After = db
      .prepare('SELECT status FROM exam_questions WHERE exam_id = ? AND question_number = 3 AND deleted_at IS NULL')
      .get(examId) as { status: string };
    assert.equal(q3After.status, 'ok');
    const jobAfterRun2 = db
      .prepare('SELECT needs_review_count FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get('exam_file', provaFileId) as { needs_review_count: number };
    assert.equal(jobAfterRun2.needs_review_count, 0);

    // 3. Protect edited_manually = 1 during full reprocess
    db.prepare(
      "UPDATE exam_questions SET statement = 'Enunciado editado manualmente pelo aluno', edited_manually = 1 WHERE id = ?"
    ).run(qs1[0].id);
    q1OverrideStatement = 'Texto novo da IA que não deve sobrescrever edição manual';

    const run3 = await manager.enqueueAndAwait({
      db,
      uploadsDir,
      targetKind: 'exam_file',
      targetId: provaFileId,
      reprocess: true,
      foreignLanguage: 'Inglês',
    });
    assert.equal(run3.status, 'done');

    const q1Protected = db
      .prepare('SELECT statement, edited_manually FROM exam_questions WHERE id = ?')
      .get(qs1[0].id) as { statement: string; edited_manually: number };
    assert.equal(q1Protected.statement, 'Enunciado editado manualmente pelo aluno');
    assert.equal(q1Protected.edited_manually, 1);

    // 4. Non-destructive gabarito import into exam_blocks & exams.official_answers_json
    const blockAnswersBefore = {
      '1': { choice: 'B' }, // student marked B -> should become correct
      '2': { choice: 'A' }, // student marked A, gabarito is C -> should become wrong
      '3': {}, // student left blank -> must stay without choice!
    };
    const blockInfo = db
      .prepare(
        `INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, annulled, answers_json)
         VALUES (?, 'LC', 5, 1, 0, 5, 0, ?)`
      )
      .run(examId, JSON.stringify(blockAnswersBefore));
    const blockId = Number(blockInfo.lastInsertRowid);

    const gabFilename = 'gabarito-2024.pdf';
    fs.writeFileSync(path.join(uploadsDir, gabFilename), Buffer.from('%PDF-1.4\n%MockGabarito\n'));
    const gabFileInfo = db
      .prepare(
        `INSERT INTO exam_files (exam_id, kind, path, original_name, mime, size, created_at)
         VALUES (?, 'gabarito', ?, 'gabarito-2024.pdf', 'application/pdf', 28, ?)`
      )
      .run(examId, gabFilename, now);

    const runGab = await manager.enqueueAndAwait({
      db,
      uploadsDir,
      targetKind: 'exam_file',
      targetId: Number(gabFileInfo.lastInsertRowid),
      reprocess: false,
      mode: 'gabarito',
      foreignLanguage: 'Inglês',
    });
    assert.equal(runGab.status, 'done');

    const updatedBlock = db
      .prepare('SELECT answers_json, correct, annulled FROM exam_blocks WHERE id = ?')
      .get(blockId) as { answers_json: string; correct: number; annulled: number };
    const parsedAns = JSON.parse(updatedBlock.answers_json) as Record<
      string,
      { choice?: string; status?: string }
    >;
    assert.equal(parsedAns['1']?.choice, 'B');
    assert.equal(parsedAns['1']?.status, 'correct');
    assert.equal(parsedAns['2']?.choice, 'A');
    assert.equal(parsedAns['2']?.status, 'wrong');
    assert.equal(parsedAns['3']?.choice, undefined);
    assert.equal(parsedAns['4']?.status, 'annulled');
    assert.equal(updatedBlock.correct, 1);
    assert.equal(updatedBlock.annulled, 1);

    const updatedExam = db
      .prepare('SELECT official_answers_json FROM exams WHERE id = ?')
      .get(examId) as { official_answers_json: string };
    const offMap = JSON.parse(updatedExam.official_answers_json) as Record<
      string,
      { official_answer: string | null; is_annulled: boolean; by_language?: Record<string, unknown> }
    >;
    assert.equal(offMap['1']?.official_answer, 'B');
    assert.ok(offMap['1']?.by_language?.espanhol);
    assert.equal(offMap['4']?.is_annulled, true);
  } finally {
    rawDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
