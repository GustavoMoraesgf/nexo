import fs from 'node:fs';
import path from 'node:path';
import type { DbLike } from '../src/shared/backend/types.ts';
import { sha256Hex } from '../src/shared/backend/sha256.ts';
import { getExamBlockQuestionStart, summarizeGabarito } from '../src/shared/rules.ts';
import { normalizeTextTokens, type ConfirmedTopicExample } from '../src/shared/topicMatcher.ts';
import type { ExamBlock, GabaritoMap, QuestionLanguage } from '../src/shared/types.ts';
import {
  buildCompactSyllabusCatalog,
  chunkNumbers,
  defaultGeminiProvider,
  GEMINI_BATCH_SIZE,
  GEMINI_PROMPT_VERSION,
  incrementDailyGeminiCalls,
  normalizeBookletColor,
  normalizeForeignLanguageValue,
  resolveSyllabusAndDifficulty,
  validateQuestionBatch,
  type AttachmentInspectionResult,
  type GeminiBatchExtractionResult,
  type GeminiExtractedQuestion,
  type GeminiPipelineProvider,
  type MediaAttachmentPart,
} from './geminiQuestionService.ts';

interface QueueItem {
  key: string;
  db: DbLike;
  uploadsDir: string;
  targetKind: 'exam_file' | 'practice_file';
  targetId: number;
  reprocess: boolean;
  foreignLanguage?: string | null;
  onlyNumbers?: number[] | null;
  mode?: 'auto' | 'prova' | 'gabarito';
  provider: GeminiPipelineProvider;
}

function safePathInUploads(uploadsDir: string, storedNameOrPath: string): string {
  const baseDir = path.resolve(uploadsDir);
  const cleanName = path.basename(storedNameOrPath);
  const full = path.resolve(baseDir, cleanName);
  if (!full.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho de arquivo fora do diretório autorizado.');
  }
  return full;
}

function loadConfirmedExamples(db: DbLike): ConfirmedTopicExample[] {
  const rows = db
    .prepare(
      `SELECT syllabus_key, statement, syllabus_source
       FROM exam_questions
       WHERE deleted_at IS NULL AND syllabus_source = 'manual' AND syllabus_key IS NOT NULL
       ORDER BY updated_at DESC
       LIMIT 120`
    )
    .all() as Array<{ syllabus_key: string; statement: string; syllabus_source: string }>;
  return rows.map((r) => ({
    syllabus_key: r.syllabus_key,
    tokens: normalizeTextTokens(r.statement).slice(0, 24),
    isManual: r.syllabus_source === 'manual',
  }));
}

function buildCacheSignature(opts: {
  foreignLangNorm: QuestionLanguage | null;
  bookletColorNorm: string | null;
  mode?: string | null;
}): string {
  return `${GEMINI_PROMPT_VERSION}:${opts.foreignLangNorm ?? 'none'}:${opts.bookletColorNorm ?? 'none'}:${opts.mode ?? 'auto'}`;
}

export class QuestionTranscribeQueueManager {
  private queue: QueueItem[] = [];
  private activeKey: string | null = null;
  private provider: GeminiPipelineProvider;

  constructor(provider: GeminiPipelineProvider = defaultGeminiProvider) {
    this.provider = provider;
  }

  public setProvider(provider: GeminiPipelineProvider) {
    this.provider = provider;
  }

  public getQueuePosition(targetKind: 'exam_file' | 'practice_file', targetId: number): number | null {
    const key = `${targetKind}:${targetId}`;
    if (this.activeKey === key) return 0;
    const idx = this.queue.findIndex((q) => q.key === key);
    return idx >= 0 ? idx + 1 : null;
  }

