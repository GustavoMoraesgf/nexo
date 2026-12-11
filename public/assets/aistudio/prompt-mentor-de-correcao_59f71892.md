# PROMPT — Implementar o "Mentor de Correção" no ENEM Hub

Você vai implementar uma funcionalidade nova e completa no ENEM Hub chamada **Mentor de Correção**. Ela nasceu de um feedback de usuária: *"um checklist de passos para correção de simulados e o que fazer quando errar determinada questão, como se fosse um mentor de estudos"*. Não é mentoria humana e não é chat com IA: é um **mentor guiado por regras**, que conduz o aluno por uma correção ativa (não passiva) e transforma cada erro em uma ação concreta, agendada e verificável.

Implemente TUDO de uma vez, seguindo exatamente a arquitetura existente do projeto. Leia este prompt inteiro antes de escrever código.

---

## 0. Regras gerais (obrigatórias)

1. **Não quebre nada que existe.** A Central de Erros, o `QuickBatchErrorsModal`, o `ExamLinkedErrorsCard`, o `ExamPostDiagnosticsCard`, flashcards, revisão de conteúdos e estatísticas devem continuar funcionando como hoje. O Mentor se **apoia** neles, não os substitui.
2. **100% offline e local.** O app roda com SQLite no navegador (sql.js + IndexedDB) e também no servidor Express, compartilhando as rotas em `src/shared/backend/routes/`. Toda a lógica do Mentor deve ser **determinística, baseada em regras**, em TypeScript puro. **Não use a API do Gemini** para esta funcionalidade.
3. **Toda a interface em português do Brasil**, tom acolhedor e direto, como um mentor que fala com o aluno ("Vamos transformar esse erro em ponto na próxima prova").
4. **Reutilize o design system existente**: classes `liquid-glass`, `liquid-modal`, variáveis `var(--surface-1/2/3)`, `var(--text-primary/secondary/tertiary)`, `var(--accent)`, `var(--accent-fg)`, `var(--accent-soft)`, `var(--border-hairline)`, `var(--semantic-success/error)`, `font-display`, `font-mono-tabular`, e os componentes `SpringModal`, `SegmentedPills` (`components/MotionPrimitives.tsx`), `LiquidSelect`, `LiquidDatePicker`, ícones `lucide-react`, animações `motion/react`. Responsivo (funciona bem no celular).
5. **Crie arquivos novos** em vez de inchar os arquivos gigantes. `ExamsPage.tsx` (360 KB) e `ErrorsPage.tsx` devem receber apenas a importação e o encaixe dos componentes novos.
6. Ao final, rode `npm run lint` e `npm run test` e corrija tudo que falhar.

---

## 1. O que já existe e deve ser aproveitado

- **Erros** (`errors`, tipo `ErrorNote` em `src/shared/types.ts`): `reason` = `'desatencao' | 'lacuna' | 'interpretacao' | 'tempo'`, `topic`, `syllabus_key`, `question_number`, `exam_id`, `action_plan`, `triage_status`, `resolved`, `is_careless_easy`, `solve_time_sec`, SRS (`next_review_date`, `ease_factor`, `repetitions`, `lapses`), anexos `error_files`.
- **Rotas de erros** em `src/shared/backend/routes/examsEssaysBackupRoutes.ts`: `GET /errors`, `GET /errors/pending-from-exams`, `POST /errors`, `POST /errors/batch`, `PATCH /errors/:id`, `POST /errors/:id/resolve`, `POST /errors/triage/batch`, `POST /errors/:id/review`.
- **Gabarito**: `GabaritoMap = Record<string, GabaritoAnswer>` com `{ choice?, status: 'correct' | 'wrong' | 'annulled' }`, salvo em `exam_blocks.answers_json`. Componentes `GabaritoSheet` e `UniRvVfGabaritoSheet` (`ExamsPage.tsx`). FUVEST 2ª fase usa `exam_discursive_items` (`points`, `max_points`, `discount_reason`).
- **Detalhes de prova**: `CustomExamDetailView`, `EnemYearDetailView`, `UniRvEditionDetailView`, `UfgEditionDetailView`, `FuvestEditionDetailView` — todos renderizam `<ExamLinkedErrorsCard examId=... />` na coluna lateral.
- **Edital** (`src/shared/syllabusData.ts`): `ALL_SYLLABUS_TOPICS: SyllabusTopicItem[]` (~330 tópicos de ENEM, UniRV, UFG, FUVEST) com `key`, `board`, `area`, `discipline`, `disciplineId`, `macroTopic`, `macroPercent`, `title`, `percent`, `incidenceLabel`, `description`, `priorityTag` ('essencial' | 'alta' | 'media' | 'complementar'); helpers `suggestTopicsForArea()` e `deriveBoardFromError()`.
- **Domínio por tópico**: `GET /syllabus/mastery` e `GET /syllabus/topic/:key` (`TopicMasteryResult` com `status`, `score`, `unresolvedErrors`, `suggestedNextStep`).
- **Flashcards**: `POST /flashcards/from-error/:errorId`.
- **Revisão de conteúdos espaçada**: `POST /content-reviews` (e `/content-reviews/preview`).
- **Prática**: `POST /practice` (registrar bateria de questões por `syllabus_key`), evento global `nexo:open-practice-log` abre o `PracticeLogModal`.
- **Navegação**: `ALL_APP_ROUTES_META` em `src/shared/rules.ts`, roteamento em `src/App.tsx`, busca global em `src/shared/searchActions.ts`, guia em `src/pages/HowItWorksPage.tsx`.
- **Banco**: migrações em `src/shared/backend/schema.ts` (`SCHEMA_VERSION = 20`), backup em `src/shared/backend/backup.ts` (`BACKUP_TABLES` + contagens do manifesto).

