import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  BrainCircuit,
  Calendar,
  CalendarRange,
  CheckSquare,
  ClipboardCheck,
  Compass,
  FileText,
  Flame,
  GraduationCap,
  HardDrive,
  HelpCircle,
  Hourglass,
  Layers,
  Moon,
  PieChart,
  Quote,
  RotateCw,
  Search,
  Sparkles,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { SegmentedPills } from '../components/MotionPrimitives';
import { useAppStore } from '../stores/useAppStore';

type GuideCategory = 'all' | 'rotina' | 'revisao' | 'provas' | 'evolucao';

interface ModuleGuideItem {
  id: string;
  category: Exclude<GuideCategory, 'all'>;
  title: string;
  route: string;
  icon: React.ComponentType<{ className?: string }>;
  summary: string;
  howItWorks: string[];
  connections: string;
  highlight?: string;
}

const GUIDE_MODULES: ModuleGuideItem[] = [
  {
    id: 'cronograma',
    category: 'rotina',
    title: 'Cronograma Semanal (Por Horário & Por Tempo)',
    route: '/cronograma',
    icon: CalendarRange,
    highlight: '2 modos flexíveis',
    summary:
      'Planeje sua semana no formato que combinar melhor com seu ritmo: grade tradicional por horário fixo ou sequência livre por Tempos.',
    howItWorks: [
      'Modo Por Horário: grade de Segunda a Domingo hora a hora, com Semana Padrão (Fixa) e Execução da Semana, copiar/colar células, preenchimento por arraste estilo Excel e reagendamento.',
      'Modo Por Tempo: organize cada dia em sequência (1º Tempo, Intervalo, 2º Tempo...) escolhendo apenas matéria, Frente e duração (ex.: 90 min ou 2h), sem depender de hora marcada no relógio.',
      'Ambos os modos registram conclusão/parcial/falta e exportam visualização limpa para impressão ou PDF.',
    ],
    connections: 'Integra diretamente com Frentes de estudo, Disciplinas e Plano Adaptativo.',
  },
  {
    id: 'frentes',
    category: 'rotina',
    title: 'Frentes de Estudo (A, B, C...)',
    route: '/frentes',
    icon: Layers,
    summary:
      'Divida matérias densas em frentes paralelas (ex.: Física A Mecânica, Física B Termologia) para estudar temas distintos sem acumular atrasos.',
    howItWorks: [
      'Crie frentes personalizadas ou aceite sugestões automáticas geradas a partir dos tópicos do edital.',
      'Vincule capítulos/assuntos específicos a cada frente e acompanhe o progresso independente de cada uma.',
      'Selecione qualquer frente diretamente ao montar blocos no Cronograma Por Horário ou Por Tempo.',
    ],
    connections: 'Alimenta o Cronograma e organiza sua cobertura do Edital.',
  },
  {
    id: 'plano',
    category: 'rotina',
    title: 'Plano Adaptativo & Projeção de Corte',
    route: '/plano',
    icon: Compass,
    summary:
      'Engine de prioridades semanais que cruza incidência oficial nas provas, seu domínio atual nos tópicos e os pesos do seu curso alvo.',
    howItWorks: [
      'Configure banca alvo (ENEM, UniRV, UFG ou FUVEST), meta de nota, horas semanais, pesos das áreas e dias disponíveis.',
      'O plano ordena automaticamente os temas de maior impacto (alta incidência × baixo domínio ou tópicos esfriando).',
      'Acompanhe a projeção linear de evolução até a data do exame com base no histórico de simulados.',
    ],
    connections: 'Lê seus dados do Edital, Erros, Revisões e Simulados para recalibrar prioridades.',
  },
  {
    id: 'timer',
    category: 'rotina',
    title: 'Timer Contínuo, Pomodoro & Studicons',
    route: '/timer',
    icon: Timer,
    summary:
      'Cronômetro preciso para sessões de estudo por matéria, tópico do edital ou leitura, com modo foco em tela cheia e recompensa contínua.',
    howItWorks: [
      'Escolha Cronômetro Livre ou Pomodoro (duração de foco e pausas curtas/longas configuráveis em Ajustes).',
      'Tolerância contínua de 3 minutos após encerrar uma sessão: ao retomar dentro da janela, o tempo acumulado e o nível Studicon (1 a 10) continuam subindo.',
      'O Modo Foco oculta distrações do sistema e contabiliza XP automaticamente ao salvar a sessão.',
    ],
    connections: 'Atualiza o Dashboard, Horas Semanais, Domínio de Tópicos, Marcos, Ofensiva de Questões e Ranking.',
  },
  {
    id: 'ofensiva-questoes',
    category: 'rotina',
    title: 'Ofensiva de Questões (Meta Mensal 1–31)',
    route: '/ofensiva',
    icon: Flame,
    highlight: 'Integrado ao Timer',
    summary:
      'Planilha mensal com meta diária configurável por mês, grade de acompanhamento dos dias 1 a 31 e contagem de ofensiva.',
    howItWorks: [
      'Defina a meta diária do mês (padrão 20 questões/dia) e altere quando quiser sem perder o histórico dos meses anteriores.',
      'Cada dia na grade indica visualmente: sem registro (cinza), abaixo da meta (vermelho) ou meta batida (verde), além da ofensiva atual e recorde.',
      'Ao finalizar uma sessão de estudo no Timer, informe quantas questões resolveu para somar automaticamente no dia — simulados e provas anteriores não entram aqui.',
    ],
    connections: 'Recebe questões do Timer e alimenta seus indicadores de consistência no Dashboard e em Estatísticas.',
  },
  {
    id: 'todo-cal-contagem',
    category: 'rotina',
    title: 'To-Do, Calendário & Contagem Regressiva',
    route: '/todo',
    icon: CheckSquare,
    summary:
      'Organize tarefas diárias ligadas ao timer, compromissos mensais, dias livres e a contagem regressiva até o primeiro dia das suas provas.',
    howItWorks: [
      'Em To-Do, crie tarefas por matéria e inicie o Timer diretamente a partir da tarefa escolhida.',
      'No Calendário, visualize provas, eventos, sessões concluídas e marque dias de folga para não punir sua sequência de estudos.',
      'Na Contagem Regressiva, acompanhe os ciclos do ENEM, UniRV, UFG, FUVEST e D-Days pessoais.',
    ],
    connections: 'Dias de folga protegem seu Streak; tarefas concluídas somam XP em Disciplina.',
  },
  {
    id: 'revisao-conteudos',
    category: 'revisao',
    title: 'Revisão de Conteúdos por Desempenho',
    route: '/revisao-conteudos',
    icon: BrainCircuit,
    highlight: 'Algoritmo por acertos',
    summary:
      'Revisão espaçada focada em assuntos estudados: informe acertos e total da lista de questões para o sistema agendar a volta ideal do tema.',
    howItWorks: [
      'Cadastre o assunto, matéria, lista ou resumo em anexo e quantas questões acertou do total resolvido.',
      'O algoritmo (adaptado do SM-2 com dificuldade e estabilidade) encurta o intervalo se o aproveitamento foi baixo e alonga para semanas se você dominou a lista.',
      'Receba sugestão automática de dia e faixa para encaixar a revisão no seu cronograma.',
    ],
    connections: 'Atualiza os intervalos futuros a cada nova bateria de exercícios registrada.',
  },
  {
    id: 'flashcards',
    category: 'revisao',
    title: 'Flashcards (Algoritmo SM-2)',
    route: '/revisoes',
    icon: RotateCw,
    summary:
      'Fila unificada de memória ativa que reúne baralhos de flashcards, cards gerados da Central de Erros e treinos de repertório.',
    howItWorks: [
      'Organize cards por baralho, disciplina ou vínculo com o edital e avalie cada revisão como Errei, Difícil, Bom ou Fácil.',
      'O cálculo SM-2 ajusta o fator de facilidade (Ease Factor) e o intervalo de dias para maximizar a retenção.',
      'Acompanhe a taxa de retenção dos últimos 7 e 30 dias e a maturidade da sua coleção.',
    ],
    connections: 'Cada revisão concluída rende XP no pilar Memória e alimenta o histórico de retenção.',
  },
  {
    id: 'erros',
    category: 'revisao',
    title: 'Central de Erros & Diagnóstico',
    route: '/erros',
    icon: AlertCircle,
    summary:
      'Transforme questões erradas em revisão programada e descubra exatamente onde seus pontos estão escapando.',
    howItWorks: [
      'Puxe erros direto dos gabaritos de Simulados/Provas Anteriores ou registre manualmente por matéria, assunto e motivo (conceito, desatenção, tempo, interpretação).',
      'Converta qualquer erro em flashcard de revisão ativa com um clique.',
      'Identifique gargalos recorrentes para corrigir antes da próxima prova.',
    ],
    connections: 'Alimenta o cálculo de domínio do Edital e detecta fadiga em provas longas.',
  },
  {
    id: 'mentor-correcao',
    category: 'revisao',
    title: 'Mentor de Correção Guiada',
    route: '/mentor',
    icon: Sparkles,
    highlight: 'Método em 6 etapas',
    summary:
      'Conduz você na correção ativa de simulados e questões isoladas com plano de ação específico e retestes automáticos.',
    howItWorks: [
      'Corrija simulados em até 48h marcando acertos frágeis (chute ou dúvida), tentando refazer sem olhar e respondendo à árvore guiada de diagnóstico.',
      'Receba um protocolo prático por disciplina e causa (lacuna, atenção, interpretação ou tempo) que executa ações reais no Flashcards, Revisão, Timer e Prática.',
      'Valide a superação com retestes automáticos em D+3, D+10 e D+30 e leve suas regras anti-erro no Checklist antes da prova.',
    ],
    connections: 'Liga Simulados, Central de Erros, Edital, Flashcards, Timer e Revisão de Conteúdos.',
  },
  {
    id: 'conteudos',
    category: 'revisao',
    title: 'Conteúdos / Edital Multi-Banca',
    route: '/conteudos',
    icon: PieChart,
    summary:
      'Checklist inteligente dos programas de ENEM, Medicina UniRV, UFG e FUVEST com incidência histórica e domínio automático.',
    howItWorks: [
      'Alterne livremente entre as matrizes de ENEM, UniRV, UFG e FUVEST para acompanhar o que já viu.',
      'No modo Automático, o domínio combina sua acurácia em listas de questões, tempo estudado e recência — alertando quando um tema está "esfriando".',
      'Clique em qualquer tópico para abrir a ficha completa com notas, prática, erros e cronômetro.',
    ],
    connections: 'Base central para Frentes, Plano Adaptativo e Revisão de Conteúdos.',
  },
  {
    id: 'simulados',
    category: 'provas',
    title: 'Simulados & Provas Anteriores (4 Bancas)',
    route: '/enem',
    icon: ClipboardCheck,
    highlight: 'ENEM · UniRV · UFG · FUVEST',
    summary:
      'Corrija provas anteriores e simulados completos com regras específicas por banca, gabarito digital e análise de ritmo.',
    howItWorks: [
      'ENEM: cadernos por área (LC, CH, CN, MT), 180 questões e registro de TRI.',
      'Medicina UniRV & UFG: suporte a cadernos objetivos de 50 questões / modelo V ou F (UniRV) e provas Matutino + Vespertino de 96 questões (UFG).',
      'FUVEST: 1ª Fase (conhecimentos gerais, alerta de corte de 30%), 2ª Fase Dia 1 e Dia 2 discursivas (v2027 e v2028) com nota de 0 a 5 por questão e cálculo de Nota Final.',
    ],
    connections: 'Envia erros direto para a Central de Erros e compõe a Projeção de Nota de Corte.',
  },
  {
    id: 'redacoes',
    category: 'provas',
    title: 'Redação Multi-Banca & Repertórios',
    route: '/redacoes',
    icon: FileText,
    summary:
      'Registre textos, anexos e notas seguindo fielmente a grade oficial da banca praticada, junto ao seu banco de repertórios.',
    howItWorks: [
      'ENEM (0–1000): competências C1 a C5 de 0 a 200.',
      'UniRV (0–8,0): critérios ANEXO III, faixas de desvios gramaticais e penalidades.',
      'UFG (0–24,0) e FUVEST (0–50): UFG com suporte a 2 corretores; FUVEST com Proposta 1/2 e pesos 3-2-3-2.',
    ],
    connections: 'Repertórios salvos por eixos temáticos ajudam a fundamentar temas recorrentes.',
  },
  {
    id: 'rendimento-estatisticas',
    category: 'evolucao',
    title: 'Estatísticas, Sono & Rendimento',
    route: '/estatisticas',
    icon: BarChart3,
    summary:
      'Painéis analíticos que revelam quanto tempo você estuda, onde evolui mais e como sono e cansaço afetam suas notas.',
    howItWorks: [
      'Em Estatísticas: gráficos históricos por matéria, acertos em provas, evolução de redações e consistência semanal.',
      'Em Sono & Rendimento: registre check-ins de sono/energia para medir o impacto de noites curtas, estudo na madrugada ou sobrecarga nas provas do dia seguinte.',
      'Use o Botão de Busca Global (Ctrl+K) a qualquer momento para abrir telas ou criar registros em segundos.',
    ],
    connections: 'Cruza sessões do Timer, Leituras, Simulados, Redações e Check-ins de Sono.',
  },
  {
    id: 'marcos-ranking',
    category: 'evolucao',
    title: 'Marcos, Gamificação & Ranking',
    route: '/marcos',
    icon: Trophy,
    summary:
      'Progresso real transformado em XP, níveis, patentes, conquistas e comparação saudável com outros perfis.',
    howItWorks: [
      'Em Marcos: acompanhe marcos de horas totais, 6 pilares de maestria (Estudos, Leituras, Redações, Provas, Memória e Disciplina), 20 conquistas e missões diárias/semanais.',
      'Sequências ativas aplicam multiplicador de XP progressivo até 2,0x.',
      'No Ranking: filtre por Hoje, Semana, 30 dias, Mês, Ano ou Todo o período, ordene por horas, Nível/XP, redações ou sequência e explore Top 5 / Top 10 perfis.',
    ],
    connections: 'Toda ação concluída no app alimenta automaticamente sua evolução e patente.',
  },
  {
    id: 'backup',
    category: 'evolucao',
    title: 'Backup Portátil (.enembackup)',
    route: '/backup',
    icon: HardDrive,
    summary:
      'Seus estudos pertencem a você: exporte ou restaure toda a base (incluindo anexos, frentes, cronogramas e provas) em um único arquivo.',
    howItWorks: [
      'Gere cópias de segurança manuais ou preventivas em formato ZIP (.enembackup) com verificação automática de integridade.',
      'Restaure por substituição completa para levar seu perfil para outro navegador ou computador sem perder nenhum histórico.',
      'Lembretes semanais discretos avisam caso faça tempo desde seu último backup.',
    ],
    connections: 'Protege todos os dados do seu perfil de ponta a ponta.',
  },
];

