import React, { useMemo, useState } from 'react';
import { CheckCircle2, Compass, Sparkles, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import {
  MENTOR_REASON_META,
  MENTOR_SUB_REASONS,
  diagnoseFromAnswers,
  type DiagnoseAnswersInput,
} from '../../shared/mentor';
import { ALL_EXAM_BLOCK_META } from '../../shared/rules';
import { suggestTopicsForArea } from '../../shared/syllabusData';
import type {
  ExamArea,
  ExamBoard,
  MentorProtocol,
  MentorReason,
  MentorRedoResult,
  MentorRetest,
} from '../../shared/types';
import { useAppStore } from '../../stores/useAppStore';
import { LiquidSelect } from '../LiquidSelect';
import { SpringModal } from '../MotionPrimitives';
import { MentorProtocolCard } from './MentorProtocolCard';

interface MentorQuickDiagnosisModalProps {
  open: boolean;
  onClose: () => void;
}

const ORIGIN_PRESETS = [
  'Lista de exercícios',
  'Livro / Apostila',
  'Banco de questões',
  'Prova antiga avulsa',
];

const QUICK_AREAS: ExamArea[] = ['MT', 'CN', 'CH', 'LC', 'FUVEST_CG', 'FUVEST_D2_MAT', 'FUVEST_D2_FIS', 'FUVEST_D2_QUI', 'FUVEST_D2_BIO'];

export function MentorQuickDiagnosisModal({ open, onClose }: MentorQuickDiagnosisModalProps) {
  const { pushToast, bumpData, playSound } = useAppStore();

  const [origin, setOrigin] = useState('Lista de exercícios');
  const [area, setArea] = useState<ExamArea>('MT');
  const [topic, setTopic] = useState('');
  const [syllabusKey, setSyllabusKey] = useState<string | null>(null);
  const [questionNumber, setQuestionNumber] = useState('');
  const [redoResult, setRedoResult] = useState<MentorRedoResult>('nao_consegui');
  const [whatHappened, setWhatHappened] = useState<DiagnoseAnswersInput['whatHappenedInExam']>('comando');
  const [afterSolution, setAfterSolution] = useState<DiagnoseAnswersInput['afterReadingSolution']>('nao_apliquei');
  const [manualOverride, setManualOverride] = useState(false);
  const [manualReason, setManualReason] = useState<MentorReason>('lacuna');
  const [manualSubReason, setManualSubReason] = useState('nao_apliquei');
  const [whyWrong, setWhyWrong] = useState('');
  const [keyInsight, setKeyInsight] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [createdResult, setCreatedResult] = useState<{
    errorId: number;
    protocol: MentorProtocol;
    retests: MentorRetest[];
  } | null>(null);

  const areaBoard: ExamBoard = area.startsWith('FUVEST_')
    ? 'FUVEST'
    : area.startsWith('UNIRV_')
      ? 'UNIRV'
      : area.startsWith('UFG_')
        ? 'UFG'
        : 'ENEM';

  const topicSuggestions = useMemo(() => suggestTopicsForArea(area, areaBoard), [area, areaBoard]);

  const diagnosis = useMemo(() => {
    if (manualOverride) {
      return { reason: manualReason, sub_reason: manualSubReason };
    }
    return diagnoseFromAnswers({
      redoResult,
      whatHappenedInExam: whatHappened,
      afterReadingSolution: afterSolution,
    });
  }, [manualOverride, manualReason, manualSubReason, redoResult, whatHappened, afterSolution]);

  const resetForm = () => {
    setTopic('');
    setSyllabusKey(null);
    setQuestionNumber('');
    setWhyWrong('');
    setKeyInsight('');
    setCreatedResult(null);
    setManualOverride(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) {
      pushToast({ message: 'Informe o assunto da questão que você errou.', tone: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      const qNumParsed = questionNumber.trim() ? Number(questionNumber) : null;
      const res = await api.post<{
        error: { id: number };
        protocol: MentorProtocol;
        retests: MentorRetest[];
      }>('/mentor/quick-error', {
        origin: origin.trim() || 'Lista de exercícios',
        area,
        board: areaBoard,
        topic: topic.trim(),
        syllabus_key: syllabusKey,
        question_number: qNumParsed && Number.isFinite(qNumParsed) ? qNumParsed : null,
        reason: diagnosis.reason,
        sub_reason: diagnosis.sub_reason,
        redo_result: redoResult,
        why_wrong: whyWrong.trim() || null,
        key_insight: keyInsight.trim() || null,
        schedule_retests: true,
      });
      setCreatedResult({
        errorId: res.error.id,
        protocol: res.protocol,
        retests: res.retests || [],
      });
      bumpData();
      playSound('save_item');
      pushToast({
        message: 'Erro diagnosticado pelo Mentor! Protocolo e retestes prontos.',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao diagnosticar questão.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={handleClose}
      ariaLabel="Errei uma questão agora — Diagnóstico rápido"
      zIndexClass="z-[90]"
      panelClassName="w-full max-w-2xl max-h-[90vh] overflow-y-auto no-scrollbar rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 flex items-center justify-center">
            <Compass className="w-4.5 h-4.5 text-[var(--accent)]" />
          </div>
          <div>
            <h3 className="text-base font-display font-bold">Errei uma questão agora</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Diagnóstico expresso para questões de listas, apostilas ou bancos.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fechar diagnóstico rápido"
          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {createdResult ? (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--semantic-success)]/12 border border-[var(--semantic-success)]/35 p-3.5 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
              <span>
                Registrado! {createdResult.retests.length > 0
                  ? `Retestes agendados para ${createdResult.retests.map((r) => r.due_date.slice(5).split('-').reverse().join('/')).join(', ')}.`
                  : 'Regra recomendada abaixo para não repetir esse deslize.'}
              </span>
            </div>
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] font-semibold shrink-0"
            >
              Outro erro
            </button>
          </div>

          <MentorProtocolCard
            protocol={createdResult.protocol}
            errorId={createdResult.errorId}
            area={area}
            board={areaBoard}
          />
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Onde você errou? (origem livre)</label>
              <input
                type="text"
                list="quick-origin-presets"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="Ex.: Lista de Estequiometria Q.14"
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2"
              />
              <datalist id="quick-origin-presets">
                {ORIGIN_PRESETS.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Área / Disciplina</label>
              <LiquidSelect
                compact
                ariaLabel="Área ou disciplina da questão"
                value={area}
                onChange={(v) => setArea(v as ExamArea)}
                options={QUICK_AREAS.map((a) => ({
                  value: a,
                  label: ALL_EXAM_BLOCK_META[a]?.name || a,
                }))}
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-[var(--text-secondary)] mb-1">Assunto do edital</label>
              <datalist id="quick-diag-topics">
                {topicSuggestions.map((t) => (
                  <option key={t.key} value={t.title} />
                ))}
              </datalist>
              <input
                type="text"
                list="quick-diag-topics"
                value={topic}
                onChange={(e) => {
                  const val = e.target.value;
                  setTopic(val);
                  const matched = topicSuggestions.find((t) => t.title.toLowerCase() === val.trim().toLowerCase());
                  setSyllabusKey(matched?.key ?? null);
                }}
                placeholder="Ex.: Probabilidade condicional"
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2"
                required
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Nº questão (opc.)</label>
              <input
                type="number"
                min={1}
                max={300}
                value={questionNumber}
                onChange={(e) => setQuestionNumber(e.target.value)}
                placeholder="Ex.: 14"
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div>
              <div className="font-semibold text-[var(--text-primary)] mb-1.5">
                Refazendo sem consultar a resolução:
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'acertei_sozinho', label: 'Acertei sozinho' },
                    { id: 'acertei_com_dica', label: 'Só com dica' },
                    { id: 'nao_consegui', label: 'Não consegui' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setRedoResult(o.id);
                      setManualOverride(false);
                    }}
                    className={`px-2.5 py-2 rounded-xl border font-semibold ${
                      redoResult === o.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            {redoResult === 'acertei_sozinho' && (
              <div>
                <div className="font-semibold text-[var(--text-primary)] mb-1.5">O que aconteceu na hora?</div>
                <LiquidSelect
                  compact
                  ariaLabel="O que aconteceu na hora da questão"
                  value={whatHappened ?? 'comando'}
                  onChange={(v) => setWhatHappened(v as DiagnoseAnswersInput['whatHappenedInExam'])}
                  options={[
                    { value: 'comando', label: 'Li errado o comando (INCORRETA / EXCETO)' },
                    { value: 'conta', label: 'Erro de conta / sinal' },
                    { value: 'unidade', label: 'Unidade ou escala errada' },
                    { value: 'pressa', label: 'Pressa sem conferir' },
                    { value: 'chute_tempo', label: 'Faltou tempo' },
                    { value: 'distrator', label: 'Caí em alternativa distratora' },
                    { value: 'texto_base', label: 'Entendi errado o texto' },
                    { value: 'grafico_tabela', label: 'Li errado gráfico ou tabela' },
                  ]}
                  className="w-full"
                />
              </div>
            )}

            {redoResult === 'nao_consegui' && (
              <div>
                <div className="font-semibold text-[var(--text-primary)] mb-1.5">Ao ler a resolução, você percebeu:</div>
                <LiquidSelect
                  compact
                  ariaLabel="O que percebeu ao ler a resolução"
                  value={afterSolution ?? 'nao_apliquei'}
                  onChange={(v) => setAfterSolution(v as DiagnoseAnswersInput['afterReadingSolution'])}
                  options={[
                    { value: 'nao_estudado', label: 'Nunca estudei esse conteúdo' },
                    { value: 'esqueci', label: 'Já estudei, mas esqueci' },
                    { value: 'nao_apliquei', label: 'Sabia a teoria, mas não soube aplicar' },
                    { value: 'base_fraca', label: 'Travei num pré-requisito básico' },
                    { value: 'texto_base', label: 'Sabia a matéria; errei leitura do enunciado' },
                    { value: 'distrator', label: 'Dúvida entre duas parecidas' },
                  ]}
                  className="w-full"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-1.5">
                <span className="text-[var(--text-secondary)]">Diagnóstico:</span>
                <span
                  className="px-2.5 py-0.5 rounded-full font-semibold"
                  style={{
                    backgroundColor: `${MENTOR_REASON_META[diagnosis.reason].color}18`,
                    color: MENTOR_REASON_META[diagnosis.reason].color,
                  }}
                >
                  {MENTOR_REASON_META[diagnosis.reason].short} ·{' '}
                  {MENTOR_SUB_REASONS[diagnosis.reason].find((s) => s.id === diagnosis.sub_reason)?.label.split('(')[0]}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualReason(diagnosis.reason);
                  setManualSubReason(diagnosis.sub_reason);
                  setManualOverride((v) => !v);
                }}
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
              >
                {manualOverride ? 'Usar sugestão' : 'Editar causa'}
              </button>
            </div>

            {manualOverride && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <LiquidSelect
                  compact
                  ariaLabel="Causa manual"
                  value={manualReason}
                  onChange={(v) => {
                    const r = v as MentorReason;
                    setManualReason(r);
                    setManualSubReason(MENTOR_SUB_REASONS[r][0]?.id ?? '');
                  }}
                  options={(Object.keys(MENTOR_REASON_META) as MentorReason[]).map((r) => ({
                    value: r,
                    label: MENTOR_REASON_META[r].label,
                  }))}
                  className="w-full"
                />
                <LiquidSelect
                  compact
                  ariaLabel="Subcausa manual"
                  value={manualSubReason}
                  onChange={setManualSubReason}
                  options={MENTOR_SUB_REASONS[manualReason].map((s) => ({
                    value: s.id,
                    label: s.label,
                  }))}
                  className="w-full"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Por que errei? (opcional)</label>
              <input
                type="text"
                value={whyWrong}
                onChange={(e) => setWhyWrong(e.target.value)}
                placeholder="Ex.: Não ordenei os dados da mediana"
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">O que faltou perceber? (opcional)</label>
              <input
                type="text"
                value={keyInsight}
                onChange={(e) => setKeyInsight(e.target.value)}
                placeholder="Ex.: Ordenar valores antes de pegar o termo central"
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] font-semibold text-[var(--text-secondary)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{submitting ? 'Gerando protocolo...' : 'Gerar protocolo do Mentor'}</span>
            </button>
          </div>
        </form>
      )}
    </SpringModal>
  );
}
