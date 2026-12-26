import React from 'react';
import { AudioLines, Sparkles } from 'lucide-react';
import { NOISE_CATALOG, type NoiseId } from '../shared/noiseCatalog';
import { useNoiseStore } from '../stores/useNoiseStore';
import { useAppStore } from '../stores/useAppStore';

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-3 py-2 ${
        disabled ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
      }`}
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
        {description && <div className="text-[11px] text-[var(--text-tertiary)]">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault();
          onChange(!checked);
        }}
        className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
          checked ? 'bg-[var(--accent)]' : 'bg-[var(--surface-3)]'
        }`}
      >
        <span
          className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
    </label>
  );
}

export function NoiseSettingsSection() {
  const { settings, updateSettings, usage } = useNoiseStore();
  const { navigate } = useAppStore();

  return (
    <div id="ilha-ruidos" className="rounded-[20px] liquid-glass p-5 space-y-4 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <AudioLines className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-display font-semibold">Ilha e Ruídos</h3>
            <p className="text-xs text-[var(--text-tertiary)]">
              Controle a Ilha do Nexo, animações e a integração dos ruídos com o timer e simulados.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('/ruidos')}
          className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold"
        >
          Abrir Ruídos
        </button>
      </div>

      {usage.topSoundName && (
        <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>
              Seu som mais ouvido até agora: <strong>{usage.topSoundName}</strong> ({usage.topSoundMinutes} min)
            </span>
          </div>
          <span className="text-[10.5px] text-[var(--text-tertiary)]">Sem promessas de desempenho</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ilha do Nexo toggles */}
        <div className="space-y-1 divide-y divide-[var(--border-hairline)]/60">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] pb-1">
            Ilha do Nexo
          </div>
          <ToggleRow
            label="Ativar Ilha do Nexo"
            description="Quando desligada, um mini controle simples aparece se timer ou som estiver ativo."
            checked={settings.islandEnabled}
            onChange={(v) => updateSettings({ islandEnabled: v })}
          />
          <ToggleRow
            label="Timer e Pomodoro"
            checked={settings.islandTimer}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandTimer: v })}
          />
          <ToggleRow
            label="Ruídos ativos"
            checked={settings.islandNoise}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandNoise: v })}
          />
          <ToggleRow
            label="Envios e processamento"
            checked={settings.islandUploads}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandUploads: v })}
          />
          <ToggleRow
            label="Alertas do cronograma"
            description="Avisa 10 min e 5 min antes do próximo bloco de hoje."
            checked={settings.islandSchedule}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandSchedule: v })}
          />
          <ToggleRow
            label="Lembrete de revisões (1×/dia)"
            description="Nunca aparece em provas, simulados ou Modo Foco."
            checked={settings.islandReviews}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandReviews: v })}
          />
          <ToggleRow
            label="Lembrete de meta do dia (1×/dia)"
            checked={settings.islandDailyGoal}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandDailyGoal: v })}
          />
          <ToggleRow
            label="Animações da ilha"
            checked={settings.islandAnimations}
            disabled={!settings.islandEnabled}
            onChange={(v) => updateSettings({ islandAnimations: v })}
          />
        </div>

        {/* Ruídos & Timer integration */}
        <div className="space-y-3">
          <div className="divide-y divide-[var(--border-hairline)]/60">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] pb-1">
              Ruídos e Integrações
            </div>
            <ToggleRow
              label="Capas animadas"
              description="Pausam automaticamente quando o som para ou a aba fica oculta."
              checked={settings.animatedCovers}
              onChange={(v) => updateSettings({ animatedCovers: v })}
            />
            <ToggleRow
              label="Tocar com o timer"
              description="Inicia o ruído ao começar o timer e pausa quando o timer para."
              checked={settings.playWithTimer}
              onChange={(v) => updateSettings({ playWithTimer: v })}
            />
            <ToggleRow
              label="Modo prova real"
              description="Silencia ruídos durante simulados e provas cronometradas."
              checked={settings.realExamMode}
              onChange={(v) => updateSettings({ realExamMode: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Som do foco (Pomodoro)
              </label>
              <select
                value={settings.pomodoroFocusSoundId}
                onChange={(e) =>
                  updateSettings({ pomodoroFocusSoundId: e.target.value as NoiseId | 'none' })
                }
                className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              >
                <option value="none">Silêncio</option>
                {NOISE_CATALOG.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Som da pausa (Pomodoro)
              </label>
              <select
                value={settings.pomodoroBreakSoundId}
                onChange={(e) =>
                  updateSettings({ pomodoroBreakSoundId: e.target.value as NoiseId | 'none' })
                }
                className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              >
                <option value="none">Silêncio</option>
                {NOISE_CATALOG.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