const CATEGORY_OPTIONS: Array<{ value: GuideCategory; label: string }> = [
  { value: 'all', label: 'Todos os módulos' },
  { value: 'rotina', label: 'Planejamento & Rotina' },
  { value: 'revisao', label: 'Memória & Revisão' },
  { value: 'provas', label: 'Provas & Redação' },
  { value: 'evolucao', label: 'Análise, Ranking & Backup' },
];

export function HowItWorksPage() {
  const { navigate } = useAppStore();
  const [category, setCategory] = useState<GuideCategory>('all');
  const [search, setSearch] = useState('');

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GUIDE_MODULES.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      const haystack = `${item.title} ${item.summary} ${item.howItWorks.join(' ')} ${item.connections}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [category, search]);

  return (
    <div className="space-y-6">
      {/* Header & Overview */}
      <section className="rounded-[24px] liquid-glass p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">
                Como o Nexo Funciona
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              Guia prático de cada ferramenta do sistema, como os algoritmos calculam revisões e prioridades e de que forma todos os módulos conversam entre si.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap shadow-sm hover:opacity-95 transition-opacity"
          >
            <span>Ir para o Dashboard</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4-Step Connected Workflow */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
          {[
            {
              step: '1 · Organizar',
              title: 'Defina sua rota',
              desc: 'Estruture Frentes, explore o Edital e monte o Cronograma Por Horário ou Por Tempo.',
              icon: CalendarRange,
              route: '/cronograma',
            },
            {
              step: '2 · Executar',
              title: 'Foque e registre',
              desc: 'Rode o Timer (Livre ou Pomodoro) no Modo Foco para evoluir Studicons e cumprir o dia.',
              icon: Timer,
              route: '/timer',
            },
            {
              step: '3 · Consolidar',
              title: 'Revise no momento certo',
              desc: 'Use a Revisão de Conteúdos por acertos em listas, Flashcards SM-2 e a Central de Erros.',
              icon: BrainCircuit,
              route: '/revisao-conteudos',
            },
            {
              step: '4 · Medir & Evoluir',
              title: 'Valide em prova real',
              desc: 'Simule ENEM, UniRV, UFG e FUVEST, acompanhe Estatísticas, XP e sua posição no Ranking.',
              icon: Trophy,
              route: '/ranking',
            },
          ].map((flow) => {
            const FlowIcon = flow.icon;
            return (
              <button
                key={flow.step}
                type="button"
                onClick={() => navigate(flow.route)}
                className="text-left rounded-2xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] hover:border-[var(--accent)]/50 p-4 space-y-2 transition-colors group"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono-tabular font-semibold text-[var(--accent)]">
                    {flow.step}
                  </span>
                  <FlowIcon className="w-4 h-4 text-[var(--accent)] opacity-80 group-hover:scale-110 transition-transform" />
                </div>
                <div className="text-sm font-display font-bold text-[var(--text-primary)]">{flow.title}</div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{flow.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Category Filter + Quick Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]/60">
          <div className="overflow-x-auto no-scrollbar max-w-full">
            <SegmentedPills
              groupId="how-it-works-category"
              variant="soft"
              value={category}
              onChange={(v) => setCategory(v as GuideCategory)}
              options={CATEGORY_OPTIONS}
            />
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar funcionalidade ou algoritmo..."
              className="w-full pl-9 pr-8 py-2 rounded-full bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            {search && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Module Detailed Cards */}
      {filteredModules.length === 0 ? (
        <div className="rounded-[22px] liquid-glass p-10 text-center space-y-2">
          <HelpCircle className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
          <div className="text-sm font-semibold">Nenhum módulo encontrado</div>
          <p className="text-xs text-[var(--text-tertiary)]">
            Tente outro termo ou selecione "Todos os módulos".
          </p>
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredModules.map((mod) => {
            const Icon = mod.icon;
            return (
              <article
                key={mod.id}
                className="rounded-[22px] liquid-glass p-5 flex flex-col justify-between gap-4 border border-[var(--border-hairline)]"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-display font-bold text-[var(--text-primary)] leading-snug">
                          {mod.title}
                        </h2>
                        {mod.highlight && (
                          <div className="text-[11px] font-semibold text-[var(--accent)] mt-0.5 inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3" />
                            <span>{mod.highlight}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{mod.summary}</p>

                  <div className="rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)]/60 p-3.5 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      Como funciona na prática
                    </div>
                    <ul className="space-y-1.5 text-xs text-[var(--text-primary)] leading-relaxed">
                      {mod.howItWorks.map((point, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-1.5 shrink-0" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-hairline)]/60 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[var(--text-tertiary)] leading-snug">
                    {mod.connections}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(mod.route)}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
                  >
                    <span>Abrir</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)]" />
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Keyboard shortcuts & quick tips footer */}
      <section className="rounded-[22px] liquid-glass p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div className="space-y-1">
          <div className="font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
            <Search className="w-3.5 h-3.5 text-[var(--accent)]" /> Busca rápida inteligente
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Pressione <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] font-mono text-[10.5px]">Ctrl+K</kbd> em qualquer tela para criar tarefas, abrir módulos ou iniciar o timer por matéria digitando.
          </p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
            <Moon className="w-3.5 h-3.5 text-[var(--accent)]" /> Rolo de virada do dia
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Estudos após a meia-noite continuam pertencendo ao seu dia de estudo anterior até o horário de virada configurado em Ajustes (padrão 05:00).
          </p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
            <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" /> Leituras, ofensiva & biblioteca
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Acesse o botão <strong className="text-[var(--text-primary)]">Mais</strong> na barra inferior para abrir qualquer ferramenta ou fixar suas abas favoritas na barra rápida.
          </p>
        </div>
      </section>
    </div>
  );
}