---

## 2. Visão do produto (o que o aluno vai viver)

O Mentor aparece em **4 lugares**, sempre com o mesmo cérebro (`src/shared/mentor.ts`):

1. **Dentro de cada simulado/prova anterior** → card "Mentor de Correção" com o botão **"Corrigir com o Mentor"**, que abre a **Correção Guiada** (assistente passo a passo). É o ponto principal.
2. **Nova página `/mentor`** → central do Mentor: correções pendentes, retestes do dia, "Errei uma questão agora" (para erros fora de simulado, ex.: listas), "Minhas regras de prova" e o guia "Como corrigir um simulado".
3. **Página do tópico (`/conteudos/:key`)** → seção **"Se você errar este conteúdo"**, com o protocolo do Mentor para aquele assunto.
4. **Central de Erros** → nova aba **"Mentor"** com o protocolo de cada erro ativo e a fila de retestes; e no **Dashboard** um widget "Mentor" com pendências.

O ciclo completo que diferencia o ENEM Hub de outros apps:

**Fazer a prova → Correção ativa (refazer antes de ver a resolução) → Diagnóstico guiado da causa → Plano de ação automático → Regra anti-erro pessoal → Reteste agendado da mesma questão → Erro superado de verdade (comprovado), não só "marcado como lido".**

---

## 3. Banco de dados — migração versão 21

Em `src/shared/backend/schema.ts`, adicione a migração `version: 21` e atualize `SCHEMA_VERSION = 21`:

