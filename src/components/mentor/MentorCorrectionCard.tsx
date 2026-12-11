import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Compass,
  Sparkles,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { Exam, MentorCorrectionDetailPayload } from '../../shared/types';
import { useAppStore } from '../../stores/useAppStore';

interface MentorCorrectionCardProps {
  exam: Exam;
  onOpenWizard?: (examId: number) => void;
}

export function MentorCorrectionCard({ exam, onOpenWizard }: MentorCorrectionCardProps) {
  const { dataVersion } = useAppStore();
  const [detail, setDetail] = useState<MentorCorrectionDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<MentorCorrectionDetailPayload>(`/mentor/corrections/${exam.id}`)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch(() => {
        if (active) setDetail(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [exam.id, dataVersion]);

  const correction = detail?.correction ?? null;
  const totalWrong = detail?.totalWrongCount ?? 0;
  const diagnosed = detail?.diagnosedCount ?? 0;
  const summary = correction?.summary ?? null;
  const isDone = correction?.status === 'done';
  const isInProgress = !isDone && (diagnosed > 0 || (correction?.current_step ?? 0) > 0 || (detail?.fragileHits.length ?? 0) > 0);
  const progressPct = totalWrong > 0 ? Math.min(100, Math.round((diagnosed / totalWrong) * 100)) : 0;

  return (
    <div className="liquid-glass rounded-2xl p-4 sm:p-5 space-y-3 border border-[var(--accent)]/25">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 flex items-center justify-center shrink-0">
            <Compass className="w-4.5 h-4.5 text-[var(--accent)]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-display font-bold text-[var(--text-primary)] truncate">
              Mentor de Correção
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {loading
                ? 'Analisando seu simulado...'
                : isDone
                  ? 'Correção concluída com retestes agendados'
                  : isInProgress
                    ? `Correção em andamento: ${diagnosed} de ${totalWrong} questões diagnosticadas`
                    : totalWrong > 0
                      ? 'Prova ainda não corrigida com o Mentor'
                      : 'Marque seus erros no gabarito ou inicie o checklist'}
            </p>
          </div>
        </div>

        {isDone && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] text-[10px] font-semibold shrink-0">
            <CheckCircle2 className="w-3 h-3" /> Concluída
          </span>
        )}
      </div>

      {!loading && isInProgress && totalWrong > 0 && (
        <div className="space-y-1.5">
          <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
            <span>{diagnosed}/{totalWrong} diagnosticadas</span>
            <span>~{Math.max(3, (totalWrong - diagnosed) * 3)} min restantes</span>
          </div>
        </div>
      )}

      {!loading && isDone && summary && (
        <div className="rounded-xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)]">Pontos recuperáveis:</span>
            <span className="font-mono-tabular font-bold text-[var(--accent)]">
              {summary.recoverablePointsCount} {summary.recoverablePointsCount === 1 ? 'questão' : 'questões'}
            </span>
          </div>
          {summary.topPriorities[0] && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)] shrink-0">Top 1 prioridade:</span>
              <span className="font-semibold text-[var(--text-primary)] truncate text-right">
                {summary.topPriorities[0].title}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
            <span>Retestes agendados:</span>
            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
              D+3 · D+10 · D+30 ({summary.retestsScheduledCount})
            </span>
          </div>
        </div>
      )}

      {!loading && !isDone && !isInProgress && (
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Vamos transformar cada erro em ponto na próxima prova: refaça antes de ver a resolução, descubra a causa exata e agende retestes.
        </p>
      )}

      <button
        type="button"
        onClick={() => {
          if (onOpenWizard) {
            onOpenWizard(exam.id);
          } else {
            window.dispatchEvent(new CustomEvent('nexo:open-mentor-wizard', { detail: { examId: exam.id } }));
          }
        }}
        className="w-full px-4 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-sm"
      >
        {isDone ? (
          <>
            <Award className="w-3.5 h-3.5" />
            <span>Ver resumo da correção</span>
          </>
        ) : isInProgress ? (
          <>
            <Sparkles className="w-3.5 h-3.5" />
            <span>Continuar correção guiada</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </>
        ) : (
          <>
            <Compass className="w-3.5 h-3.5" />
            <span>Corrigir com o Mentor</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </>
        )}
      </button>
    </div>
  );
}