  public async enqueueAndAwait(
    item: Omit<QueueItem, 'key' | 'provider'> & { provider?: GeminiPipelineProvider }
  ): Promise<{ jobId: number; status: string; skippedCache?: boolean }> {
    const res = this.enqueue(item);
    if (res.skippedCache) return res;
    const key = `${item.targetKind}:${item.targetId}`;
    const waitStarted = Date.now();
    while (Date.now() - waitStarted < 120_000) {
      if (this.activeKey !== key && !this.queue.some((q) => q.key === key)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    const row = item.db
      .prepare('SELECT id, status FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get(item.targetKind, item.targetId) as { id: number; status: string } | undefined;
    return { jobId: row?.id ?? res.jobId, status: row?.status ?? res.status, skippedCache: false };
  }

  public enqueue(
    item: Omit<QueueItem, 'key' | 'provider'> & { provider?: GeminiPipelineProvider }
  ): { jobId: number; status: string; skippedCache?: boolean } {
    const { db, uploadsDir, targetKind, targetId, reprocess, foreignLanguage, onlyNumbers, mode } = item;
    const now = Date.now();

    let storedPath = '';
    let examId: number | null = null;
    let bookletColor: string | null = null;
    let examForeignLang: string | null = null;

    if (targetKind === 'exam_file') {
      const fRow = db
        .prepare(
          `SELECT ef.id, ef.exam_id, ef.kind, ef.path, ef.mime, e.foreign_language, e.booklet_color
           FROM exam_files ef
           JOIN exams e ON e.id = ef.exam_id
           WHERE ef.id = ? AND e.deleted_at IS NULL`
        )
        .get(targetId) as
        | {
            id: number;
            exam_id: number;
            kind: string;
            path: string;
            mime: string;
            foreign_language: string | null;
            booklet_color: string | null;
          }
        | undefined;
      if (!fRow) throw new Error('Arquivo do simulado/prova não encontrado.');
      storedPath = fRow.path;
      examId = fRow.exam_id;
      bookletColor = fRow.booklet_color;
      examForeignLang = fRow.foreign_language;
    } else {
      const pRow = db
        .prepare(
          `SELECT pf.id, pf.kind, pf.path, pf.mime
           FROM practice_files pf
           WHERE pf.id = ? AND pf.deleted_at IS NULL`
        )
        .get(targetId) as { id: number; kind: string; path: string; mime: string } | undefined;
      if (!pRow) throw new Error('Arquivo de questão avulsa não encontrado.');
      storedPath = pRow.path;
    }

    const fullPath = safePathInUploads(uploadsDir, storedPath);
    if (!fs.existsSync(fullPath)) {
      throw new Error('Arquivo ausente no diretório local de uploads.');
    }

    const fileBytes = fs.readFileSync(fullPath);
    const fileHash = sha256Hex(fileBytes);
    const foreignLangNorm = normalizeForeignLanguageValue(foreignLanguage ?? examForeignLang);
    const bookletColorNorm = normalizeBookletColor(bookletColor);
    const cacheSig = buildCacheSignature({ foreignLangNorm, bookletColorNorm, mode });

    const existingJob = db
      .prepare('SELECT * FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get(targetKind, targetId) as Record<string, unknown> | undefined;

    const hasTargetedNums = Array.isArray(onlyNumbers) && onlyNumbers.length > 0;
    if (
      !reprocess &&
      !hasTargetedNums &&
      existingJob &&
      existingJob.status === 'done' &&
      existingJob.file_hash === fileHash &&
      existingJob.prompt_version === cacheSig
    ) {
      return {
        jobId: Number(existingJob.id),
        status: 'done',
        skippedCache: true,
      };
    }

    let jobId: number;
    const sameFileHash = existingJob?.file_hash === fileHash;
    if (existingJob) {
      jobId = Number(existingJob.id);
      const resetCheckpoint = !hasTargetedNums && (reprocess || !sameFileHash);
      db.prepare(
        `UPDATE exam_question_jobs
         SET exam_id = ?,
             file_hash = ?,
             prompt_version = ?,
             status = 'queued',
             progress_pct = CASE WHEN ? = 1 THEN 5 ELSE progress_pct END,
             expected_questions = CASE WHEN ? = 1 THEN 0 ELSE expected_questions END,
             processed_pages = CASE WHEN ? = 1 THEN 0 ELSE processed_pages END,
             last_page = CASE WHEN ? = 1 THEN 0 ELSE last_page END,
             last_question_number = CASE WHEN ? = 1 THEN 0 ELSE last_question_number END,
             questions_extracted = CASE WHEN ? = 1 THEN 0 ELSE questions_extracted END,
             needs_review_count = CASE WHEN ? = 1 THEN 0 ELSE needs_review_count END,
             gemini_file_uri = CASE WHEN ? = 1 THEN gemini_file_uri ELSE NULL END,
             gemini_file_expires_at = CASE WHEN ? = 1 THEN gemini_file_expires_at ELSE NULL END,
             error_message = NULL,
             finished_at = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(
        examId,
        fileHash,
        cacheSig,
        resetCheckpoint ? 1 : 0,
        resetCheckpoint ? 1 : 0,
        resetCheckpoint ? 1 : 0,
        resetCheckpoint ? 1 : 0,
        resetCheckpoint ? 1 : 0,
        resetCheckpoint ? 1 : 0,
        resetCheckpoint ? 1 : 0,
        sameFileHash ? 1 : 0,
        sameFileHash ? 1 : 0,
        now,
        jobId
      );
    } else {
      const info = db
        .prepare(
          `INSERT INTO exam_question_jobs
           (target_kind, target_id, exam_id, file_hash, prompt_version, status, progress_pct, expected_questions, updated_at)
           VALUES (?, ?, ?, ?, ?, 'queued', 5, 0, ?)`
        )
        .run(targetKind, targetId, examId, fileHash, cacheSig, now);
      jobId = Number(info.lastInsertRowid);
    }

    const key = `${targetKind}:${targetId}`;
    if (this.activeKey !== key && !this.queue.some((q) => q.key === key)) {
      this.queue.push({
        key,
        db,
        uploadsDir,
        targetKind,
        targetId,
        reprocess,
        foreignLanguage,
        onlyNumbers,
        mode,
        provider: item.provider ?? this.provider,
      });
    }

    void this.drainNext();
    return { jobId, status: 'queued', skippedCache: false };
  }

  private async drainNext() {
    if (this.activeKey || this.queue.length === 0) return;
    const next = this.queue.shift()!;
    this.activeKey = next.key;

    try {
      await this.processItem(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao transcrever anexo com Gemini.';
      next.db
        .prepare(
          `UPDATE exam_question_jobs
           SET status = 'error', error_message = ?, finished_at = ?, updated_at = ?
           WHERE target_kind = ? AND target_id = ?`
        )
        .run(msg, Date.now(), Date.now(), next.targetKind, next.targetId);
    } finally {
      this.activeKey = null;
      if (this.queue.length > 0) {
        void this.drainNext();
      }
    }
  }

  private async processItem(item: QueueItem): Promise<void> {
    const { db, uploadsDir, targetKind, targetId, reprocess, onlyNumbers, mode, provider } = item;
    const now = Date.now();

    const jobRow = db
      .prepare('SELECT * FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get(targetKind, targetId) as
      | {
          id: number;
          gemini_file_uri: string | null;
          gemini_file_expires_at: number | null;
          gemini_calls_count: number;
          detected_day: number | null;
          detected_kind: string | null;
          detected_booklet_color: string | null;
          has_foreign_language_choice: number;
        }
      | undefined;

    let storedPath = '';
    let originalName = 'documento';
    let mime = 'application/pdf';
    let examId: number | null = null;
    let fileKind = 'prova';
    let isEnem = false;
    let enemDay: number | null = null;
    let bookletColor: string | null = null;
    let foreignLang: string | null = item.foreignLanguage ?? null;
    let defaultArea: string | null = null;
    let siblingImageRows: Array<{ id: number; path: string; mime: string; original_name: string }> = [];

    if (targetKind === 'exam_file') {
      const fRow = db
        .prepare(
          `SELECT ef.id, ef.exam_id, ef.kind, ef.path, ef.mime, ef.original_name,
                  e.exam_board, e.foreign_language, e.booklet_color, e.enem_day, es.kind as session_kind
           FROM exam_files ef
           JOIN exams e ON e.id = ef.exam_id
           LEFT JOIN exam_sessions es ON es.id = e.session_id
           WHERE ef.id = ?`
        )
        .get(targetId) as
        | {
            id: number;
            exam_id: number;
            kind: string;
            path: string;
            mime: string;
            original_name: string;
            exam_board: string | null;
            foreign_language: string | null;
            booklet_color: string | null;
            enem_day: number | null;
            session_kind: string | null;
          }
        | undefined;
      if (!fRow) throw new Error('Arquivo de prova não encontrado.');
      storedPath = fRow.path;
      originalName = fRow.original_name;
      mime = fRow.mime;
      examId = fRow.exam_id;
      fileKind = fRow.kind;
      isEnem = fRow.exam_board === 'ENEM' || fRow.session_kind === 'enem_past';
      enemDay = fRow.enem_day;
      bookletColor = fRow.booklet_color;
      foreignLang = foreignLang ?? fRow.foreign_language;

      if (mime.startsWith('image/')) {
        siblingImageRows = db
          .prepare(
            `SELECT id, path, mime, original_name
             FROM exam_files
             WHERE exam_id = ? AND kind = ? AND mime LIKE 'image/%'
             ORDER BY created_at ASC, id ASC`
          )
          .all(examId, fileKind) as Array<{ id: number; path: string; mime: string; original_name: string }>;
      }
    } else {
      const pRow = db
        .prepare(
          `SELECT pf.id, pf.kind, pf.path, pf.mime, pf.original_name, pf.syllabus_key, s.area as subject_area
           FROM practice_files pf
           LEFT JOIN subjects s ON s.id = pf.subject_id
           WHERE pf.id = ?`
        )
        .get(targetId) as
        | {
            id: number;
            kind: string;
            path: string;
            mime: string;
            original_name: string;
            syllabus_key: string | null;
            subject_area: string | null;
          }
        | undefined;
      if (!pRow) throw new Error('Arquivo de questão avulsa não encontrado.');
      storedPath = pRow.path;
      originalName = pRow.original_name;
      mime = pRow.mime;
      fileKind = pRow.kind;
      defaultArea = pRow.subject_area;
    }

    const foreignLangNorm = normalizeForeignLanguageValue(foreignLang);
    const bookletColorNorm = normalizeBookletColor(bookletColor);
    const hasTargetedNums = Array.isArray(onlyNumbers) && onlyNumbers.length > 0;

    // Preserva questões editadas manualmente!
    if (reprocess && !hasTargetedNums && fileKind !== 'gabarito') {
      if (targetKind === 'exam_file') {
        db.prepare(
          `UPDATE exam_questions
           SET deleted_at = ?, updated_at = ?
           WHERE file_id = ? AND deleted_at IS NULL AND COALESCE(edited_manually, 0) = 0`
        ).run(now, now, targetId);
      } else {
        db.prepare(
          `UPDATE exam_questions
           SET deleted_at = ?, updated_at = ?
           WHERE practice_file_id = ? AND deleted_at IS NULL AND COALESCE(edited_manually, 0) = 0`
        ).run(now, now, targetId);
      }
    }

    db.prepare(
      `UPDATE exam_question_jobs
       SET status = 'processing', progress_pct = 10, started_at = COALESCE(started_at, ?), error_message = NULL, updated_at = ?
       WHERE target_kind = ? AND target_id = ?`
    ).run(now, now, targetKind, targetId);

    const mediaParts: MediaAttachmentPart[] =
      siblingImageRows.length > 1
        ? siblingImageRows
            .filter((img) => fs.existsSync(safePathInUploads(uploadsDir, img.path)))
            .map((img, idx) => ({
              mimeType: img.mime,
              bytes: fs.readFileSync(safePathInUploads(uploadsDir, img.path)),
              displayName: img.original_name || `pagina_${idx + 1}`,
              pageNumber: idx + 1,
            }))
        : [
            {
              mimeType: mime,
              bytes: fs.readFileSync(safePathInUploads(uploadsDir, storedPath)),
              displayName: originalName,
              pageNumber: 1,
              cachedFileUri: jobRow?.gemini_file_uri ?? null,
              cachedFileExpiresAt: jobRow?.gemini_file_expires_at ?? null,
            },
          ];

    const preparedMedia = await provider.prepareMedia(mediaParts);
    if (preparedMedia.fileUri) {
      db.prepare(
        `UPDATE exam_question_jobs
         SET gemini_file_uri = ?, gemini_file_expires_at = ?, progress_pct = 18, updated_at = ?
         WHERE target_kind = ? AND target_id = ?`
      ).run(preparedMedia.fileUri, preparedMedia.expiresAt, Date.now(), targetKind, targetId);
    } else {
      db.prepare(
        `UPDATE exam_question_jobs SET progress_pct = 18, updated_at = ? WHERE target_kind = ? AND target_id = ?`
      ).run(Date.now(), targetKind, targetId);
    }

    let apiCalls = 0;
    let inspection: AttachmentInspectionResult;

    if (hasTargetedNums) {
      inspection = {
        detected_kind: (jobRow?.detected_kind as AttachmentInspectionResult['detected_kind']) || 'prova',
        detected_day:
          jobRow?.detected_day === 1 || jobRow?.detected_day === 2 ? jobRow.detected_day : (enemDay as 1 | 2 | null),
        detected_booklet_color: jobRow?.detected_booklet_color ?? bookletColorNorm,
        available_booklet_colors: [],
        has_foreign_language_choice: Boolean(jobRow?.has_foreign_language_choice),
        total_pages: mediaParts.length || 1,
        question_numbers: onlyNumbers!,
        warnings: [],
      };
    } else {
      const inspectRes = await provider.inspectAttachment(preparedMedia, {
        selectedKind: fileKind,
        examBoard: isEnem ? 'ENEM' : null,
        bookletColor: bookletColorNorm,
        enemDay,
        foreignLanguage: foreignLang,
      });
      apiCalls += inspectRes.apiCalls;
      inspection = inspectRes.result;
    }

    const warnings = [...(inspection.warnings || [])];
    if (!hasTargetedNums) {
      if (fileKind === 'prova' && inspection.detected_kind === 'gabarito_oficial') {
        warnings.push('Este anexo parece ser um gabarito oficial, mas foi enviado na categoria Prova.');
      } else if (fileKind === 'gabarito' && inspection.detected_kind === 'prova') {
        warnings.push('Este anexo parece ser uma prova com enunciados, mas foi enviado na categoria Gabarito.');
      }
      if (
        bookletColorNorm &&
        inspection.detected_booklet_color &&
        inspection.detected_booklet_color.toLowerCase() !== bookletColorNorm.toLowerCase()
      ) {
        warnings.push(
          `Cor de caderno no anexo (${inspection.detected_booklet_color}) difere da cor selecionada (${bookletColorNorm}).`
        );
      }
      if (isEnem && inspection.detected_day) {
        if (enemDay && enemDay !== inspection.detected_day) {
          warnings.push(
            `O anexo corresponde ao Dia ${inspection.detected_day} do ENEM, diferente do Dia ${enemDay} deste simulado.`
          );
        } else if (!enemDay) {
          warnings.push(
            `Dia ${inspection.detected_day} do ENEM detectado no anexo — confirme o vínculo na prova.`
          );
        }
      }
      if (isEnem && inspection.has_foreign_language_choice && !foreignLangNorm) {
        warnings.push('Escolha Inglês ou Espanhol para transcrever as questões 1 a 5.');
      }
    }

    const treatAsGabarito =
      mode === 'gabarito' ||
      fileKind === 'gabarito' ||
      (inspection.detected_kind === 'gabarito_oficial' && inspection.question_numbers.length === 0);

    const expectedQuestionsCount = treatAsGabarito
      ? 0
      : hasTargetedNums
        ? onlyNumbers!.length
        : inspection.question_numbers.length;

    db.prepare(
      `UPDATE exam_question_jobs
       SET total_pages = ?,
           expected_questions = CASE WHEN ? > 0 THEN ? ELSE expected_questions END,
           progress_pct = ?,
           detected_kind = ?,
           detected_booklet_color = ?,
           detected_day = ?,
           has_foreign_language_choice = ?,
           warnings_json = ?,
           updated_at = ?
       WHERE target_kind = ? AND target_id = ?`
    ).run(
      inspection.total_pages,
      expectedQuestionsCount,
      expectedQuestionsCount,
      treatAsGabarito ? 50 : 25,
      inspection.detected_kind,
      inspection.detected_booklet_color,
      inspection.detected_day,
      inspection.has_foreign_language_choice ? 1 : 0,
      JSON.stringify(warnings),
      Date.now(),
      targetKind,
      targetId
    );

    if (treatAsGabarito) {
      const gabRes = await provider.parseGabarito(preparedMedia, {
        bookletColor: bookletColorNorm,
        foreignLanguage: foreignLang,
        enemDay: enemDay ?? inspection.detected_day,
      });
      apiCalls += gabRes.apiCalls;
      const gabarito = gabRes.result;
      const allWarnings = Array.from(new Set([...warnings, ...(gabarito.warnings || [])]));
      if (
        bookletColorNorm &&
        gabarito.available_booklet_colors.length > 0 &&
        !gabarito.available_booklet_colors.some((c) => c.toLowerCase() === bookletColorNorm.toLowerCase())
      ) {
        allWarnings.push(
          `Cor de caderno "${bookletColorNorm}" não encontrada entre as colunas (${gabarito.available_booklet_colors.join(', ')}).`
        );
      }

      const ts = Date.now();
      const keyMap = new Map(gabarito.items.map((k) => [k.question_number, k]));

      db.transaction(() => {
        if (examId !== null) {
          const exMeta = db
            .prepare('SELECT enem_year, enem_day, official_answers_json FROM exams WHERE id = ?')
            .get(examId) as
            | { enem_year: number | null; enem_day: number | null; official_answers_json: string | null }
            | undefined;

          let mergedOfficial: Record<
            string,
            {
              official_answer: string | null;
              is_annulled: boolean;
              by_language?: Record<string, { official_answer: string | null; is_annulled: boolean }>;
            }
          > = {};
          if (exMeta?.official_answers_json) {
            try {
              const parsedPrev = JSON.parse(exMeta.official_answers_json);
              if (parsedPrev && typeof parsedPrev === 'object') {
                mergedOfficial = { ...parsedPrev };
              }
            } catch {
              mergedOfficial = {};
            }
          }

          for (const k of gabarito.items) {
            const langPick =
              k.by_language && foreignLangNorm ? k.by_language[foreignLangNorm] : undefined;
            const resolvedAns = langPick ? langPick.official_answer : k.official_answer;
            const resolvedAnn = langPick ? Boolean(langPick.is_annulled) : Boolean(k.is_annulled);
            mergedOfficial[String(k.question_number)] = {
              official_answer: resolvedAnn ? null : resolvedAns,
              is_annulled: resolvedAnn,
              ...(k.by_language ? { by_language: k.by_language } : {}),
            };
          }

          db.prepare('UPDATE exams SET official_answers_json = ?, updated_at = ? WHERE id = ?').run(
            JSON.stringify(mergedOfficial),
            ts,
            examId
          );

          for (const k of gabarito.items) {
            const langPick =
              k.by_language && foreignLangNorm ? k.by_language[foreignLangNorm] : undefined;
            const resolvedAns = langPick ? langPick.official_answer : k.official_answer;
            const resolvedAnn = langPick ? Boolean(langPick.is_annulled) : Boolean(k.is_annulled);

            const existing = db
              .prepare(
                `SELECT id, my_answer FROM exam_questions
                 WHERE exam_id = ? AND question_number = ? AND deleted_at IS NULL
                 LIMIT 1`
              )
              .get(examId, k.question_number) as { id: number; my_answer: string | null } | undefined;

            if (existing) {
              const isCorrect =
                resolvedAnn || !resolvedAns || !existing.my_answer
                  ? null
                  : existing.my_answer === resolvedAns
                    ? 1
                    : 0;
              db.prepare(
                `UPDATE exam_questions
                 SET official_answer = ?, is_annulled = ?, is_correct = ?, updated_at = ?
                 WHERE id = ?`
              ).run(resolvedAnn ? null : resolvedAns, resolvedAnn ? 1 : 0, isCorrect, ts, existing.id);
            }
          }

          // Atualização NÃO-DESTRUTIVA de exam_blocks (NUNCA sobrescreve escolhas marcadas pelo aluno)
          const rawBlocks = db
            .prepare('SELECT * FROM exam_blocks WHERE exam_id = ? ORDER BY COALESCE(start_question, id) ASC, id ASC')
            .all(examId) as ExamBlock[];
          const updBlockStmt = db.prepare(
            'UPDATE exam_blocks SET answers_json = ?, annulled = ?, correct = ?, blank = ? WHERE id = ?'
          );

          for (let bIdx = 0; bIdx < rawBlocks.length; bIdx++) {
            const blk = rawBlocks[bIdx];
            const startQ = getExamBlockQuestionStart(
              rawBlocks,
              bIdx,
              exMeta?.enem_year ?? null,
              exMeta?.enem_day ?? null
            );
            const endQ = startQ + blk.questions - 1;
            let ansMap: GabaritoMap = {};
            if (blk.answers_json) {
              try {
                const p = JSON.parse(blk.answers_json);
                if (p && typeof p === 'object') ansMap = { ...p };
              } catch {
                ansMap = {};
              }
            }

            let touched = false;
            for (let qNum = startQ; qNum <= endQ; qNum++) {
              const k = keyMap.get(qNum);
              if (!k) continue;
              const langPick =
                k.by_language && foreignLangNorm ? k.by_language[foreignLangNorm] : undefined;
              const resolvedAns = langPick ? langPick.official_answer : k.official_answer;
              const resolvedAnn = langPick ? Boolean(langPick.is_annulled) : Boolean(k.is_annulled);

              const cur = ansMap[String(qNum)];
              if (resolvedAnn) {
                if (cur?.status !== 'annulled') {
                  ansMap[String(qNum)] = { ...(cur?.choice ? { choice: cur.choice } : {}), status: 'annulled' };
                  touched = true;
                }
              } else if (cur?.choice && resolvedAns) {
                const nextStatus = cur.choice === resolvedAns ? 'correct' : 'wrong';
                if (cur.status !== nextStatus) {
                  ansMap[String(qNum)] = { choice: cur.choice, status: nextStatus };
                  touched = true;
                }
              }
            }

            if (touched) {
              const sum = summarizeGabarito(ansMap, blk.questions, startQ, blk.annulled ?? 0);
              const nextCorrect =
                sum.marked > 0 ? Math.min(sum.correct, sum.validQuestions) : Math.min(blk.correct, sum.validQuestions);
              const nextBlank =
                sum.marked > 0
                  ? Math.min(sum.blank, Math.max(0, sum.validQuestions - nextCorrect))
                  : Math.min(blk.blank, Math.max(0, sum.validQuestions - nextCorrect));
              updBlockStmt.run(JSON.stringify(ansMap), sum.annulled, nextCorrect, nextBlank, blk.id);
            }
          }
        } else if (targetKind === 'practice_file') {
          const pfMeta = db
            .prepare('SELECT date, subject_id FROM practice_files WHERE id = ?')
            .get(targetId) as { date: string; subject_id: number | null } | undefined;
          for (const k of gabarito.items) {
            const candidate = db
              .prepare(
                `SELECT eq.id, eq.my_answer
                 FROM exam_questions eq
                 LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
                 WHERE eq.deleted_at IS NULL
                   AND eq.source_kind = 'practice'
                   AND eq.question_number = ?
                   AND (pf.date = ? OR pf.subject_id IS ? OR eq.official_answer IS NULL)
                 ORDER BY CASE WHEN pf.date = ? THEN 0 ELSE 1 END, eq.id DESC
                 LIMIT 1`
              )
              .get(
                k.question_number,
                pfMeta?.date ?? '',
                pfMeta?.subject_id ?? null,
                pfMeta?.date ?? ''
              ) as { id: number; my_answer: string | null } | undefined;

            if (candidate) {
              const isCorrect =
                k.is_annulled || !k.official_answer || !candidate.my_answer
                  ? null
                  : candidate.my_answer === k.official_answer
                    ? 1
                    : 0;
              db.prepare(
                `UPDATE exam_questions
                 SET official_answer = ?, is_annulled = ?, is_correct = ?, updated_at = ?
                 WHERE id = ?`
              ).run(k.official_answer, k.is_annulled ? 1 : 0, isCorrect, ts, candidate.id);
            }
          }
        }

        const totalDaily = incrementDailyGeminiCalls(db, apiCalls);
        db.prepare(
          `UPDATE exam_question_jobs
           SET status = 'done',
               progress_pct = 100,
               expected_questions = ?,
               questions_extracted = ?,
               warnings_json = ?,
               gemini_calls_count = ?,
               finished_at = ?,
               updated_at = ?
           WHERE target_kind = ? AND target_id = ?`
        ).run(gabarito.items.length, gabarito.items.length, JSON.stringify(allWarnings), totalDaily, ts, ts, targetKind, targetId);
      })();
      return;
    }

    // Fluxo de transcrição de questões em lotes de ~8 questões
    const effectiveDay = (enemDay === 1 || enemDay === 2 ? enemDay : inspection.detected_day) as 1 | 2 | null;
    const areaFilter =
      effectiveDay === 1 ? ['LC', 'CH'] : effectiveDay === 2 ? ['CN', 'MT'] : defaultArea ? [defaultArea] : null;
    const syllabusCatalogText = buildCompactSyllabusCatalog(areaFilter);

    let targetNumbers = hasTargetedNums
      ? Array.from(new Set(onlyNumbers!)).sort((a, b) => a - b)
      : [...inspection.question_numbers];

    const missingNumbersSet = new Set<number>();
    if (!hasTargetedNums && isEnem && inspection.has_foreign_language_choice && !foreignLangNorm) {
      for (const n of targetNumbers) {
        if (n >= 1 && n <= 5) missingNumbersSet.add(n);
      }
      targetNumbers = targetNumbers.filter((n) => n > 5);
    }

    const batches = targetNumbers.length > 0 ? chunkNumbers(targetNumbers, GEMINI_BATCH_SIZE) : [[1, 2, 3, 4, 5, 6, 7, 8]];
    const confirmedHistory = loadConfirmedExamples(db);

    const existingOfficialByNumber = new Map<number, { official_answer: string | null; is_annulled: number }>();
    if (examId !== null) {
      const exRow = db
        .prepare('SELECT official_answers_json FROM exams WHERE id = ?')
        .get(examId) as { official_answers_json: string | null } | undefined;
      if (exRow?.official_answers_json) {
        try {
          const parsedOff = JSON.parse(exRow.official_answers_json) as Record<
            string,
            {
              official_answer?: string | null;
              is_annulled?: boolean;
              by_language?: Record<string, { official_answer?: string | null; is_annulled?: boolean }>;
            }
          >;
          for (const [qStr, val] of Object.entries(parsedOff)) {
            const qNum = Number(qStr);
            if (Number.isInteger(qNum) && qNum > 0) {
              const langPick = val?.by_language && foreignLangNorm ? val.by_language[foreignLangNorm] : undefined;
              existingOfficialByNumber.set(qNum, {
                official_answer: langPick ? (langPick.official_answer ?? null) : (val?.official_answer ?? null),
                is_annulled: (langPick ? langPick.is_annulled : val?.is_annulled) ? 1 : 0,
              });
            }
          }
        } catch {
          // ignore
        }
      }
    }

    const supportIdByRef = new Map<string, number>();
    let totalExtractedInRun = 0;
    let lastQNum = 0;

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batchNums = batches[bIdx];
      const rangeLabel = `${batchNums[0]}–${batchNums[batchNums.length - 1]}`;
      const batchStartPct = Math.min(94, 25 + Math.round((bIdx / batches.length) * 68));
      db.prepare(
        `UPDATE exam_question_jobs
         SET range_label = ?, progress_pct = ?, updated_at = ?
         WHERE target_kind = ? AND target_id = ?`
      ).run(rangeLabel, batchStartPct, Date.now(), targetKind, targetId);

      const batchRes = await provider.transcribeBatch(preparedMedia, {
        questionNumbers: batchNums,
        isEnem,
        detectedDay: effectiveDay,
        foreignLanguage: foreignLangNorm,
        defaultArea,
        syllabusCatalogText,
      });
      apiCalls += batchRes.apiCalls;

      const allSupports = [...batchRes.result.supports];
      let collected = [...batchRes.result.questions];
      let validation = validateQuestionBatch(collected, batchNums, {
        isEnem,
        selectedLanguage: foreignLangNorm,
      });

      // Auto-retry até 2 tentativas SOMENTE para questões faltantes ou inválidas
      let retries = 0;
      while (validation.invalidOrMissingNumbers.length > 0 && retries < 2 && targetNumbers.length > 0) {
        retries += 1;
        const retryRes = await provider.transcribeBatch(preparedMedia, {
          questionNumbers: validation.invalidOrMissingNumbers,
          isEnem,
          detectedDay: effectiveDay,
          foreignLanguage: foreignLangNorm,
          defaultArea,
          syllabusCatalogText,
        });
        apiCalls += retryRes.apiCalls;
        allSupports.push(...retryRes.result.supports);
        const byNumMerged = new Map<number, GeminiExtractedQuestion>();
        for (const q of [...collected, ...retryRes.result.questions]) {
          if (q.question_number !== null) {
            const prev = byNumMerged.get(q.question_number);
            if (!prev || q.alternatives.length > prev.alternatives.length || q.confidence >= prev.confidence) {
              byNumMerged.set(q.question_number, q);
            }
          }
        }
        const unnumberedOnly = collected.filter((q) => q.question_number === null);
        collected = [...Array.from(byNumMerged.values()), ...unnumberedOnly];
        validation = validateQuestionBatch(collected, batchNums, {
          isEnem,
          selectedLanguage: foreignLangNorm,
        });
      }

      for (const mNum of validation.invalidOrMissingNumbers) {
        missingNumbersSet.add(mNum);
      }

      const ts = Date.now();
      db.transaction(() => {
        for (const sup of allSupports) {
          const existingSup = db
            .prepare(
              `SELECT id FROM exam_question_supports
               WHERE deleted_at IS NULL
                 AND ((? IS NOT NULL AND exam_id = ?) OR (? IS NOT NULL AND file_id = ?) OR (? IS NOT NULL AND practice_file_id = ?))
                 AND (text = ? OR (title IS NOT NULL AND title = ?))
               LIMIT 1`
            )
            .get(
              examId,
              examId,
              targetKind === 'exam_file' ? targetId : null,
              targetKind === 'exam_file' ? targetId : null,
              targetKind === 'practice_file' ? targetId : null,
              targetKind === 'practice_file' ? targetId : null,
              sup.text,
              sup.title ?? ''
            ) as { id: number } | undefined;

          if (existingSup) {
            supportIdByRef.set(sup.support_ref, existingSup.id);
          } else {
            const supIns = db
              .prepare(
                `INSERT INTO exam_question_supports
                 (exam_id, file_id, practice_file_id, title, text, source_label, page_number, visual_description, has_visual, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                examId,
                targetKind === 'exam_file' ? targetId : null,
                targetKind === 'practice_file' ? targetId : null,
                sup.title,
                sup.text,
                sup.source_label,
                sup.page_number,
                sup.visual_description,
                sup.has_visual ? 1 : 0,
                ts,
                ts
              );
            supportIdByRef.set(sup.support_ref, Number(supIns.lastInsertRowid));
          }
        }

        for (const draft of validation.valid) {
          const qNum = draft.question_number;
          if (qNum && qNum > lastQNum) lastQNum = qNum;
          totalExtractedInRun += 1;

          const supId = draft.support_ref ? supportIdByRef.get(draft.support_ref) ?? null : null;
          const resolvedSupText = draft.support_text || null;
          const meta = resolveSyllabusAndDifficulty({
            question: draft,
            confirmedHistory,
          });
          const isBroken = qNum !== null && validation.needsReviewIds.has(qNum);
          const nextStatus = isBroken || draft.alternatives.length !== 5 ? 'needs_review' : 'ok';

          const existingSame =
            qNum !== null
              ? ((targetKind === 'exam_file'
                  ? db
                      .prepare(
                        `SELECT id, my_answer, syllabus_key, syllabus_source, difficulty, difficulty_score, difficulty_source, official_answer, is_annulled, edited_manually
                         FROM exam_questions
                         WHERE exam_id = ? AND question_number = ? AND deleted_at IS NULL LIMIT 1`
                      )
                      .get(examId, qNum)
                  : db
                      .prepare(
                        `SELECT id, my_answer, syllabus_key, syllabus_source, difficulty, difficulty_score, difficulty_source, official_answer, is_annulled, edited_manually
                         FROM exam_questions
                         WHERE practice_file_id = ? AND question_number = ? AND deleted_at IS NULL LIMIT 1`
                      )
                      .get(targetId, qNum)) as
                  | {
                      id: number;
                      my_answer: string | null;
                      syllabus_key: string | null;
                      syllabus_source: string;
                      difficulty: string;
                      difficulty_score: number;
                      difficulty_source: string;
                      official_answer: string | null;
                      is_annulled: number;
                      edited_manually: number;
                    }
                  | undefined)
              : undefined;

          if (existingSame && existingSame.edited_manually === 1) {
            // Nunca sobrescrever questões editadas manualmente pelo aluno
            continue;
          }

          const officialFromSibling = qNum !== null ? existingOfficialByNumber.get(qNum) : undefined;
          const visualBboxJson = draft.visual_bbox ? JSON.stringify(draft.visual_bbox) : null;

          if (existingSame) {
            const keepManualSyllabus = existingSame.syllabus_source === 'manual' && existingSame.syllabus_key;
            const keepManualDiff = existingSame.difficulty_source === 'manual';
            const officialAns =
              draft.official_answer ?? officialFromSibling?.official_answer ?? existingSame.official_answer ?? null;
            const isAnnulled =
              draft.is_annulled || officialFromSibling?.is_annulled || existingSame.is_annulled ? 1 : 0;
            const isCorrect =
              isAnnulled || !officialAns || !existingSame.my_answer
                ? null
                : existingSame.my_answer === officialAns
                  ? 1
                  : 0;

            db.prepare(
              `UPDATE exam_questions
               SET area = ?,
                   syllabus_key = ?,
                   syllabus_confidence = ?,
                   support_id = ?,
                   language = ?,
                   statement = ?,
                   support_text = ?,
                   source_label = ?,
                   alternatives_json = ?,
                   official_answer = ?,
                   is_annulled = ?,
                   is_correct = ?,
                   difficulty = ?,
                   difficulty_score = ?,
                   difficulty_source = ?,
                   difficulty_reason = ?,
                   difficulty_reasons_json = ?,
                   confidence = ?,
                   has_visual = ?,
                   visual_description = ?,
                   visual_bbox_json = ?,
                   page_number = ?,
                   status = ?,
                   updated_at = ?
               WHERE id = ?`
            ).run(
              meta.area,
              keepManualSyllabus ? existingSame.syllabus_key : meta.syllabus_key,
              keepManualSyllabus ? 1 : meta.syllabus_confidence,
              supId,
              draft.language,
              draft.statement,
              resolvedSupText,
              draft.source_label,
              JSON.stringify(draft.alternatives),
              officialAns,
              isAnnulled,
              isCorrect,
              keepManualDiff ? existingSame.difficulty : meta.difficulty,
              keepManualDiff ? existingSame.difficulty_score : meta.difficulty_score,
              keepManualDiff ? existingSame.difficulty_source : meta.difficulty_source,
              meta.difficulty_reason,
              JSON.stringify(meta.difficulty_reasons),
              draft.confidence,
              draft.has_visual ? 1 : 0,
              draft.visual_description,
              visualBboxJson,
              draft.page_number,
              nextStatus,
              ts,
              existingSame.id
            );
          } else {
            const officialAns = draft.official_answer ?? officialFromSibling?.official_answer ?? null;
            const isAnnulled = draft.is_annulled || officialFromSibling?.is_annulled ? 1 : 0;
            db.prepare(
              `INSERT INTO exam_questions
               (exam_id, file_id, practice_file_id, source_kind, question_number, area, syllabus_key, syllabus_confidence, syllabus_source,
                support_id, language, statement, support_text, source_label, alternatives_json, official_answer, is_annulled,
                difficulty, difficulty_score, difficulty_source, difficulty_reason, difficulty_reasons_json, confidence,
                has_visual, visual_description, visual_bbox_json, page_number, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              examId,
              targetKind === 'exam_file' ? targetId : null,
              targetKind === 'practice_file' ? targetId : null,
              targetKind === 'exam_file' ? 'exam' : 'practice',
              qNum,
              meta.area,
              meta.syllabus_key,
              meta.syllabus_confidence,
              supId,
              draft.language,
              draft.statement,
              resolvedSupText,
              draft.source_label,
              JSON.stringify(draft.alternatives),
              officialAns,
              isAnnulled,
              meta.difficulty,
              meta.difficulty_score,
              meta.difficulty_source,
              meta.difficulty_reason,
              JSON.stringify(meta.difficulty_reasons),
              draft.confidence,
              draft.has_visual ? 1 : 0,
              draft.visual_description,
              visualBboxJson,
              draft.page_number,
              nextStatus,
              ts,
              ts
            );
          }
        }

        const totalPagesSoFar = Math.max(1, inspection.total_pages);
        const processedPagesSoFar = Math.min(
          totalPagesSoFar,
          Math.max(1, Math.round(((bIdx + 1) / batches.length) * totalPagesSoFar))
        );
        const batchDonePct = Math.min(96, 25 + Math.round(((bIdx + 1) / batches.length) * 70));
        db.prepare(
          `UPDATE exam_question_jobs
           SET processed_pages = ?,
               last_page = ?,
               last_question_number = ?,
               questions_extracted = ?,
               progress_pct = ?,
               updated_at = ?
           WHERE target_kind = ? AND target_id = ?`
        ).run(processedPagesSoFar, processedPagesSoFar, lastQNum, totalExtractedInRun, batchDonePct, ts, targetKind, targetId);
      })();
    }

    const finalTs = Date.now();
    const needsReviewRow =
      targetKind === 'exam_file'
        ? (db
            .prepare("SELECT COUNT(*) as c FROM exam_questions WHERE file_id = ? AND deleted_at IS NULL AND status = 'needs_review'")
            .get(targetId) as { c: number })
        : (db
            .prepare(
              "SELECT COUNT(*) as c FROM exam_questions WHERE practice_file_id = ? AND deleted_at IS NULL AND status = 'needs_review'"
            )
            .get(targetId) as { c: number });

    const totalForFileRow =
      targetKind === 'exam_file'
        ? (db
            .prepare('SELECT COUNT(*) as c FROM exam_questions WHERE file_id = ? AND deleted_at IS NULL')
            .get(targetId) as { c: number })
        : (db
            .prepare('SELECT COUNT(*) as c FROM exam_questions WHERE practice_file_id = ? AND deleted_at IS NULL')
            .get(targetId) as { c: number });

    const totalDaily = incrementDailyGeminiCalls(db, apiCalls);
    const missingArray = Array.from(missingNumbersSet).sort((a, b) => a - b);

    const finalCount = Number(totalForFileRow.c ?? totalExtractedInRun);
    const finalExpected = Math.max(expectedQuestionsCount, finalCount);
    db.prepare(
      `UPDATE exam_question_jobs
       SET status = 'done',
           progress_pct = 100,
           expected_questions = ?,
           processed_pages = total_pages,
           last_page = total_pages,
           last_question_number = ?,
           questions_extracted = ?,
           needs_review_count = ?,
           missing_numbers_json = ?,
           range_label = NULL,
           gemini_calls_count = ?,
           finished_at = ?,
           updated_at = ?
       WHERE target_kind = ? AND target_id = ?`
    ).run(
      finalExpected,
      lastQNum,
      finalCount,
      Number(needsReviewRow.c ?? 0),
      JSON.stringify(missingArray),
      totalDaily,
      finalTs,
      finalTs,
      targetKind,
      targetId
    );
  }
}

export const questionTranscribeQueue = new QuestionTranscribeQueueManager();