```sql
-- Sessão de correção guiada de uma prova
CREATE TABLE IF NOT EXISTS exam_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress',      -- 'in_progress' | 'done'
  current_step INTEGER NOT NULL DEFAULT 0,
  checklist_json TEXT,                             -- itens do checklist marcados
  summary_json TEXT,                               -- resumo final gerado pelo motor
  goals_json TEXT,                                 -- 3 metas para o próximo simulado
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_exam_corrections_exam
  ON exam_corrections(exam_id) WHERE deleted_at IS NULL;

-- Campos novos em errors (todos opcionais, não quebram registros antigos)
ALTER TABLE errors ADD COLUMN sub_reason TEXT;
ALTER TABLE errors ADD COLUMN redo_result TEXT;        -- 'acertei_sozinho' | 'acertei_com_dica' | 'nao_consegui' | NULL
ALTER TABLE errors ADD COLUMN correction_id INTEGER;
ALTER TABLE errors ADD COLUMN mentor_level INTEGER;    -- 1, 2 ou 3 (escalonamento)
ALTER TABLE errors ADD COLUMN why_wrong TEXT;          -- "por que a alternativa que marquei estava errada"
ALTER TABLE errors ADD COLUMN key_insight TEXT;        -- "o que eu precisava ter percebido"

-- Acertos frágeis (acertou chutando ou com dúvida) — também precisam de revisão
CREATE TABLE IF NOT EXISTS mentor_fragile_hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
  correction_id INTEGER,
  area TEXT NOT NULL,
  question_number INTEGER,
  item_label TEXT,
  confidence TEXT NOT NULL,                          -- 'duvida' | 'chute'
  topic TEXT,
  syllabus_key TEXT,
  note TEXT,
  reviewed INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Retestes: refazer a MESMA questão sem consultar, em datas espaçadas
CREATE TABLE IF NOT EXISTS mentor_retests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  error_id INTEGER NOT NULL REFERENCES errors(id) ON DELETE CASCADE,
  step INTEGER NOT NULL,                             -- 1 = D+3, 2 = D+10, 3 = D+30
  due_date TEXT NOT NULL,                            -- YYYY-MM-DD (dia de estudo)
  status TEXT NOT NULL DEFAULT 'pending',            -- 'pending' | 'done' | 'skipped'
  result TEXT,                                       -- 'acertei' | 'acertei_com_dificuldade' | 'errei'
  time_sec INTEGER,
  note TEXT,
  done_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mentor_retests_due ON mentor_retests(status, due_date);

-- Regras de prova pessoais ("anti-erro")
CREATE TABLE IF NOT EXISTS mentor_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  reason TEXT,
  sub_reason TEXT,
  area TEXT,
  source_error_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  times_reinforced INTEGER NOT NULL DEFAULT 1,       -- sobe quando o mesmo tipo de erro se repete
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

- Adicione `exam_corrections`, `mentor_fragile_hits`, `mentor_retests` e `mentor_rules` em `BACKUP_TABLES` (depois de `errors`/`error_files`, respeitando a ordem de chaves estrangeiras) e nas contagens do manifesto de backup.
- Atualize os tipos em `src/shared/types.ts`: novos campos opcionais em `ErrorNote` e interfaces `ExamCorrection`, `MentorFragileHit`, `MentorRetest`, `MentorRule`, `MentorAction`, `MentorProtocol`, `MentorCorrectionSummary`.
- Em `GabaritoAnswer`, adicione o campo opcional `confidence?: 'certeza' | 'duvida' | 'chute'` (vai dentro de `answers_json`, não precisa de migração).
- Garanta que `GET /errors` e `PATCH /errors/:id` leiam/aceitem os novos campos (zod opcional) e que as estatísticas existentes ignorem `mentor_fragile_hits` (acerto frágil **não** é erro).
- Ajuste os testes de schema/backup existentes que verificam a versão e a lista de tabelas.

---

## 4. O cérebro: `src/shared/mentor.ts` (funções puras + testes)

### 4.1 Subcausas (detalham as 4 causas que já existem)

```ts
export const MENTOR_SUB_REASONS = {
  lacuna: [
    { id: 'nao_estudado',   label: 'Nunca estudei esse conteúdo' },
    { id: 'esqueci',        label: 'Já estudei, mas esqueci (fórmula, conceito, data)' },
    { id: 'nao_apliquei',   label: 'Sabia a teoria, mas não soube aplicar' },
    { id: 'base_fraca',     label: 'Travei num pré-requisito (ex.: conta, vocabulário base)' },
  ],
  desatencao: [
    { id: 'comando',        label: 'Li errado o comando (pedia INCORRETA, EXCETO, a mais adequada…)' },
    { id: 'conta',          label: 'Erro de conta / sinal / arredondamento' },
    { id: 'unidade',        label: 'Unidade ou escala errada' },
    { id: 'marcacao',       label: 'Marquei a letra errada no gabarito' },
    { id: 'pressa',         label: 'Respondi rápido demais, sem conferir' },
  ],
  interpretacao: [
    { id: 'texto_base',     label: 'Não entendi o texto-base' },
    { id: 'grafico_tabela', label: 'Li errado gráfico, tabela ou imagem' },
    { id: 'distrator',      label: 'Caí numa alternativa "quase certa" (distrator)' },
    { id: 'extrapolei',     label: 'Extrapolei: usei informação que o texto não dava' },
  ],
  tempo: [
    { id: 'chute_tempo',    label: 'Chutei porque o tempo acabou' },
    { id: 'preso',          label: 'Fiquei preso tempo demais nessa questão' },
    { id: 'ordem',          label: 'Má ordem de resolução da prova' },
    { id: 'cansaco',        label: 'Cansaço no fim da prova' },
  ],
} as const;
```

### 4.2 Árvore de decisão (o aluno não precisa "saber" a causa — o Mentor descobre)

Função `diagnoseFromAnswers(answers)` que recebe as respostas das perguntas abaixo e devolve `{ reason, sub_reason, confidence }`:

1. **"Refazendo agora, com calma e SEM olhar a resolução, você acertou?"**
   - *Sim, sozinho* → o conteúdo existe; o problema foi na hora da prova → pergunta 2.
   - *Só com uma dica / olhando a fórmula* → `lacuna` / `esqueci`.
   - *Não consegui* → pergunta 3.
2. **"Então o que aconteceu na prova?"** → Li o comando errado (`desatencao/comando`) · Errei a conta ou a unidade (`desatencao/conta` ou `unidade`) · Marquei a letra errada (`desatencao/marcacao`) · Faltou tempo ou chutei (`tempo/chute_tempo`) · Entendi errado o que o texto dizia (`interpretacao/texto_base`) · Fiquei entre duas e escolhi a errada (`interpretacao/distrator`).
3. **"Agora leia a resolução. Você entendeu?"**
   - *Entendi, mas não conhecia o conteúdo* → `lacuna/nao_estudado`.
   - *Conhecia a teoria, mas não sabia usar aqui* → `lacuna/nao_apliquei`.
   - *Travei numa parte básica* → `lacuna/base_fraca`.
   - *O conteúdo eu sabia; o problema foi entender o enunciado/gráfico* → `interpretacao/texto_base` ou `grafico_tabela`.

O aluno sempre pode trocar manualmente a causa/subcausa sugerida.

### 4.3 Protocolos de ação (o "o que fazer quando errar")

`buildProtocol(error, ctx)` devolve um `MentorProtocol` com:
- `title` (ex.: "Lacuna: aplicação de Razão e Proporção"),
- `why` (1 frase explicando o diagnóstico),
- `level` (1, 2 ou 3 — ver 4.4),
- `steps: MentorAction[]` ordenados, cada um com `id`, `label`, `detail`, `estimatedMin`, `kind` e, quando possível, um **botão que executa a ação no próprio app**:
  - `kind: 'flashcard'` → `POST /flashcards/from-error/:errorId`
  - `kind: 'content_review'` → `POST /content-reviews` para o `syllabus_key`
  - `kind: 'practice'` → abre o `PracticeLogModal` (evento `nexo:open-practice-log` com o tópico pré-selecionado, se o modal aceitar) com a meta de N questões
  - `kind: 'timer'` → navega para `/timer` com sugestão de minutos
  - `kind: 'rule'` → cria uma `mentor_rule`
  - `kind: 'retest'` → agenda os retestes
  - `kind: 'topic'` → navega para `/conteudos/:key`
  - `kind: 'manual'` → só um item de checklist para marcar

Tabela base de protocolos (escreva todos no código, com textos didáticos):

| Causa / subcausa | Passos do protocolo |
|---|---|
| lacuna / nao_estudado | 1) Estudar a teoria **só deste tópico** (não o capítulo inteiro): 25–40 min com timer. 2) Fazer 8–12 questões fáceis→médias do tópico. 3) Resumo de 5 linhas com "quando usar / como reconhecer na prova". 4) Agendar revisão espaçada do conteúdo. 5) Reteste da questão original em D+3. |
| lacuna / esqueci | 1) Flashcard com a fórmula/conceito esquecido + o "gatilho" do enunciado que deveria lembrar disso. 2) 5 questões rápidas do tópico. 3) Revisão espaçada. 4) Reteste D+3. |
| lacuna / nao_apliquei | 1) Escrever, com suas palavras, o raciocínio da resolução passo a passo. 2) Resolver 6–10 questões **do mesmo tipo de aplicação** (contexto do ENEM). 3) Registrar o "padrão de reconhecimento": que pistas do enunciado indicam este conteúdo. 4) Reteste D+3. |
| lacuna / base_fraca | 1) Identificar o pré-requisito (o Mentor sugere: ver 4.5). 2) Estudar o pré-requisito primeiro (20–30 min). 3) 5 questões do pré-requisito + 5 do tópico. 4) Reteste D+3. |
| desatencao / comando | 1) Regra de prova: "Circule o comando e as palavras EXCETO/INCORRETA/NÃO antes de ler as alternativas". 2) Flashcard da questão com a pegadinha. 3) Reteste D+3. |
| desatencao / conta, unidade | 1) Regra: "Confira unidade e ordem de grandeza da resposta antes de marcar". 2) Refazer a conta em folha limpa e anotar onde errou. 3) Treino curto de 10 contas do mesmo tipo (5 min). |
| desatencao / marcacao | 1) Regra: "Transcreva para o gabarito em blocos de 5–10 questões e confira". 2) Registrar no próximo simulado o momento da transcrição. |
| desatencao / pressa | 1) Regra: "Questão que parece fácil demais: releia o comando uma vez antes de marcar". 2) Marcar como "erro de questão fácil" (`is_careless_easy`). |
| interpretacao / texto_base | 1) Reescrever o comando com suas palavras em 1 linha. 2) Sublinhar no texto as 2–3 frases que sustentam a resposta certa. 3) Treino: 5 questões da mesma área focando "achar a frase-prova". |
| interpretacao / grafico_tabela | 1) Descrever o gráfico em voz alta: eixos, unidades, tendência. 2) 5 questões de leitura de gráficos/tabelas. 3) Regra: "Leia título, eixos e unidades antes dos números". |
| interpretacao / distrator | 1) Escrever por que a alternativa marcada está errada (campo `why_wrong`). 2) Escrever o que diferenciava a certa (`key_insight`). 3) Flashcard "alternativa certa × distrator". |
| interpretacao / extrapolei | 1) Regra: "A resposta tem que estar sustentada no texto, não no que eu sei por fora". 2) Treino de eliminação: em 5 questões, justificar a eliminação de cada alternativa. |
| tempo / chute_tempo, preso | 1) Rever o tempo por bloco (dados de `exam_splits`, se houver). 2) Regra: "Teto de X min por questão; passou, marca e volta depois". 3) Refazer a questão cronometrada. |
| tempo / ordem | 1) Montar uma ordem de prova (ex.: começar pela sua área mais forte). 2) Salvar como regra de prova. |
| tempo / cansaco | 1) Planejar treino de resistência (simulado completo no horário real). 2) Regra de pausa/hidratação/lanche. Cruzar com o diagnóstico de fadiga existente (`ExamDiagnosticsPanel`). |

Cada protocolo também recebe a **estratégia da disciplina** (4.6) e, se houver, a **armadilha clássica do tópico** (4.7).

### 4.4 Escalonamento (o Mentor "lembra" da sua história)

`computeMentorLevel(topicKeyOrTopic, allErrors, retests)`:
- **Nível 1 – Ajuste pontual**: 1º erro no tópico nos últimos 60 dias.
- **Nível 2 – Reforço**: 2–3 erros no mesmo tópico em 60 dias **ou** 1 reteste falhado. Protocolo dobra a bateria de questões e adiciona revisão espaçada obrigatória.
- **Nível 3 – Voltar à base**: 4+ erros no tópico, **ou** 2 retestes falhados, **ou** mesma subcausa repetida 3 vezes. Protocolo vira "reconstrução": estudar o tópico do zero + pré-requisitos + bloco no cronograma da semana. Mostrar com destaque visual (cor de alerta suave).
- Para desatenção, o escalonamento é por **subcausa** (não por tópico): a mesma regra anti-erro tem `times_reinforced` incrementado e sobe no topo do checklist de prova.

### 4.5 Pré-requisitos

Crie `MENTOR_PREREQUISITES: Record<string, string[]>` mapeando chaves do edital para chaves de pré-requisito, no mínimo para Matemática, Física e Química do ENEM (ex.: `enem:mt:comb:probabilidade` → `enem:mt:comb:pfc`, `enem:mt:basica:razao_proporcao`; `enem:mt:geom:espacial` → `enem:mt:geom:plana`; funções → gráficos de funções; estatística média ponderada → média aritmética). Use apenas chaves que realmente existem em `ALL_SYLLABUS_TOPICS` (valide no teste). Para os demais, use fallback: tópico de menor `recommendedOrder` do mesmo `macroTopic`.

### 4.6 Estratégias por disciplina — `src/shared/mentorPlaybooks.ts`

Mapeie cada `disciplineId` (enem_*, unirv_*, ufg_*, fuvest_*) para uma "família" (matematica, fisica, quimica, biologia, historia, geografia, filosofia, sociologia, portugues/linguagens, literatura, ingles/espanhol, artes/ed_fisica, redacao) e escreva, para cada família:
- `howToCorrect` (3–5 frases: como corrigir uma questão dessa matéria);
- `whenLacuna`, `whenInterpretacao`, `whenDesatencao` (2–3 dicas específicas cada);
- `activeReviewIdeas` (3 formas de revisão ativa).

Exemplos do nível de qualidade esperado:
- **Matemática**: refazer do zero em folha em branco antes de ver a resolução; anotar o "tipo" da questão (regra de três, área composta, probabilidade condicional); manter um "caderno de erros de conta"; estimar a ordem de grandeza da resposta.
- **Física**: identificar o fenômeno e as grandezas antes de escolher fórmula; conferir unidades no SI; desenhar o esquema.
- **Química**: separar o que é conceito (ligações, funções orgânicas) do que é cálculo (estequiometria); montar tabela de proporção.
- **Biologia**: transformar processos em esquemas/fluxos; dominar o vocabulário (o ENEM cobra muito termo técnico em contexto ecológico).
- **História/Geografia/Filosofia/Sociologia**: ligar contexto → causa → consequência; identificar o conceito-chave pedido no comando; questionar alternativas com juízos absolutos.
- **Linguagens/Literatura**: identificar gênero textual e função da linguagem; provar a resposta com uma frase do texto; desconfiar de alternativas que extrapolam.
- **Inglês/Espanhol**: ler primeiro o comando e as alternativas, depois buscar as palavras-chave no texto; atenção a falsos cognatos.

### 4.7 Armadilhas clássicas (opcional por tópico)

`MENTOR_TOPIC_TRAPS: Record<string, string>` com 1–2 frases para os tópicos ENEM com `priorityTag: 'essencial'` (ex.: Média, Moda e Mediana → "esquecer de ordenar os dados antes da mediana"; Porcentagem → "aplicar dois descontos somando as porcentagens"; Ecologia → confundir cadeia e teia alimentar…). Só use chaves que existem. Tópicos sem armadilha não mostram essa seção.

### 4.8 Resumo da correção

`buildCorrectionSummary(exam, errors, fragileHits, allErrorsHistory, syllabus)` devolve:
- **Pontos recuperáveis**: nº de questões perdidas por desatenção + tempo + marcação ("Você deixou X questões na mesa sem precisar estudar nada novo").
- **Distribuição por causa** (para um gráfico de barras/pizza com `recharts`, nas cores de `REASON_META` da Central de Erros).
- **Top 3 prioridades de estudo**, ranqueadas por `score = (erros de lacuna/interpretação no tópico, incluindo histórico) × peso de incidência` — use `percent`/`macroPercent` e `priorityTag` do edital como peso (essencial 1.0, alta 0.8, média 0.6, complementar 0.4) e um bônus para tópicos com nível 2–3.
- **Acertos frágeis** a revisar.
- **Regras de prova** criadas ou reforçadas nesta correção.
- **Comparação com o simulado anterior** do mesmo tipo/banca (se houver): a proporção de erros por desatenção caiu ou subiu?

### 4.9 Testes

Crie `src/shared/mentor.test.ts` (mesmo padrão `tsx --test` dos outros testes) cobrindo: árvore de decisão, cada protocolo gerado, escalonamento 1→2→3, datas dos retestes (D+3, D+10, D+30 usando a lógica de "dia de estudo" já existente em `computeStudyDay`/`rules.ts`), ranking de prioridades, validade de todas as chaves de `MENTOR_PREREQUISITES` e `MENTOR_TOPIC_TRAPS` contra `ALL_SYLLABUS_TOPICS`, e que acertos frágeis não entram nas contagens de erro.

---

## 5. Rotas novas — `src/shared/backend/routes/mentorRoutes.ts`

Crie `registerMentorRoutes(router, db, platform)` e registre-a **nos dois lugares** onde as outras rotas são registradas (`src/lib/localBackend/browserRouter.ts` e o registro do servidor em `server/routes/api.ts`/`server.ts`, seguindo o padrão atual). Valide entradas com `zod`, use `logActivity` como nas outras rotas.

- `GET /mentor/overview` → correções pendentes (provas `done` com erros/questões erradas e sem correção concluída), retestes de hoje e atrasados, contagem de regras ativas, top prioridades globais.
- `GET /mentor/corrections/:examId` → correção da prova (cria se não existir) + itens a corrigir: questões erradas do gabarito (use a mesma lógica de `/errors/pending-from-exams`), erros já catalogados dessa prova, itens discursivos da FUVEST com `points < max_points`.
- `PATCH /mentor/corrections/:id` → salva `current_step`, `checklist_json`, `goals_json`.
- `POST /mentor/corrections/:id/items` → recebe em lote os diagnósticos (cria ou atualiza `errors` com `reason`, `sub_reason`, `redo_result`, `why_wrong`, `key_insight`, `topic`, `syllabus_key`, `action_plan`, `correction_id`, `mentor_level`, `triage_status = 'actionable'`).
- `POST /mentor/corrections/:id/fragile-hits` → salva acertos frágeis.
- `POST /mentor/corrections/:id/finish` → gera e salva `summary_json`, agenda retestes de todos os erros (exceto `desatencao/marcacao`), marca `status = 'done'`.
- `GET /mentor/protocol/error/:errorId` e `GET /mentor/protocol/topic/:key` → protocolo calculado.
- `GET /mentor/retests?scope=today|upcoming|all`, `POST /mentor/retests/:id/complete` (`result`, `time_sec`, `note`).
  - **Regra de superação**: se o aluno acertar o reteste 2 (D+10) **e** o 3 (D+30) "sozinho", o Mentor sugere marcar o erro como superado (`POST /errors/:id/resolve`) com uma mensagem de comemoração. Se errar um reteste, o erro volta para `actionable`, o `mentor_level` sobe e um novo reteste é criado em D+3.
- `GET/POST/PATCH/DELETE /mentor/rules` (com `times_reinforced` incrementado quando uma regra igual/semelhante — mesma `reason`+`sub_reason` — é criada de novo).

---

## 6. Interface

Crie a pasta `src/components/mentor/` com:

### 6.1 `MentorCorrectionCard.tsx` (no simulado)
Card na **coluna lateral de todas as 5 views de detalhe**, logo **acima** do `<ExamLinkedErrorsCard>`:
- Estados: "Prova ainda não corrigida" (CTA **Corrigir com o Mentor**), "Correção em andamento: 7 de 12 questões diagnosticadas" (barra de progresso + **Continuar**), "Correção concluída" (resumo curto: pontos recuperáveis, top 1 prioridade, próximos retestes + **Ver resumo**).
- Quando o aluno clicar em **Salvar acertos do simulado** e houver questões erradas, mostre um aviso discreto convidando à correção guiada.
- No `QuickBatchErrorsModal`, adicione um link "Prefere ser guiado? **Corrigir com o Mentor**" sem remover o envio rápido.

### 6.2 `MentorCorrectionWizard.tsx` (a Correção Guiada)
Modal grande (`SpringModal`, tela cheia no celular) com uma barra de etapas no topo e salvamento automático a cada passo (pode fechar e continuar depois):

**Etapa 1 — Antes de começar (checklist de preparação)**
Checklist marcável com uma frase de "por quê" em cada item:
- "Corrija em até 48 h — a memória da prova ainda está fresca."
- "Separe folha em branco e o caderno de prova; NÃO abra a resolução comentada ainda."
- "Registre nota prevista × real e cansaço" (atalho para o `ExamPostDiagnosticsCard` já existente, se ainda não preenchido).
- "Reserve tempo: cerca de 3 min por questão errada" (o Mentor calcula a estimativa).

**Etapa 2 — Acertos frágeis**
Grade das questões **certas** para o aluno tocar nas que acertou **no chute** ou **com dúvida** (salva `confidence` no `answers_json` e cria `mentor_fragile_hits` com tópico sugerido do edital). Texto: "Acerto no chute é um erro que ainda não apareceu."

**Etapa 3 — Refazer sem olhar (correção ativa)**
Lista das questões erradas. Para cada uma: "Tente de novo agora, sem consultar." Botões: **Acertei sozinho / Acertei com uma dica / Não consegui**. Opcional: cronômetro por questão.

**Etapa 4 — Diagnóstico guiado (uma questão por vez, estilo cartão)**
- Assunto com autocomplete do edital (`suggestTopicsForArea`) preenchendo `syllabus_key`.
- As perguntas da árvore de decisão (4.2) como botões grandes; o Mentor mostra a causa/subcausa sugerida, editável.
- Campos curtos opcionais: "Por que a alternativa que marquei estava errada?" e "O que eu precisava ter percebido?".
- Anexar foto/print da questão (reaproveitar o upload de `error_files`).
- Navegação "Anterior / Próxima" e contador. Atalho **"Aplicar a mesma causa às restantes"** para quem tem pressa.

**Etapa 5 — Plano de ação**
Para cada erro, o protocolo (4.3) em formato de checklist com botões de ação executáveis (Criar flashcard, Agendar revisão do conteúdo, Registrar bateria de questões, Abrir tópico, Criar regra de prova). Agrupado por prioridade (nível 3 primeiro). Botão **"Aplicar o essencial em 1 clique"** que cria os flashcards, as revisões espaçadas dos tópicos de lacuna e as regras de prova sugeridas.

**Etapa 6 — Fechamento**
Resumo (4.8) com gráfico de causas, pontos recuperáveis, top 3 prioridades (com link para cada tópico), acertos frágeis, regras de prova novas, datas dos retestes, e **"3 metas para o próximo simulado"** (sugeridas pelo Mentor, editáveis). Botão **Concluir correção** com animação de conquista discreta.

### 6.3 `src/pages/MentorPage.tsx` — rota `/mentor`
- Cabeçalho: "Mentor de Estudos" + subtítulo "Corrija como quem quer subir de nota, não como quem quer só conferir o gabarito."
- **Correções pendentes** (cards com nome da prova, data, nº de erros, botão Corrigir).
- **Retestes de hoje** (fila: mostra assunto, prova de origem, anexo da questão; botões Acertei / Acertei com dificuldade / Errei).
- **Errei uma questão agora** → fluxo rápido do diagnóstico (etapas 3–5) para uma questão avulsa de lista/livro, criando o erro com `origin` livre.
- **Minhas regras de prova** → lista ordenada por `times_reinforced`, editável, ativar/desativar. Botão **"Checklist antes da prova"** que mostra as regras ativas em modo de leitura grande (para olhar antes de começar um simulado).
- **Guia: Como corrigir um simulado** → explicação didática em seções curtas e expansíveis (o método das 6 etapas, a diferença entre correção passiva e ativa, o que fazer em cada tipo de erro, por que revisar acertos no chute, como funcionam os retestes e os níveis).
- **Prioridades do Mentor** → top 5 tópicos globais (histórico de erros × incidência no edital).

Adicione em `ALL_APP_ROUTES_META`: `{ id: 'mentor', path: '/mentor', label: 'Mentor', iconKey: 'GraduationCap' ou 'Compass' (escolha um ícone que ainda não seja usado e que exista no mapa de ícones do Layout), description: 'Correção guiada de simulados, o que fazer quando errar e retestes' }`, a rota em `App.tsx`, entradas na busca global (`searchActions.ts` e sinônimos: "mentor", "corrigir simulado", "correção", "errei questão", "checklist") e uma seção em `HowItWorksPage.tsx`.

### 6.4 `TopicDetailPage.tsx` — seção "Se você errar este conteúdo"
Mostra o protocolo do tópico (`GET /mentor/protocol/topic/:key`): nível atual do aluno nesse tópico, estratégia da disciplina, armadilha clássica (se houver), pré-requisitos com links, erros ativos do tópico e retestes pendentes. Se não houver erros, mostra o protocolo preventivo ("Como evitar errar este conteúdo").

### 6.5 Central de Erros — nova aba "Mentor"
Adicione a opção `'mentor'` em `ErrorsTab` e em `SegmentedPills`. Conteúdo: erros ativos agrupados por nível (3, 2, 1), cada um com o protocolo expansível e botões de ação; fila de retestes; contagem de acertos frágeis não revisados. Na aba "Questões & Simulados", mostre um pequeno selo com a subcausa e o nível quando existirem.

### 6.6 Dashboard
Widget **Mentor** (registre-o no sistema de widgets configuráveis existente): "2 correções pendentes · 3 retestes hoje · regra mais reforçada: 'Circule o comando…'", com botões para cada ação.

---

## 7. Detalhes de qualidade

- Empty states acolhedores e explicativos em todos os blocos ("Nenhum reteste hoje. Seus erros estão sob controle 👏").
- Todo texto de protocolo deve ser **específico e acionável** (verbo no imperativo + quantidade + tempo), nunca genérico como "estude mais".
- Respeite `dataVersion` do `useAppStore` para recarregar dados após mudanças, como os outros componentes.
- Acessibilidade: `aria-label` nos botões de ícone, foco visível, navegação por teclado no wizard (setas e Enter).
- Funcionar para ENEM, UniRV (inclusive V/F), UFG e FUVEST (1ª fase objetiva e 2ª fase discursiva com `discount_reason`).
- Performance: o motor roda no cliente/servidor local; evite N+1 consultas (busque erros uma vez e calcule em memória).
- Nada de `alert()`/`confirm()` nativos: use os modais do projeto.

## 8. Entrega

Ao terminar, liste os arquivos criados/alterados, confirme que `npm run lint` e `npm run test` passam, e escreva um texto curto de changelog (2–3 frases) que eu possa publicar na aba de Atualizações para avisar a usuária que sugeriu a ideia.
