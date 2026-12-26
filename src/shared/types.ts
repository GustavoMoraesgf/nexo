export type EnemArea = 'LC' | 'CH' | 'CN' | 'MT' | 'RED' | 'OUTRA';
export type ExamBoard = 'ENEM' | 'UNIRV' | 'UFG' | 'FUVEST' | 'CUSTOM';
export type UfgShift = 'completo' | 'matutino' | 'vespertino';
export type UfgBookletType = 'Tipo A' | 'Tipo B';
export type ForeignLanguageChoice = 'Inglês' | 'Espanhol' | 'Francês';
export type EnemExamArea = 'LC' | 'CH' | 'CN' | 'MT';
export type UniRvExamArea =
  | 'UNIRV_BIO'
  | 'UNIRV_QUI'
  | 'UNIRV_FIS'
  | 'UNIRV_POR'
  | 'UNIRV_LIT'
  | 'UNIRV_MAT'
  | 'UNIRV_ING'
  | 'UNIRV_GEO'
  | 'UNIRV_HIS';
export type UfgExamArea = 'UFG_L' | 'UFG_M' | 'UFG_CN' | 'UFG_CH';
export type FuvestPhase = 'fase1' | 'fase2_dia1' | 'fase2_dia2' | 'competencias_especificas';
export type FuvestFormat = 'v2027' | 'v2028';
export type FuvestDay2Type = 1 | 2 | 3 | 4 | 5 | 6;
export type FuvestExamArea =
  | 'FUVEST_CG'
  | 'FUVEST_D1_POR'
  | 'FUVEST_D1_LING'
  | 'FUVEST_D2_MAT'
  | 'FUVEST_D2_FIS'
  | 'FUVEST_D2_QUI'
  | 'FUVEST_D2_BIO'
  | 'FUVEST_D2_GEO'
  | 'FUVEST_D2_HIS'
  | 'FUVEST_D2_FIL'
  | 'FUVEST_D2_SOC'
  | 'FUVEST_D2_ING'
  | 'FUVEST_D2_ART'
  | 'FUVEST_D2_EF'
  | 'FUVEST_D2_AREA_MT'
  | 'FUVEST_D2_AREA_CN'
  | 'FUVEST_D2_AREA_CH';
export type ExamArea = EnemExamArea | UniRvExamArea | UfgExamArea | FuvestExamArea;

export type ThemeMode = 'dark' | 'light' | 'auto';
export type DockScrollMode = 'static' | 'hide' | 'compact';
export type DockOrientation = 'horizontal' | 'vertical';

export type RepeatType = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'interval';

export interface RepeatRule {
  type: RepeatType;
  weekdays?: number[]; // 0=Dom, 1=Seg .. 6=Sab
  intervalDays?: number;
  endDate?: string | null; // YYYY-MM-DD
}

export interface Cycle {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
  enem_day1: string;
  enem_day2: string;
  active: number;
  created_at: number;
  updated_at: number;
}

export interface Subject {
  id: number;
  name: string;
  color: string;
  icon: string | null;
  area: EnemArea;
  daily_goal_min: number | null;
  weekly_goal_min: number;
  position: number;
  archived: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
  today_sec?: number;
}

export type ReadingMedium = 'fisico' | 'celular' | 'tablet' | 'ereader' | 'computador' | 'audiobook';
export type BookStatus = 'want' | 'reading' | 'paused' | 'done' | 'abandoned';
export type BookProgressUnit = 'pages' | 'chapters' | 'percent';

export interface ReadingPurposePreset {
  id: number;
  name: string;
  color: string;
  icon: string | null;
  is_system: number;
  position: number;
  created_at: number;
}

export interface Book {
  id: number;
  title: string;
  subtitle?: string | null;
  author: string | null;
  publisher?: string | null;
  pub_year?: number | null;
  isbn?: string | null;
  genre?: string | null;
  language?: string | null;
  cover_path: string | null;
  subject_id: number;
  subject_name?: string;
  subject_color?: string;
  total_pages: number;
  current_page: number;
  progress_unit?: BookProgressUnit;
  status: BookStatus;
  purpose?: string | null;
  purposes?: string[];
  medium?: ReadingMedium;
  axes?: number[];
  deadline?: string | null;
  daily_goal_pages?: number | null;
  is_required?: number | boolean;
  loan_from?: string | null;
  loan_due?: string | null;
  rating?: number | null;
  review?: string | null;
  abandon_reason?: string | null;
  color: string | null;
  notes: string | null;
  archived: number;
  deleted_at: number | null;
  total_sec?: number;
  total_highlights?: number;
  last_read_at?: number | null;
  reading_sessions_count?: number;
  created_at: number;
  updated_at: number;
}

export interface BookProgressEvent {
  id: number;
  book_id: number;
  date: string;
  from_page: number;
  to_page: number;
  delta_pages: number;
  duration_sec: number;
  medium: ReadingMedium;
  source: 'manual' | 'timer' | 'quick';
  note: string | null;
  created_at: number;
}

export interface BookHighlight {
  id: number;
  book_id: number;
  book_title?: string;
  book_author?: string | null;
  page: number | null;
  chapter: string | null;
  quote: string;
  note: string | null;
  tags: string[];
  axis_id: number | null;
  axis_name?: string | null;
  repertoire_id: number | null;
  created_at: number;
  updated_at: number;
}

export interface ReadingSessionDetail {
  id: number;
  session_id: number | null;
  book_id: number;
  study_day: string;
  duration_sec: number;
  start_page: number | null;
  end_page: number | null;
  pages_read: number;
  medium: ReadingMedium;
  place: string | null;
  focus_rating: number | null;
  note: string | null;
  counts_for_study_goal: number;
  created_at: number;
}

export interface Axis {
  id: number;
  name: string;
  slug: string;
  color: string;
  icon: string | null;
  description: string | null;
  keywords: string[];
  is_system: number;
  position: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
  repertoire_count?: number;
  essay_count?: number;
  topics?: AxisTopic[];
}

export interface AxisTopic {
  id: number;
  axis_id: number;
  title: string;
  board_hint: string | null;
  created_at: number;
}

export type RepertoireCategory =
  | 'livro'
  | 'filosofo'
  | 'sociologo'
  | 'constituicao'
  | 'filme_serie'
  | 'dado_estatistico'
  | 'fato_historico'
  | 'arte_musica'
  | 'citacao'
  | 'outro';

export interface Repertoire {
  id: number;
  axis_id: number;
  axis_name?: string;
  axis_color?: string;
  title: string;
  author_source: string | null;
  category: RepertoireCategory;
  summary: string;
  ready_quote: string | null;
  how_to_apply: string | null;
  tags: string[];
  book_id: number | null;
  book_title?: string | null;
  highlight_id: number | null;
  next_review_date: string | null;
  review_interval_days: number;
  review_count: number;
  usage_count?: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface EssayRepertoire {
  id: number;
  essay_id: number;
  repertoire_id: number;
  role: 'intro' | 'd1' | 'd2' | 'conclusao';
  title?: string;
  author_source?: string | null;
  category?: RepertoireCategory;
  axis_id?: number;
  axis_name?: string;
  created_at: number;
}

export interface StudySession {
  id: number;
  subject_id: number;
  subject_name?: string;
  subject_color?: string;
  book_id: number | null;
  book_title?: string | null;
  task_id: number | null;
  syllabus_key?: string | null;
  started_at: number;
  ended_at: number;
  duration_sec: number;
  study_day: string;
  note: string | null;
  source: 'timer' | 'manual' | 'exam' | 'essay';
  exam_id: number | null;
  essay_id: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface RunningTimer {
  id: number;
  subject_id: number;
  subject_name?: string;
  subject_color?: string;
  book_id: number | null;
  book_title?: string | null;
  book_current_page?: number | null;
  book_total_pages?: number | null;
  book_medium?: ReadingMedium | null;
  task_id: number | null;
  syllabus_key?: string | null;
  started_at: number;
  paused_total_sec: number;
  paused_at: number | null;
  mode: 'stopwatch' | 'pomodoro';
  pomodoro_state: string | null;
  continuous_base_sec?: number;
  last_heartbeat_at?: number | null;
  disconnected_at?: number | null;
  updated_at: number;
}

export type TimerAutoStopReason = 'paused_rollover' | 'disconnect' | 'stale' | 'logout';

export interface TimerAutoStopNotice {
  reason: TimerAutoStopReason;
  subjectName: string;
  totalSec: number;
  discarded: boolean;
  savedAt: number;
}

export interface ContinuousGraceState {
  accumulatedSec: number;
  expiresAt: number;
  lastSubjectName?: string | null;
  updatedAt: number;
}

export interface Task {
  id: number;
  subject_id: number;
  subject_name?: string;
  subject_color?: string;
  title: string;
  date: string;
  start_time: string | null;
  duration_min: number | null;
  done: number;
  done_at: number | null;
  repeat_rule: RepeatRule | null;
  parent_id: number | null;
  notes: string | null;
  priority: 'low' | 'medium' | 'high';
  position: number;
  linked_type: 'exam' | 'essay' | 'book' | null;
  linked_id: number | null;
  syllabus_key?: string | null;
  planned_start: string | null;
  occurrence_done?: boolean;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface CalendarEvent {
  id: number;
  title: string;
  start_date: string;
  end_date: string;
  all_day: number;
  start_time: string | null;
  end_time: string | null;
  color: string;
  category: 'feriados' | 'enem' | 'simulados' | 'redacoes' | 'tarefas' | 'leituras' | 'pessoal';
  reminder_min: number | null;
  repeat_rule: RepeatRule | null;
  notes: string | null;
  linked_type: 'exam' | 'essay' | 'task' | 'book' | null;
  linked_id: number | null;
  google_event_id?: string | null;
  google_calendar_id?: string | null;
  google_calendar_name?: string | null;
  synced_at?: number | null;
  readonly?: boolean;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface DayOff {
  date: string;
  note: string | null;
  created_at: number;
}

export interface DDay {
  id: number;
  title: string;
  date: string;
  color: string;
  pinned: number;
  archived: number;
  preset_key?: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface EssayGrader {
  id: number;
  name: string;
  type: 'professor' | 'plataforma' | 'cursinho' | 'colega' | 'autocorrecao' | 'ia' | 'outro';
  notes: string | null;
  color: string;
  archived: number;
  deleted_at: number | null;
  essay_count?: number;
  avg_total?: number | null;
  last_graded_date?: string | null;
  created_at: number;
  updated_at: number;
}

export interface EssayFile {
  id: number;
  essay_id: number;
  kind: 'essay' | 'feedback';
  path: string;
  original_name: string;
  mime: string;
  size: number;
  position: number;
  created_at: number;
}

export interface UniRvEssayRubric {
  board: 'UNIRV';
  theme_option?: 'A' | 'B';
  fuga_tema_proposta_plagio?: boolean;
  menos_20_linhas?: boolean;
  i_c_adequacao_tema: number;
  i_d_letra_legivel: number;
  i_e_margens: number;
  i_f_rasuras: number;
  ii_error_bracket: '0-3' | '4-7' | '8-10' | '11+';
  ii_error_count?: number | null;
  iii_a_titulo: number;
  iii_b_coesao: number;
  iii_c_norma_vocabulario: number;
  iii_d_coerencia: number;
  iii_e_consistencia: number;
  vi_penalidade_citacao_copia: boolean;
}

export interface UfgEssayCriteria {
  tema: number;
  genero: number;
  modalidade: number;
  coesao_coerencia: number;
}

export interface UfgEssayRubric {
  board: 'UFG';
  use_two_graders?: boolean;
  criteria_1: UfgEssayCriteria;
  criteria_2?: UfgEssayCriteria | null;
  elimination_reason?: 'fuga_tema' | 'letra_ilegivel' | 'nao_prosa' | 'em_branco' | null;
}

export interface FuvestEssayCriteria {
  tema_coletanea_autoria: number; // 1..4 (ou 1..3 no simulado_2025)
  tipo_genero: number;
  coesao_coerencia: number;
  norma_vocabulario: number;
}

export type FuvestZeroReason =
  | 'nao_marcou_proposta'
  | 'fuga_tema'
  | 'genero_nao_atendido'
  | 'copia_coletanea'
  | 'identificacao';

export interface FuvestEssayRubric {
  board: 'FUVEST';
  rubric_version: 'guia_2027' | 'simulado_2025';
  proposta: 1 | 2;
  genero: 'dissertativo_argumentativo' | 'carta' | 'narrativo' | 'outro';
  genero_outro?: string | null;
  use_two_graders?: boolean;
  criteria_1: FuvestEssayCriteria;
  criteria_2?: FuvestEssayCriteria | null;
  criteria_3?: FuvestEssayCriteria | null;
  zero_reason?: FuvestZeroReason | null;
}

export type EssayRubricData = UniRvEssayRubric | UfgEssayRubric | FuvestEssayRubric | null;

export interface Essay {
  id: number;
  exam_board?: ExamBoard;
  max_score?: number;
  line_count?: number | null;
  essay_title?: string | null;
  theme_option?: string | null;
  rubric_data?: EssayRubricData;
  theme: string;
  done_date: string;
  graded_date: string | null;
  grader_id: number | null;
  grader_name?: string | null;
  grader_color?: string | null;
  c1: number | null;
  c2: number | null;
  c3: number | null;
  c4: number | null;
  c5: number | null;
  c1_comment?: string | null;
  c2_comment?: string | null;
  c3_comment?: string | null;
  c4_comment?: string | null;
  c5_comment?: string | null;
  total: number | null;
  status: 'draft' | 'waiting' | 'graded' | 'zero';
  zero_reason: string | null;
  comment: string | null;
  tags: string[];
  time_spent_sec: number | null;
  origin: 'free' | 'exam' | 'enem_past' | 'unirv_past' | 'ufg_past' | 'fuvest_past' | 'custom_exam' | 'custom_past' | 'course';
  exam_id: number | null;
  custom_template_id?: number | null;
  custom_essay_slot_id?: string | null;
  is_ai_estimate?: number;
  exam_name?: string | null;
  axis_id?: number | null;
  axis_topic_id?: number | null;
  axis_name?: string | null;
  axis_color?: string | null;
  repertoires?: EssayRepertoire[];
  files?: EssayFile[];
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface ExamSession {
  id: number;
  name: string;
  color: string;
  icon: string | null;
  position: number;
  kind: 'custom' | 'enem_past' | 'unirv_past' | 'ufg_past' | 'fuvest_past' | 'custom_exams' | 'custom_past';
  is_system: number;
  archived: number;
  exam_count?: number;
  avg_percent?: number | null;
  last_exam_date?: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export type ExamDeliveryMode = 'printed' | 'digital';

export type EnemBookletColor =
  | 'Azul'
  | 'Amarelo'
  | 'Branco'
  | 'Rosa'
  | 'Cinza'
  | 'Laranja'
  | 'Verde';

export const ENEM_BOOKLET_COLORS: Array<{
  name: EnemBookletColor;
  hex: string;
  textHex: string;
}> = [
  { name: 'Azul', hex: '#2563EB', textHex: '#FFFFFF' },
  { name: 'Amarelo', hex: '#EAB308', textHex: '#18181B' },
  { name: 'Branco', hex: '#F4F4F5', textHex: '#18181B' },
  { name: 'Rosa', hex: '#EC4899', textHex: '#FFFFFF' },
  { name: 'Cinza', hex: '#71717A', textHex: '#FFFFFF' },
  { name: 'Laranja', hex: '#EA580C', textHex: '#FFFFFF' },
  { name: 'Verde', hex: '#16A34A', textHex: '#FFFFFF' },
];

export type GabaritoChoice = 'A' | 'B' | 'C' | 'D' | 'E' | 'V' | 'F';
export type GabaritoStatus = 'correct' | 'wrong' | 'annulled';

export interface GabaritoAnswer {
  choice?: GabaritoChoice;
  status: GabaritoStatus;
  confidence?: 'certeza' | 'duvida' | 'chute';
}

export type GabaritoMap = Record<string, GabaritoAnswer>;

export type UniRvModel = 'multiple_choice' | 'true_false';

export type WidgetSize = 'small' | 'medium' | 'large';

export interface DashboardWidgetConfig {
  id: string;
  label: string;
  visible: boolean;
  size: WidgetSize;
}

export interface QuickDockItem {
  id: string;
  path: string;
  label: string;
  iconKey: string;
}

export interface PomodoroConfig {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  cyclesBeforeLong: number;
  autoStartBreak: boolean;
}

export interface ExamBlock {
  id: number;
  exam_id: number;
  area: ExamArea;
  questions: number;
  start_question?: number | null;
  correct: number;
  blank: number;
  annulled: number;
  tri_score: number | null;
  time_sec: number;
  answers_json?: string | null;
  answers?: GabaritoMap | null;
  custom_section_id?: string | null;
  wrong_count?: number;
  score_obtained?: number | null;
  score_max?: number | null;
  section_meta_json?: string | null;
}

export interface ExamDiscursiveItem {
  id?: number;
  exam_id?: number;
  area: FuvestExamArea | string;
  question_number: number;
  subitem?: 'a' | 'b' | 'c' | string | null;
  points: number | null;
  max_points: number;
  self_assessed: number;
  my_answer?: string | null;
  expected_answer?: string | null;
  discount_reason?: string | null;
  notes?: string | null;
  created_at?: number;
  updated_at?: number;
}

export interface ExamFile {
  id: number;
  exam_id: number;
  kind: 'prova' | 'gabarito' | 'grade_resposta' | 'resolucao' | 'comentarios_banca' | 'caderno';
  path: string;
  original_name: string;
  mime: string;
  size: number;
  created_at: number;
}

export interface ExamSplit {
  id: number;
  exam_id: number;
  label: string;
  at_sec: number;
}

export interface Exam {
  id: number;
  session_id: number;
  session_name?: string;
  session_kind?: 'custom' | 'enem_past' | 'unirv_past' | 'ufg_past' | 'fuvest_past' | 'custom_exams' | 'custom_past';
  exam_board?: ExamBoard;
  custom_template_id?: number | null;
  custom_template_version?: number | null;
  custom_snapshot_json?: string | null;
  custom_phase_key?: string | null;
  custom_official_stage?: 'prelim' | 'final' | string | null;
  custom_prelim_answers_json?: string | null;
  custom_score_json?: string | null;
  custom_goal_json?: string | null;
  exam_edition?: string | null;
  shift_kind?: UfgShift | string | null;
  foreign_language?: ForeignLanguageChoice | string | null;
  unirv_model?: UniRvModel;
  fuvest_phase?: FuvestPhase | null;
  fuvest_format?: FuvestFormat | null;
  fuvest_booklet?: string | null;
  fuvest_day2_type?: FuvestDay2Type | null;
  fuvest_career?: string | null;
  fuvest_is_simulado?: number;
  discursive_items?: ExamDiscursiveItem[];
  name: string;
  date: string;
  status: 'scheduled' | 'in_progress' | 'done';
  color: string;
  split_mode: 'day' | 'area';
  enem_year: number | null;
  enem_day: number | null;
  application_type: string | null;
  delivery_mode: ExamDeliveryMode;
  booklet_color: EnemBookletColor | string | null;
  notes: string | null;
  duration_sec: number;
  target_duration_sec?: number | null;
  essay_duration_sec?: number | null;
  predicted_score?: number | null;
  predicted_percent?: number | null;
  perceived_fatigue?: number | null;
  calibration_note?: string | null;
  essay_id: number | null;
  essay_total?: number | null;
  essay_max_score?: number | null;
  essay?: Essay | null;
  blocks?: ExamBlock[];
  files?: ExamFile[];
  splits?: ExamSplit[];
  official_answers?: Record<string, { official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null; is_annulled: boolean }> | null;
  total_correct?: number;
  total_questions?: number;
  total_annulled?: number;
  effective_questions?: number;
  percent?: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface EnemYearSummary {
  year: number;
  edition_key?: string;
  application_type?: string;
  color: string;
  day1: Exam | null;
  day2: Exam | null;
  status: 'not_done' | 'partial' | 'complete';
  media_sem_redacao: number | null;
  media_com_redacao: number | null;
  partial: boolean;
  essay_total: number | null;
  tri_by_area: Partial<Record<ExamArea, number | null>>;
  day1_correct?: number;
  day1_questions?: number;
  day2_correct?: number;
  day2_questions?: number;
  total_correct?: number;
  total_questions?: number;
  total_annulled?: number;
  accuracy_percent?: number | null;
}

export interface UniRvPastEdition {
  edition: string;
  color: string;
  exam: Exam | null;
  status: 'not_done' | 'partial' | 'complete';
  total_correct: number;
  total_questions: number;
  total_annulled: number;
  accuracy_percent: number | null;
  essay_total: number | null;
}

export interface UfgPastEdition {
  edition: string;
  color: string;
  matutino: Exam | null;
  vespertino: Exam | null;
  status: 'not_done' | 'partial' | 'complete';
  total_correct: number;
  total_questions: number;
  total_annulled: number;
  accuracy_percent: number | null;
  essay_total: number | null;
}

export interface FuvestPastEdition {
  edition: string;
  color: string;
  fase1: Exam | null;
  fase2_dia1: Exam | null;
  fase2_dia2: Exam | null;
  competencias: Exam | null;
  status: 'not_done' | 'partial' | 'complete';
  fase1_correct: number;
  fase1_questions: number;
  fase1_percent: number | null;
  d1_questions_score: number | null;
  d1_essay_score: number | null;
  d1_total: number | null;
  d2_raw_points: number | null;
  d2_max_points: number | null;
  d2_total: number | null;
  ce_score: number | null;
  nota_final_estimada: number | null;
  eliminations: string[];
}

export type ErrorTriageStatus = 'pending' | 'triaged' | 'actionable' | 'resolved';

export interface ErrorFile {
  id: number;
  error_id: number;
  path: string;
  original_name: string;
  mime: string;
  size: number;
  created_at: number;
}

export interface ErrorNote {
  id: number;
  origin: string;
  exam_id: number | null;
  exam_name?: string | null;
  exam_date?: string | null;
  exam_board?: ExamBoard | null;
  session_kind?: string | null;
  board?: ExamBoard;
  area: ExamArea;
  subject_id: number | null;
  subject_name?: string;
  topic: string;
  question_number?: number | null;
  syllabus_key?: string | null;
  custom_template_id?: number | null;
  custom_section_id?: string | null;
  custom_topic_id?: string | null;
  reason: 'desatencao' | 'lacuna' | 'tempo' | 'interpretacao';
  sub_reason?: string | null;
  redo_result?: 'acertei_sozinho' | 'acertei_com_dica' | 'nao_consegui' | null;
  correction_id?: number | null;
  mentor_level?: number | null;
  why_wrong?: string | null;
  key_insight?: string | null;
  question_note: string | null;
  action_plan?: string | null;
  resolution: string | null;
  error_date?: string | null;
  resolved?: number;
  triage_status?: ErrorTriageStatus;
  is_careless_easy?: number;
  solve_time_sec?: number | null;
  files?: ErrorFile[];
  reviewed: number;
  next_review_date: string | null;
  review_interval_days: number;
  ease_factor?: number;
  repetitions?: number;
  lapses?: number;
  last_reviewed_at?: number | null;
  question_id?: number | null;
  question_difficulty?: QuestionDifficulty | null;
  question_difficulty_score?: number | null;
  pedagogical_label?: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}


export interface LibraryItem {
  id: number;
  title: string;
  subject_id: number | null;
  subject_name?: string;
  subject_color?: string;
  kind: 'pdf' | 'resumo' | 'link' | 'nota';
  url_or_path: string | null;
  content: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface BackupManifest {
  version: string;
  schema_version: number;
  created_at: number;
  kind: 'manual' | 'auto' | 'smart' | 'pre_action';
  last_action: string | null;
  recent_actions: Array<{ ts: number; entity: string; action: string; summary: string }>;
  counts: Record<string, number>;
  period: { first_record_at: number | null; last_record_at: number | null };
  includes_uploads: boolean;
}

export interface BackupRecord {
  id: number;
  filename: string;
  kind: 'manual' | 'auto' | 'smart' | 'pre_action';
  size: number;
  sha256: string;
  manifest: BackupManifest;
  created_at: number;
}

export interface BackupStatus {
  daysSinceLast: number | null;
  lastBackupAt: number | null;
  changesSince: number;
  level: 'ok' | 'warning' | 'overdue';
  reason: 'weekly' | 'volume' | 'never' | 'ok';
  backupDir: string;
  defaultBackupDir?: string;
  backupSubpath?: string;
  localFolderName?: string | null;
  localSubpath?: string;
  autoDownloadLocal?: boolean;
  frequencyDays: number;
  volumeThreshold: number;
}

export interface ActivityLog {
  id: number;
  ts: number;
  entity: string;
  entity_id: number | null;
  action: string;
  summary: string;
}

export interface StudyCheckin {
  date: string;
  sleep_hours: number | null;
  sleep_quality: number | null; // 1..5
  energy_level: number | null; // 1..5
  fatigue_level: number | null; // 1..5
  bedtime: string | null; // HH:MM
  wake_time: string | null; // HH:MM
  caffeine_late: number; // 0 | 1
  notes: string | null;
  created_at: number;
  updated_at: number;
}

export type YieldLoadZone = 'rest' | 'light' | 'balanced' | 'heavy' | 'overload';
export type YieldSleepStatus = 'deprived' | 'short' | 'rested' | 'unknown';

export interface YieldDayPoint {
  date: string;
  label: string;
  weekdayShort: string;
  studyHours: number;
  prevDayHours: number;
  prev2DayHours: number;
  loadZone: YieldLoadZone;
  lateNightStudy: boolean;
  lateNightMin: number;
  latestEndClock: string | null;
  earlyStart: boolean;
  firstStartClock: string | null;
  lateNightThenEarly: boolean;
  overnightGapHours: number | null;
  effectiveSleepHours: number | null;
  sleepSource: 'checkin' | 'inferred' | 'none';
  sleepStatus: YieldSleepStatus;
  energyLevel: number | null;
  fatigueLevel: number | null;
  sleepQuality: number | null;
  caffeineLate: boolean;
  readinessScore: number;
  fatigueRiskScore: number;
  tasksTotal: number;
  tasksDone: number;
  taskCompletionPct: number | null;
  errorsCount: number;
  distractionErrorsCount: number;
  dayOff: boolean;
  examPercent: number | null;
  examTri: number | null;
  examName: string | null;
  essayTotal: number | null;
  essayTheme: string | null;
}

export interface YieldExamCorrelation {
  id: number;
  kind: 'exam' | 'essay';
  title: string;
  date: string;
  weekdayShort: string;
  scorePercent: number | null;
  triScore: number | null;
  essayTotal: number | null;
  minPerQuestion: number | null;
  prevDayHours: number;
  prev2DayHours: number;
  loadZone: YieldLoadZone;
  loadZoneLabel: string;
  effectiveSleepHours: number | null;
  sleepSource: 'checkin' | 'inferred' | 'none';
  sleepStatus: YieldSleepStatus;
  hadLateNightBefore: boolean;
  lateNightThenEarly: boolean;
  readinessScore: number;
  verdictTag: 'ideal' | 'overload' | 'sleep_deprived' | 'rest_boost' | 'neutral';
  verdictLabel: string;
  explanation: string;
}

export interface YieldZoneStat {
  zone: YieldLoadZone;
  label: string;
  rangeHint: string;
  examsCount: number;
  essaysCount: number;
  avgExamPercent: number | null;
  avgTri: number | null;
  avgEssayTotal: number | null;
  avgMinPerQuestion: number | null;
}

export interface YieldSleepBucketStat {
  status: Exclude<YieldSleepStatus, 'unknown'>;
  label: string;
  description: string;
  daysCount: number;
  examsCount: number;
  essaysCount: number;
  avgExamPercent: number | null;
  avgTri: number | null;
  avgEssayTotal: number | null;
  avgStudyHours: number;
  taskCompletionPct: number | null;
  distractionErrorPct: number | null;
}

export interface YieldLateNightEpisode {
  date: string;
  prevDate: string;
  weekdayPair: string;
  latestEndClock: string;
  nextStartClock: string | null;
  overnightGapHours: number | null;
  lateNightMin: number;
  nextDayStudyHours: number;
  nextDayExamName: string | null;
  nextDayExamPercent: number | null;
  nextDayEssayTotal: number | null;
  nextDayTaskPct: number | null;
}

export interface YieldPanoramaCard {
  id: string;
  kind: 'warning' | 'positive' | 'insight';
  badge: string;
  title: string;
  summary: string;
  metricLeft?: string;
  metricRight?: string;
}

export interface YieldPayload {
  meta: {
    todayIso: string;
    range: string;
    from: string;
    to: string;
    spanDays: number;
  };
  kpis: {
    avgReadiness: number;
    latestReadiness: number;
    sleepImpactDeltaPct: number | null;
    overloadImpactDeltaPct: number | null;
    optimalZoneLabel: string | null;
    optimalZoneAvgPct: number | null;
    lateNightDaysCount: number;
    lateNightThenEarlyCount: number;
    avgSleepHours: number | null;
    checkinsCount: number;
    examsAnalyzed: number;
    essaysAnalyzed: number;
  };
  panoramas: YieldPanoramaCard[];
  byPrevDayZone: YieldZoneStat[];
  sleepImpact: YieldSleepBucketStat[];
  lateNightEpisodes: YieldLateNightEpisode[];
  examCorrelations: YieldExamCorrelation[];
  trajectory: YieldDayPoint[];
  checkins: StudyCheckin[];
  scheduleSummary?: YieldScheduleSummary;
  settings?: { ignoreLeisureNightReading: boolean };
}

export interface YieldScheduleSummary {
  hasSchedule: boolean;
  plannedWeeklyHours: number;
  heaviestWeekdayLabel: string | null;
  heaviestWeekdayHours: number;
  entriesCount: number;
  doneCount: number;
  partialCount: number;
  missedCount: number;
  adherencePct: number | null;
  avgFeedbackFocus: number | null;
  avgFeedbackFatigue: number | null;
  overloadDaysCount: number;
}

export type MilestoneTier =
  | 'bronze'
  | 'ambar'
  | 'cobalto'
  | 'violeta'
  | 'esmeralda'
  | 'ouro'
  | 'safira'
  | 'rubi'
  | 'diamante'
  | 'solar';

export interface MilestoneDefinition {
  id: string;
  order: number;
  hoursThreshold: number;
  secondsThreshold: number;
  title: string;
  badgeName: string;
  description: string;
  tier: MilestoneTier;
  colorHex: string;
  accentSoftRgba: string;
  unlockTitle: string;
  unlockDescription: string;
  unlockKey: string;
}

export interface MilestoneStatus extends MilestoneDefinition {
  unlocked: boolean;
  equipped: boolean;
  progressPct: number;
  remainingSec: number;
}

export interface MilestoneSubjectContribution {
  subjectId: number;
  name: string;
  color: string;
  area: ExamArea | string;
  seconds: number;
  hours: number;
  sharePct: number;
}

export interface MilestoneSummaryPayload {
  totalStudySec: number;
  totalStudyHours: number;
  subjectsTrackedCount: number;
  recentDailyAvgSec: number;
  unlockedCount: number;
  totalCount: number;
  unlockedIds: string[];
  newlyUnlockedIds: string[];
  equippedMilestoneId: string | null;
  highestUnlocked: MilestoneStatus | null;
  equippedMilestone: MilestoneStatus | null;
  nextMilestone: MilestoneStatus | null;
  progressToNextPct: number;
  remainingSecToNext: number;
  estimatedDaysToNext: number | null;
  milestones: MilestoneStatus[];
  subjectContributions: MilestoneSubjectContribution[];
}

export type GamificationCategory =
  | 'study'
  | 'reading'
  | 'essays'
  | 'exams'
  | 'memory'
  | 'discipline';

export type AchievementRarity = 'comum' | 'raro' | 'epico' | 'lendario';

export interface GamificationPillar {
  category: GamificationCategory;
  label: string;
  route: string;
  xpEarned: number;
  masteryScore: number; // 0..100
  highlightMetric: string;
}

export interface GamificationAchievement {
  id: string;
  category: GamificationCategory;
  categoryLabel: string;
  title: string;
  description: string;
  rarity: AchievementRarity;
  xpReward: number;
  current: number;
  target: number;
  unitLabel: string;
  progressPct: number;
  unlocked: boolean;
}

export interface GamificationQuest {
  id: string;
  period: 'daily' | 'weekly';
  category: GamificationCategory;
  title: string;
  description: string;
  xpReward: number;
  current: number;
  target: number;
  unitLabel: string;
  progressPct: number;
  completed: boolean;
  route: string;
}

export interface GamificationSummary {
  totalXp: number;
  actionXp: number;
  achievementXp: number;
  questXp: number;
  todayXp: number;
  weekXp: number;
  level: number;
  rankTitle: string;
  currentLevelXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpNeededForLevel: number;
  levelProgressPct: number;
  unlockedAchievementsCount: number;
  totalAchievementsCount: number;
  completedDailyQuestsCount: number;
  totalDailyQuestsCount: number;
  completedWeeklyQuestsCount: number;
  totalWeeklyQuestsCount: number;
  streakDays: number;
  streakMultiplier: number;
  streakTierLabel: string;
  streakBonusXp: number;
  readingStreakDays: number;
  pillars: GamificationPillar[];
  achievements: GamificationAchievement[];
  quests: GamificationQuest[];
}

export type StreakMultiplierTierId = 'base' | 'spark' | 'steady' | 'flame' | 'sacred' | 'legend';

export interface StreakMultiplierTier {
  id: StreakMultiplierTierId;
  minDays: number;
  multiplier: number;
  multiplierLabel: string;
  label: string;
  studiconEffectName: string;
  studiconBoostLevel: 0 | 1 | 2 | 3 | 4 | 5;
  colorHex: string;
  description: string;
}

export interface StreakMultiplierTierStatus extends StreakMultiplierTier {
  unlocked: boolean;
  active: boolean;
}

export interface StudyStreakDayEntry {
  date: string;
  weekdayShort: string;
  dayNumber: string;
  studySec: number;
  studyMinutes: number;
  qualified: boolean;
  isDayOff: boolean;
  isToday: boolean;
  progressPct: number;
}

export interface StudyStreakSummary {
  currentStreak: number;
  bestStreak: number;
  minStreakMinutes: number;
  todayStudySec: number;
  todayStudyMinutes: number;
  todayQualified: boolean;
  todayIsDayOff: boolean;
  remainingMinutesToday: number;
  streakAtRisk: boolean;
  currentTier: StreakMultiplierTier;
  nextTier: StreakMultiplierTier | null;
  daysToNextTier: number;
  progressToNextTierPct: number;
  tiers: StreakMultiplierTierStatus[];
  recentDays: StudyStreakDayEntry[];
  activeDaysLast14: number;
}

export type SyllabusMastery = 'nao_visto' | 'revisar' | 'em_andamento' | 'dominado';

export interface SyllabusProgressRecord {
  topic_key: string;
  exam_board: ExamBoard;
  seen: number;
  mastery: SyllabusMastery;
  starred: number | null;
  notes: string | null;
  updated_at: number;
}

export type PracticeSource = 'lista' | 'livro' | 'plataforma' | 'outro';

export interface PracticeLog {
  id: number;
  date: string;
  syllabus_key: string | null;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  topic_title?: string | null;
  area: string | null;
  board: ExamBoard | string | null;
  source: PracticeSource;
  source_label: string | null;
  total: number;
  correct: number;
  blank: number;
  time_sec: number | null;
  perceived_difficulty: number | null;
  note: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
  errors_created?: number;
  review_action?: 'created' | 'logged' | null;
  review_next_date?: string | null;
}

export interface PracticeSummary {
  totalQuestions: number;
  totalCorrect: number;
  totalBlank: number;
  accuracyPct: number | null;
  totalTimeSec: number;
  entriesCount: number;
  bySource: Array<{ source: PracticeSource; entries: number; total: number; correct: number; accuracyPct: number | null }>;
  dailySeries: Array<{ date: string; total: number; correct: number; accuracyPct: number | null }>;
}

export type MasteryMode = 'automatico' | 'manual';
export type MasteryStatus = 'nao_visto' | 'iniciado' | 'em_progresso' | 'dominado' | 'esfriando';
export type MasteryConfidence = 'insuficiente' | 'baixa' | 'media' | 'alta';

export interface TopicMasteryNextStep {
  action: 'review_errors' | 'practice_questions' | 'study_timer' | 'maintain';
  label: string;
  reason: string;
}

export interface TopicMasteryResult {
  topicKey: string;
  mode: MasteryMode;
  status: MasteryStatus;
  score: number;
  bayesianAccuracyPct: number | null;
  rawAccuracyPct: number | null;
  confidence: MasteryConfidence;
  retrievability: number;
  isCooling: boolean;
  daysSinceLastPractice: number | null;
  lastActivityDate: string | null;
  totalQuestions: number;
  totalCorrect: number;
  totalStudySec: number;
  unresolvedErrors: number;
  resolvedErrors: number;
  manualMastery: SyllabusMastery;
  reasons: string[];
  suggestedNextStep: TopicMasteryNextStep;
}

export interface SyllabusMasteryPayload {
  masteryMode: MasteryMode;
  todayIso: string;
  topics: TopicMasteryResult[];
  coolingTopics: Array<
    TopicMasteryResult & {
      title: string;
      board: ExamBoard;
      discipline: string;
      macroTopic: string;
      percent: number;
      incidenceLabel: string;
    }
  >;
}

export interface TopicDetailPayload {
  topic: {
    key: string;
    board: ExamBoard;
    area: ExamArea | 'RED';
    discipline: string;
    disciplineId: string;
    macroTopic: string;
    macroPercent?: number;
    title: string;
    percent: number | null;
    incidenceLabel: string;
    description: string;
    recommendedOrder: number;
    defaultStarred: boolean;
    priorityTag?: string;
    questionHint?: string;
  };
  progress: SyllabusProgressRecord | null;
  mastery: TopicMasteryResult;
  practiceSummary: PracticeSummary;
  practiceLogs: PracticeLog[];
  studySessions: StudySession[];
  errors: ErrorNote[];
  upcomingReviews: Array<{
    kind: 'error' | 'flashcard';
    id: number;
    label: string;
    dueDate: string;
    intervalDays: number;
  }>;
  flashcards: Flashcard[];
  questions?: ExamQuestion[];
  suggestedNextStep: TopicMasteryNextStep;
}

export type SrsRating = 1 | 2 | 3 | 4;

export interface FlashcardDeck {
  id: number;
  title: string;
  description: string | null;
  area: string | null;
  board: string | null;
  syllabus_key: string | null;
  topic_title?: string | null;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  color: string;
  total_cards: number;
  due_cards: number;
  new_cards: number;
  mastered_cards: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface Flashcard {
  id: number;
  deck_id: number;
  deck_title?: string | null;
  deck_color?: string | null;
  front: string;
  back: string;
  syllabus_key: string | null;
  topic_title?: string | null;
  source_error_id: number | null;
  source_highlight_id: number | null;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  lapses: number;
  next_review_date: string | null;
  last_reviewed_at: number | null;
  suspended: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface UnifiedReviewItem {
  kind: 'flashcard' | 'error' | 'repertoire';
  id: number;
  title: string;
  prompt: string;
  answer: string;
  secondaryNote?: string | null;
  badge: string;
  color: string;
  deckId?: number | null;
  deckTitle?: string | null;
  area?: string | null;
  board?: string | null;
  syllabusKey?: string | null;
  dueDate: string | null;
  overdueDays: number;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  previews: Record<SrsRating, { intervalDays: number; nextReviewDate: string; label: string }>;
  difficulty?: QuestionDifficulty | null;
  difficultyScore?: number | null;
  pedagogicalLabel?: string | null;
}

export interface ReviewsQueuePayload {
  todayIso: string;
  summary: {
    totalDue: number;
    flashcardsDue: number;
    errorsDue: number;
    repertoiresDue: number;
    upcomingCount: number;
    reviewedTodayCount: number;
    retentionPct7d: number | null;
    totalFlashcards: number;
    masteredFlashcards: number;
  };
  items: UnifiedReviewItem[];
  upcoming: Array<{
    kind: 'flashcard' | 'error' | 'repertoire';
    id: number;
    title: string;
    badge: string;
    dueDate: string;
    intervalDays: number;
    repetitions: number;
  }>;
}

export interface ReviewsStatsPayload {
  todayIso: string;
  reviewedToday: number;
  retentionPct7d: number | null;
  retentionPct30d: number | null;
  totalReviews7d: number;
  totalReviews30d: number;
  maturity: {
    newCards: number;
    learning: number;
    mature: number;
    suspended: number;
  };
  dailySeries: Array<{
    date: string;
    label: string;
    total: number;
    flashcards: number;
    repertoires: number;
    passed: number;
  }>;
}

export interface PendingExamErrorItem {
  exam_id: number;
  exam_name: string;
  exam_date: string;
  exam_board: ExamBoard;
  session_kind: string;
  area: ExamArea;
  question_number: number;
  item_label?: string;
  choice?: string;
}

export interface DashboardGreetingContext {
  todayStudyMinutes: number;
  streakAtRisk: boolean;
  remainingMinutesToday: number;
  nextTierLabel: string | null;
  daysToNextTier: number;
  essaysAvgFormatted: string | null;
  essaysGradedCount: number;
  weakestCompetency: { code: string; avg: number } | null;
  strongestCompetency: { code: string; avg: number } | null;
  examsAvgPct: number | null;
  lastExam: { correct: number; total: number } | null;
  peakHour: number | null;
}

export interface SearchResult {
  subjects: Array<{ id: number; name: string; color: string; area: string; snippet?: string | null }>;
  essays: Array<{
    id: number;
    theme: string;
    essay_title?: string | null;
    exam_board?: string | null;
    max_score?: number | null;
    total: number | null;
    done_date: string;
    status?: string;
    grader_name?: string | null;
    snippet?: string | null;
  }>;
  exams: Array<{
    id: number;
    session_id?: number;
    name: string;
    date: string;
    status?: string;
    exam_board?: string | null;
    shift_kind?: string | null;
    exam_edition?: string | null;
    enem_year: number | null;
    enem_day: number | null;
    snippet?: string | null;
  }>;
  exam_sessions: Array<{ id: number; name: string; color: string; kind: string; snippet?: string | null }>;
  custom_templates?: Array<{
    id: number;
    name: string;
    board_name?: string | null;
    institution?: string | null;
    color: string;
    icon: string;
    total_questions: number;
  }>;
  tasks: Array<{
    id: number;
    subject_id?: number;
    title: string;
    date: string;
    start_time?: string | null;
    done: number;
    subject_name?: string | null;
    subject_color?: string | null;
    snippet?: string | null;
  }>;
  events: Array<{
    id: number;
    title: string;
    start_date: string;
    end_date?: string;
    start_time?: string | null;
    category: string;
    color: string;
    snippet?: string | null;
  }>;
  ddays: Array<{ id: number; title: string; date: string; color: string; pinned: number }>;
  graders: Array<{ id: number; name: string; type: string; color: string; notes?: string | null; snippet?: string | null }>;
  books: Array<{
    id: number;
    title: string;
    subtitle?: string | null;
    author: string | null;
    subject_id?: number;
    status?: string;
    current_page?: number;
    total_pages?: number;
    snippet?: string | null;
  }>;
  highlights: Array<{
    id: number;
    book_id: number;
    page: number | null;
    chapter?: string | null;
    quote: string;
    book_title?: string;
    snippet?: string | null;
  }>;
  repertoires: Array<{
    id: number;
    title: string;
    author_source?: string | null;
    category: string;
    axis_id: number;
    axis_name?: string;
    snippet?: string | null;
  }>;
  axes: Array<{
    id: number;
    name: string;
    color: string;
    matched_topic?: string | null;
    snippet?: string | null;
  }>;
  errors: Array<{
    id: number;
    topic: string;
    area: string;
    origin: string;
    board?: string | null;
    snippet?: string | null;
  }>;
  library: Array<{ id: number; title: string; kind: string; url_or_path?: string | null; snippet?: string | null }>;
  checkins: Array<{
    date: string;
    sleep_hours?: number | null;
    energy_level?: number | null;
    notes?: string | null;
    snippet?: string | null;
  }>;
  study_sessions: Array<{
    id: number;
    subject_id: number;
    subject_name?: string | null;
    subject_color?: string | null;
    study_day: string;
    duration_sec: number;
    note: string;
  }>;
  day_offs: Array<{ date: string; note: string | null }>;
  exam_questions: Array<{
    id: number;
    exam_id: number | null;
    exam_name?: string | null;
    practice_file_id: number | null;
    practice_file_title?: string | null;
    question_number: number | null;
    area: string | null;
    syllabus_key: string | null;
    topic_title?: string | null;
    difficulty: QuestionDifficulty;
    difficulty_score: number;
    statement: string;
    is_correct: number | null;
    snippet?: string | null;
  }>;
}

export type WeekdayShortKey = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom';

export type PlanBlockKind = 'topic' | 'review' | 'practice' | 'essay' | 'exam';
export type PlanBlockStatus = 'pending' | 'done' | 'skipped';

export interface StudyPlanConfig {
  id: number;
  board: ExamBoard;
  target_course: string;
  target_score: number;
  weekly_hours_target: number;
  weight_lc: number;
  weight_ch: number;
  weight_cn: number;
  weight_mt: number;
  weight_red: number;
  available_days: WeekdayShortKey[];
  updated_at: number;
}

export interface StudyPlanBlock {
  id: number;
  plan_date: string;
  week_start: string;
  kind: PlanBlockKind;
  title: string;
  area: string | null;
  board: string | null;
  syllabus_key: string | null;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  topic_title?: string | null;
  duration_min: number;
  priority_score: number;
  reason: string | null;
  status: PlanBlockStatus;
  completed_at: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface TopicPriorityItem {
  topicKey: string;
  title: string;
  board: ExamBoard;
  area: string;
  discipline: string;
  macroTopic: string;
  percent: number;
  incidenceLabel: string;
  masteryScore: number;
  masteryStatus: MasteryStatus;
  isCooling: boolean;
  unresolvedErrors: number;
  priorityScore: number;
  reason: string;
}

export interface CutScoreDataPoint {
  date: string;
  label: string;
  score: number;
}

export interface CutScoreProjection {
  status: 'insufficient_data' | 'on_track' | 'close' | 'at_risk';
  board: ExamBoard;
  targetScore: number;
  currentScore: number | null;
  projectedScore: number | null;
  margin: number | null;
  weeklyRate: number | null;
  gapToTarget: number | null;
  pointsCount: number;
  minRequiredPoints: number;
  targetExamDate: string | null;
  message: string;
  series: CutScoreDataPoint[];
}

export interface PlannerOverviewPayload {
  todayIso: string;
  weekStart: string;
  weekEnd: string;
  config: StudyPlanConfig;
  blocks: StudyPlanBlock[];
  topPriorities: TopicPriorityItem[];
  projection: CutScoreProjection;
  nearestDday: { id: number; title: string; date: string; daysRemaining: number; color: string } | null;
  dueReviewsCount: number;
  dueReviewsBreakdown?: {
    flashcardsDue: number;
    errorsDue: number;
    repertoiresDue: number;
    contentReviewsDue?: number;
  };
  weekCompliance: {
    totalBlocks: number;
    doneBlocks: number;
    pendingBlocks: number;
    plannedMinutes: number;
    completedMinutes: number;
    compliancePct: number;
  };
}

export interface ExamPaceSegment {
  label: string;
  atSec: number;
  deltaSec: number;
  estimatedQuestions: number;
  secPerQuestion: number | null;
  targetSecPerQuestion: number;
  status: 'rapido' | 'ideal' | 'lento';
}

export interface ExamFatiguePoint {
  examId: number;
  name: string;
  date: string;
  board: ExamBoard;
  durationSec: number;
  firstHalfPct: number | null;
  secondHalfPct: number | null;
  dropPct: number | null;
  paceSlowdownPct: number | null;
  perceivedFatigue: number | null;
  carelessCount: number;
}

export interface ExamCalibrationPoint {
  examId: number;
  name: string;
  date: string;
  board: ExamBoard;
  predictedPercent: number | null;
  actualPercent: number | null;
  percentError: number | null;
  predictedScore: number | null;
  actualScore: number | null;
  scoreError: number | null;
}

export interface ExamDiagnosticsPayload {
  status: 'ok' | 'insufficient_data';
  doneExamsCount: number;
  fatigue: {
    avgDropPct: number | null;
    fatigueDetected: boolean;
    lateErrorRateHint: string | null;
    items: ExamFatiguePoint[];
  };
  pace: {
    examsWithSplitsCount: number;
    avgSecPerQuestion: number | null;
    bottleneckArea: string | null;
    latestSplits: Array<{
      examId: number;
      name: string;
      date: string;
      board: ExamBoard;
      totalDurationSec: number;
      segments: ExamPaceSegment[];
    }>;
  };
  calibration: {
    count: number;
    maePercent: number | null;
    biasPercent: number | null;
    biasLabel: 'otimista' | 'pessimista' | 'calibrado' | 'sem_dados';
    maeScore: number | null;
    points: ExamCalibrationPoint[];
  };
}

export type BuiltinWeeklyBlockType =
  | 'study'
  | 'front'
  | 'exam'
  | 'exam_correction'
  | 'essay'
  | 'review'
  | 'reading'
  | 'other';

export type WeeklyBlockType = BuiltinWeeklyBlockType | (string & {});

export interface WeeklyCustomBlockType {
  key: string;
  label: string;
  shortLabel: string;
  defaultColor: string;
  description?: string;
}

export interface WeeklyTimeSlotRow {
  id: string;
  start_time: string; // HH:MM
  end_time: string; // HH:MM
}

export type WeeklyEntryStatus = 'pending' | 'done' | 'partial' | 'missed';

export type WeeklyBlockPriority = 'low' | 'normal' | 'high';

export interface WeeklyScheduleTemplate {
  id: number;
  title: string;
  block_type: WeeklyBlockType;
  day_of_week: number; // 1=Seg .. 7=Dom
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  front_id?: number | null;
  front_code?: string | null;
  front_name?: string | null;
  syllabus_key: string | null;
  color: string;
  notes: string | null;
  priority: WeeklyBlockPriority;
  active: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface WeeklyScheduleEntry {
  id: number;
  week_start: string; // YYYY-MM-DD (Monday)
  entry_date: string; // YYYY-MM-DD
  template_id: number | null;
  day_of_week: number; // 1=Seg .. 7=Dom
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  title: string;
  block_type: WeeklyBlockType;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  front_id?: number | null;
  front_code?: string | null;
  front_name?: string | null;
  syllabus_key: string | null;
  color: string;
  notes: string | null;
  priority: WeeklyBlockPriority;
  status: WeeklyEntryStatus;
  rescheduled_from_id: number | null;
  rescheduled_from_day: number | null;
  rescheduled_to_entry_id: number | null;
  feedback_focus: number | null;
  feedback_fatigue: number | null;
  feedback_note: string | null;
  actual_minutes: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface WeeklyScheduleDaySummary {
  dayOfWeek: number;
  date: string;
  label: string;
  shortLabel: string;
  plannedMinutes: number;
  completedMinutes: number;
  missedMinutes: number;
  blocksCount: number;
  doneCount: number;
  missedCount: number;
}

export interface WeeklyScheduleBreakdownItem {
  key: string;
  label: string;
  color: string;
  plannedMinutes: number;
  completedMinutes: number;
  blocksCount: number;
}

export interface WeeklyScheduleSummary {
  totalPlannedMinutes: number;
  totalCompletedMinutes: number;
  totalMissedMinutes: number;
  totalPendingMinutes: number;
  totalBlocks: number;
  doneBlocks: number;
  partialBlocks: number;
  missedBlocks: number;
  pendingBlocks: number;
  rescheduledBlocks: number;
  adherencePct: number | null;
  avgDailyMinutes: number;
  heaviestDay: WeeklyScheduleDaySummary | null;
  lightestActiveDay: WeeklyScheduleDaySummary | null;
  days: WeeklyScheduleDaySummary[];
  byBlockType: WeeklyScheduleBreakdownItem[];
  bySubject: WeeklyScheduleBreakdownItem[];
}

export interface WeeklySchedulePayload {
  weekStart: string;
  weekEnd: string;
  todayIso: string;
  isCurrentWeek: boolean;
  templates: WeeklyScheduleTemplate[];
  entries: WeeklyScheduleEntry[];
  summary: WeeklyScheduleSummary;
  templateSummary: WeeklyScheduleSummary;
  timeSlots: WeeklyTimeSlotRow[];
  customBlockTypes: WeeklyCustomBlockType[];
}

export type WeeklyTempoKind = 'tempo' | 'intervalo';

export interface WeeklyTempoTemplate {
  id: number;
  day_of_week: number; // 1=Seg .. 7=Dom
  position: number;
  kind: WeeklyTempoKind;
  title: string;
  duration_min: number;
  block_type: WeeklyBlockType;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  front_id?: number | null;
  front_code?: string | null;
  front_name?: string | null;
  syllabus_key: string | null;
  color: string;
  notes: string | null;
  priority: WeeklyBlockPriority;
  active: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface WeeklyTempoEntry {
  id: number;
  week_start: string;
  entry_date: string;
  template_id: number | null;
  day_of_week: number; // 1=Seg .. 7=Dom
  position: number;
  kind: WeeklyTempoKind;
  title: string;
  duration_min: number;
  block_type: WeeklyBlockType;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  front_id?: number | null;
  front_code?: string | null;
  front_name?: string | null;
  syllabus_key: string | null;
  color: string;
  notes: string | null;
  priority: WeeklyBlockPriority;
  status: WeeklyEntryStatus;
  rescheduled_from_id: number | null;
  rescheduled_from_day: number | null;
  rescheduled_to_entry_id: number | null;
  feedback_focus: number | null;
  feedback_fatigue: number | null;
  feedback_note: string | null;
  actual_minutes: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface WeeklyTempoDaySummary {
  dayOfWeek: number;
  date: string;
  label: string;
  shortLabel: string;
  temposCount: number;
  breaksCount: number;
  plannedStudyMinutes: number;
  plannedBreakMinutes: number;
  completedStudyMinutes: number;
  missedStudyMinutes: number;
  doneTemposCount: number;
  missedTemposCount: number;
}

export interface WeeklyTempoSummary {
  totalStudyMinutes: number;
  totalBreakMinutes: number;
  totalCompletedMinutes: number;
  totalMissedMinutes: number;
  totalPendingMinutes: number;
  totalTempos: number;
  totalBreaks: number;
  doneTempos: number;
  partialTempos: number;
  missedTempos: number;
  pendingTempos: number;
  rescheduledTempos: number;
  adherencePct: number | null;
  avgDailyStudyMinutes: number;
  days: WeeklyTempoDaySummary[];
  bySubject: WeeklyScheduleBreakdownItem[];
  byBlockType: WeeklyScheduleBreakdownItem[];
}

export interface WeeklyTempoPayload {
  weekStart: string;
  weekEnd: string;
  todayIso: string;
  isCurrentWeek: boolean;
  templates: WeeklyTempoTemplate[];
  entries: WeeklyTempoEntry[];
  summary: WeeklyTempoSummary;
  templateSummary: WeeklyTempoSummary;
  customBlockTypes: WeeklyCustomBlockType[];
}

export interface ExamTimerConfig {
  enemDay1Min: number;
  enemDay2Min: number;
  enemCustomMin: number;
  unirvMin: number;
  ufgMatutinoMin: number;
  ufgVespertinoMin: number;
  ufgCompletoMin: number;
  fuvestFase1Min: number;
  fuvestFase2Min: number;
  customSessionMinutes: Record<string, number>;
}

export type UserRole = 'admin' | 'user';

export interface UserProfilePublic {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  avatar_color: string;
  avatar_url?: string | null;
  bio: string | null;
  needs_setup: boolean;
  has_seen_onboarding?: boolean;
  last_login_at: number | null;
  created_at: number;
  is_demo?: number;
}

export interface AuthSessionInfo {
  id: number;
  user_id: number;
  ip_address: string;
  device_label: string;
  device_type?: 'desktop' | 'mobile';
  user_agent: string | null;
  remember_device: number;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
  is_current?: boolean;
}

export interface AuthAuthenticatedUser extends UserProfilePublic {
  db_key: string;
  last_ip: string | null;
  last_device: string | null;
}

export interface AuthMePayload {
  authenticated: boolean;
  isGhost?: boolean;
  user: AuthAuthenticatedUser | null;
  currentSession: AuthSessionInfo | null;
  clientIp: string;
  clientDevice: string;
}

export interface AuthProfilesPayload {
  profiles: UserProfilePublic[];
  needsAdminSetup?: boolean;
  session: AuthMePayload;
}

export interface AdminUserWorkspaceStats {
  studyHours: number;
  sessionsCount: number;
  examsCount: number;
  essaysCount: number;
  tasksCount: number;
  completedTasksCount?: number;
  questionsTotal?: number;
  errorsCount?: number;
  flashcardsCount?: number;
  reviewsCount?: number;
  avgEssayScore?: number | null;
  lastEssayDate?: string | null;
  lastStudyDay?: string | null;
  lastActivityAt?: number | null;
  recentStudyHours?: number;
  recentSessionsCount?: number;
  recentExamsCount?: number;
  recentEssaysCount?: number;
  recentQuestionsCount?: number;
}

export type AdminStatsPeriod = '7d' | '30d' | 'all';

export interface AdminUserDailyPresencePoint {
  date_iso: string;
  open_count: number;
  site_time_sec: number;
  desktop_time_sec: number;
  mobile_time_sec: number;
}

export interface AdminUserRecord {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  avatar_color: string;
  avatar_url?: string | null;
  bio: string | null;
  db_key: string;
  has_password: boolean;
  has_recoverable_secret: boolean;
  created_at: number;
  updated_at: number;
  last_login_at: number | null;
  last_ip: string | null;
  last_device: string | null;
  access_count?: number;
  desktop_access_count?: number;
  mobile_access_count?: number;
  total_site_time_sec?: number;
  period_open_count?: number;
  period_desktop_open_count?: number;
  period_mobile_open_count?: number;
  period_site_time_sec?: number;
  period_active_days?: number;
  last_seen_at?: number | null;
  last_device_type?: 'desktop' | 'mobile' | null;
  is_online?: boolean;
  online_device_types?: Array<'desktop' | 'mobile'>;
  disabled_at?: number | null;
  disabled_reason?: string | null;
  inactive_days?: number | null;
  daily_presence?: AdminUserDailyPresencePoint[];
  sessions: AuthSessionInfo[];
  stats: AdminUserWorkspaceStats;
  is_demo?: number;
}

export interface AdminOnlineUserItem {
  user_id: number;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  role: UserRole;
  device_types: Array<'desktop' | 'mobile'>;
  devices: Array<{
    device_label: string;
    device_type: 'desktop' | 'mobile';
    last_seen_at: number;
  }>;
  last_seen_at: number;
  total_site_time_sec?: number;
}

export interface AdminTopVisitorItem {
  user_id: number;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  role: UserRole;
  access_count: number;
  desktop_access_count: number;
  mobile_access_count: number;
  open_count?: number;
  desktop_open_count?: number;
  mobile_open_count?: number;
  total_site_time_sec?: number;
  desktop_time_sec?: number;
  mobile_time_sec?: number;
  active_days?: number;
  last_seen_at: number | null;
  last_device_type: 'desktop' | 'mobile' | null;
  is_online: boolean;
}

export interface AdminRecentActivityItem {
  id: string;
  user_id: number;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  kind: 'essay' | 'exam' | 'session' | 'feedback';
  title: string;
  detail: string;
  timestamp: number;
}

export interface AdminAuditLogItem {
  id: number;
  admin_user_id: number | null;
  admin_display_name: string | null;
  target_user_id: number | null;
  target_display_name: string | null;
  action: string;
  details: string | null;
  created_at: number;
}

export interface AdminUsersPayload {
  users: AdminUserRecord[];
  onlineNow?: AdminOnlineUserItem[];
  topVisitors?: AdminTopVisitorItem[];
  recentActivity?: AdminRecentActivityItem[];
  auditLogs?: AdminAuditLogItem[];
  period?: AdminStatsPeriod;
  summary?: {
    activeUsersCount: number;
    disabledUsersCount: number;
    inactive30dCount: number;
    onlineCount: number;
    periodSiteTimeSec: number;
    periodOpenCount: number;
    totalStudyHours: number;
    recentStudyHours: number;
    recentEssaysCount: number;
    recentExamsCount: number;
    recentQuestionsCount: number;
  };
}

export type RankingPeriod = 'today' | 'week' | '30d' | 'month' | 'year' | 'all';

export interface RankingPeriodBucket {
  label: string;
  sec: number;
  essays_count: number;
  from: string;
  to: string;
}

export interface RankingEssayScoreEntry {
  id: number;
  exam_board: ExamBoard;
  max_score: number;
  total: number | null;
  normalized_pct: number | null;
  done_date: string;
  graded_date: string | null;
  status: 'draft' | 'waiting' | 'graded' | 'zero';
  c1: number | null;
  c2: number | null;
  c3: number | null;
  c4: number | null;
  c5: number | null;
  origin: string;
}

export interface RankingBoardSummary {
  board: ExamBoard;
  total_count: number;
  graded_count: number;
  avg_native: number | null;
  best_native: number | null;
  avg_pct: number | null;
  best_pct: number | null;
}

export interface UserRankingEntry {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  avatar_color: string;
  avatar_url?: string | null;
  bio: string | null;
  is_current_user: boolean;

  // Active selected period metrics
  period_study_sec: number;
  prev_period_study_sec: number;
  period_delta_sec: number;
  period_delta_pct: number | null;
  period_sessions_count: number;
  period_active_days: number;
  period_goal_hours: number | null;
  period_goal_pct: number | null;
  period_series: RankingPeriodBucket[];

  // Current week quick reference
  week_study_sec: number;
  prev_week_study_sec: number;
  week_delta_sec: number;
  week_delta_pct: number | null;
  week_sessions_count: number;
  week_active_days: number;
  week_daily_sec: number[];
  week_goal_hours: number;
  week_goal_pct: number;

  month_study_sec: number;
  year_study_sec: number;
  total_study_sec: number;
  total_sessions_count: number;
  current_streak_days: number;
  best_streak_days: number;

  // Period-scoped essays & scores
  period_essays_total: number;
  period_essays_graded_count: number;
  period_essays_waiting_count: number;
  period_essay_avg_enem_score: number | null;
  period_essay_best_enem_score: number | null;
  period_essay_avg_pct: number | null;
  period_essay_best_pct: number | null;
  period_essay_latest_score: RankingEssayScoreEntry | null;
  period_essay_trend_delta: number | null;
  period_essays_by_board: RankingBoardSummary[];
  period_essay_scores: RankingEssayScoreEntry[];

  // All-time essays & scores
  essays_total: number;
  essays_week_count: number;
  essays_month_count: number;
  essays_graded_count: number;
  essays_waiting_count: number;
  essay_avg_enem_score: number | null;
  essay_best_enem_score: number | null;
  essay_avg_pct: number | null;
  essay_best_pct: number | null;
  essay_latest_score: RankingEssayScoreEntry | null;
  essay_trend_delta: number | null;
  essays_by_board: RankingBoardSummary[];
  essay_scores: RankingEssayScoreEntry[];

  // Period-scoped exams & tasks
  period_exams_done_count: number;
  period_exams_avg_pct: number | null;
  period_tasks_done_count: number;
  period_tasks_total_count: number;

  // All-time exams & tasks
  exams_done_count: number;
  exams_avg_pct: number | null;
  tasks_done_count: number;
  tasks_total_count: number;

  // Gamification summary (XP, level, rank, streak multiplier, achievements, pillars)
  gamification_total_xp: number;
  gamification_level: number;
  gamification_rank_title: string;
  gamification_level_progress_pct: number;
  gamification_achievements_unlocked: number;
  gamification_achievements_total: number;
  gamification_quests_completed: number;
  gamification_quests_total: number;
  gamification_streak_multiplier: number;
  gamification_streak_tier_label: string;
  gamification_pillars: Array<{
    category: GamificationCategory;
    label: string;
    masteryScore: number;
    xpEarned: number;
  }>;
}

export interface UsersRankingPayload {
  period: RankingPeriod;
  period_offset: number;
  period_label: string;
  prev_period_label: string | null;
  period_from: string | null;
  period_to: string | null;
  prev_period_from: string | null;
  prev_period_to: string | null;
  week_from: string;
  week_to: string;
  prev_week_from: string;
  prev_week_to: string;
  month_from: string;
  month_to: string;
  year_from: string;
  year_to: string;
  today_iso: string;
  generated_at: number;
  totals: {
    usersCount: number;
    totalPeriodStudySec: number;
    totalPeriodEssaysCount: number;
    totalPeriodGradedEssaysCount: number;
    totalWeekStudySec: number;
    totalMonthStudySec: number;
    totalYearStudySec: number;
    totalEssaysCount: number;
    totalGradedEssaysCount: number;
    totalAllTimeStudySec: number;
  };
  leaders: {
    periodStudyUserId: number | null;
    periodEssaysCountUserId: number | null;
    periodEssayScoreUserId: number | null;
    weekStudyUserId: number | null;
    monthStudyUserId: number | null;
    yearStudyUserId: number | null;
    essaysCountUserId: number | null;
    essayScoreUserId: number | null;
    totalStudyUserId: number | null;
    streakUserId: number | null;
    xpUserId: number | null;
  };
  users: UserRankingEntry[];
}

export interface LiveStudyingEntry {
  user_id: number;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  is_current_user: boolean;
  subject_id: number;
  subject_name: string;
  subject_color: string;
  book_id: number | null;
  book_title: string | null;
  mode: 'stopwatch' | 'pomodoro';
  is_paused: boolean;
  started_at: number;
  paused_total_sec: number;
  paused_at: number | null;
  elapsed_sec: number;
  continuous_sec: number;
  updated_at: number;
}

export interface LiveStudyingPayload {
  active_count: number;
  paused_count: number;
  total_count: number;
  generated_at: number;
  items: LiveStudyingEntry[];
}

export type FeedbackCategory = 'melhoria' | 'novo_recurso' | 'bug' | 'outro';
export type FeedbackStatus = 'novo' | 'em_analise' | 'planejado' | 'implementado' | 'arquivado';
export type FeedbackCommentAuthorRole = 'admin' | 'user';
export type FeedbackNotificationEventType =
  | 'new_feedback'
  | 'admin_comment'
  | 'user_comment'
  | 'status_changed';

export interface FeedbackCommentRecord {
  id: number;
  feedback_id: number;
  author_user_id: number;
  author_username: string;
  author_display_name: string;
  author_avatar_color: string;
  author_avatar_url?: string | null;
  author_role: FeedbackCommentAuthorRole;
  body: string;
  created_at: number;
}

export interface FeedbackNotificationRecord {
  id: number;
  recipient_user_id: number;
  feedback_id: number;
  feedback_title: string;
  feedback_status: FeedbackStatus;
  feedback_category: FeedbackCategory;
  actor_user_id: number | null;
  actor_username: string | null;
  actor_display_name: string | null;
  actor_avatar_color: string | null;
  actor_avatar_url?: string | null;
  actor_role: FeedbackCommentAuthorRole | null;
  event_type: FeedbackNotificationEventType;
  from_status: FeedbackStatus | null;
  to_status: FeedbackStatus | null;
  comment_id: number | null;
  preview_text: string | null;
  read_at: number | null;
  created_at: number;
}

export interface FeedbackNotificationsPayload {
  notifications: FeedbackNotificationRecord[];
  unreadCount: number;
  unreadAdminCount: number;
  unreadUserCount: number;
}

export interface UserFeedbackRecord {
  id: number;
  user_id: number;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  user_role: UserRole;
  category: FeedbackCategory;
  title: string;
  message: string;
  page_context: string | null;
  rating: number | null;
  status: FeedbackStatus;
  admin_reply: string | null;
  comments: FeedbackCommentRecord[];
  unread_notifications_count: number;
  created_at: number;
  updated_at: number;
}

export interface AdminFeedbacksPayload {
  feedbacks: UserFeedbackRecord[];
  summary: {
    total: number;
    newCount: number;
    inAnalysisCount: number;
    plannedCount: number;
    implementedCount: number;
    archivedCount: number;
    unreadNotificationsCount?: number;
  };
}

export type ContentFeeling = 'muito_dificil' | 'dificil' | 'bom' | 'facil' | 'dominado';
export type ContentReviewStatus = 'ativo' | 'pausado' | 'concluido';
export type ContentPerformanceTier = 'critico' | 'consolidacao' | 'bom' | 'alto' | 'gabaritado';

export interface ContentReviewAlgorithmPreview {
  accuracyPct: number;
  wrongQuestions: number;
  performanceTier: ContentPerformanceTier;
  easeFactor: number;
  difficultyScore: number;
  stabilityDays: number;
  intervalDays: number;
  nextReviewDate: string;
  algorithmReason: string;
}

export interface ContentReviewScheduleSuggestion {
  suggestedDate: string;
  dayOfWeek: number;
  dayLabel: string;
  startTime: string;
  endTime: string;
  matchedSubjectDay: boolean;
  reason: string;
}

export interface ContentReviewFile {
  id: number;
  content_review_id: number;
  kind: 'lista' | 'resumo' | 'gabarito';
  path: string;
  original_name: string;
  mime: string;
  size: number;
  external_url: string | null;
  created_at: number;
}

export interface ContentReviewLog {
  id: number;
  content_review_id: number;
  reviewed_date: string;
  reviewed_at: number;
  total_questions: number;
  correct_questions: number;
  wrong_questions: number;
  accuracy_pct: number;
  feeling: ContentFeeling;
  note: string | null;
  ease_before: number;
  ease_after: number;
  stability_before: number;
  stability_after: number;
  interval_before: number;
  interval_after: number;
  next_review_date: string;
  algorithm_reason: string | null;
}

export interface ContentReviewItem {
  id: number;
  title: string;
  subject_id: number | null;
  subject_name: string | null;
  subject_color: string | null;
  syllabus_key: string | null;
  topic_title: string | null;
  topic_discipline: string | null;
  topic_incidence_label: string | null;
  topic_percent: number | null;
  board: string | null;
  area: string | null;
  last_total_questions: number;
  last_correct_questions: number;
  last_wrong_questions: number;
  last_accuracy_pct: number;
  last_feeling: ContentFeeling;
  notes: string | null;
  ease_factor: number;
  difficulty_score: number;
  stability_days: number;
  interval_days: number;
  repetitions: number;
  lapses: number;
  last_reviewed_date: string;
  next_review_date: string;
  sync_schedule: number;
  linked_schedule_entry_id: number | null;
  linked_schedule_date: string | null;
  linked_schedule_time: string | null;
  status: ContentReviewStatus;
  retrievability_pct: number;
  overdue_days: number;
  is_due: boolean;
  is_due_today: boolean;
  is_overdue: boolean;
  last_algorithm_reason: string | null;
  files: ContentReviewFile[];
  logs_count: number;
  recent_logs: ContentReviewLog[];
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface ContentReviewsOverviewPayload {
  todayIso: string;
  summary: {
    totalActive: number;
    dueTodayCount: number;
    overdueCount: number;
    upcoming7dCount: number;
    masteredCount: number;
    avgAccuracyPct: number | null;
    avgRetrievabilityPct: number | null;
    syncedScheduleCount: number;
  };
  dueQueue: ContentReviewItem[];
  items: ContentReviewItem[];
  weekPreview: Array<{
    date: string;
    dayOfWeek: number;
    shortLabel: string;
    label: string;
    isToday: boolean;
    hasScheduleMatchCount: number;
    items: Array<{
      id: number;
      title: string;
      subject_name: string | null;
      subject_color: string | null;
      last_accuracy_pct: number;
      last_feeling: ContentFeeling;
      synced_schedule: boolean;
      is_overdue: boolean;
    }>;
  }>;
  calendarDays: Record<
    string,
    {
      count: number;
      overdueCount: number;
      syncedCount: number;
      items: Array<{
        id: number;
        title: string;
        subject_name: string | null;
        subject_color: string | null;
        last_accuracy_pct: number;
        synced_schedule: boolean;
      }>;
    }
  >;
}

export type AppUpdateCategory = 'recurso' | 'melhoria' | 'correcao' | 'aviso';
export type AppUpdateDisplayMode = 'full' | 'text';

export interface AppUpdateRecord {
  id: number;
  slug: string;
  version_label: string | null;
  title: string;
  summary: string;
  highlights: string[];
  category: AppUpdateCategory;
  display_mode: AppUpdateDisplayMode;
  created_by_user_id: number | null;
  created_by_name: string | null;
  published_at: number;
  created_at: number;
  seen: boolean;
  seen_at: number | null;
}

export type SurveyQuestionType = 'text' | 'single_choice' | 'multi_choice';

export interface AppSurveyOptionStat {
  option: string;
  count: number;
  pct: number;
}

export interface AppSurveyMyResponse {
  selected_options: string[];
  text_answer: string | null;
  dismissed: boolean;
  answered: boolean;
  updated_at: number;
}

export interface AppSurveyAdminResponseItem {
  id: number;
  user_id: number;
  display_name: string;
  username: string;
  avatar_color: string;
  avatar_url?: string | null;
  selected_options: string[];
  text_answer: string | null;
  updated_at: number;
}

export interface AppSurveyRecord {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  question_type: SurveyQuestionType;
  options: string[];
  allow_custom_text: boolean;
  active: boolean;
  created_by_user_id: number | null;
  created_by_name: string | null;
  published_at: number;
  created_at: number;
  updated_at: number;
  myResponse: AppSurveyMyResponse | null;
  totalResponses?: number;
  optionStats?: AppSurveyOptionStat[];
  responses?: AppSurveyAdminResponseItem[];
}

export interface AppUpdatesPayload {
  updates: AppUpdateRecord[];
  unreadUpdates: AppUpdateRecord[];
  latestUnread: AppUpdateRecord | null;
  unreadCount: number;
  surveys: AppSurveyRecord[];
  pendingSurveys: AppSurveyRecord[];
  pendingSurveysCount: number;
}

export type StudyFrontTopicStatus = 'pendente' | 'estudando' | 'revisao' | 'dominado';

export interface StudyFrontTopicItem {
  id: number;
  front_id: number;
  syllabus_key: string | null;
  custom_title: string | null;
  title: string;
  board: ExamBoard | null;
  discipline: string | null;
  macro_topic: string | null;
  incidence_label: string | null;
  percent: number | null;
  status: StudyFrontTopicStatus;
  position: number;
  notes: string | null;
  studied_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface StudyFrontRecord {
  id: number;
  subject_id: number | null;
  subject_name: string | null;
  subject_color: string | null;
  code: string;
  name: string;
  board: ExamBoard | null;
  description: string | null;
  professor: string | null;
  material_name: string | null;
  color: string;
  weekly_goal_minutes: number;
  position: number;
  archived: number;
  topics: StudyFrontTopicItem[];
  topics_count: number;
  completed_topics_count: number;
  studying_topics_count: number;
  progress_pct: number;
  template_minutes_per_week: number;
  scheduled_minutes_this_week: number;
  studied_minutes_total: number;
  questions_done_total: number;
  questions_correct_total: number;
  questions_accuracy_pct: number | null;
  questions_bank_count?: number;
  questions_bank_accuracy_pct?: number | null;
  questions_bank_difficulty?: {
    facil: number;
    media: number;
    dificil: number;
  };
  created_at: number;
  updated_at: number;
}

export interface StudyFrontsOverviewPayload {
  fronts: StudyFrontRecord[];
  summary: {
    totalFronts: number;
    activeFronts: number;
    subjectsWithFrontsCount: number;
    totalTopics: number;
    completedTopics: number;
    avgProgressPct: number;
    weeklyPlannedMinutes: number;
  };
}

export interface StudyFrontSuggestionTopic {
  syllabus_key: string;
  title: string;
  board: ExamBoard;
  discipline: string;
  macro_topic: string;
  incidence_label: string;
  percent: number | null;
}

export interface StudyFrontSuggestionDraft {
  tempId: string;
  code: string;
  name: string;
  description: string;
  color: string;
  board: ExamBoard;
  weekly_goal_minutes: number;
  topics: StudyFrontSuggestionTopic[];
}

export interface StudyFrontSuggestionGroup {
  subject_id: number | null;
  subject_name: string;
  subject_color: string;
  board: ExamBoard;
  front_count: number;
  fronts: StudyFrontSuggestionDraft[];
}

export interface CountdownPresetRecord {
  id: number;
  preset_key: string;
  label: string;
  title: string;
  default_date: string | null;
  color: string;
  pinned_default: number;
  position: number;
  sync_to_users: number;
  created_at: number;
  updated_at: number;
}

// ==================== MENTOR DE CORREÇÃO ====================

export type MentorReason = 'desatencao' | 'lacuna' | 'interpretacao' | 'tempo';
export type MentorRedoResult = 'acertei_sozinho' | 'acertei_com_dica' | 'nao_consegui';
export type MentorActionKind =
  | 'flashcard'
  | 'content_review'
  | 'practice'
  | 'timer'
  | 'rule'
  | 'retest'
  | 'topic'
  | 'manual';

export interface MentorSubReasonItem {
  id: string;
  label: string;
}

export interface MentorAction {
  id: string;
  label: string;
  detail: string;
  estimatedMin: number;
  kind: MentorActionKind;
  suggestedRuleText?: string;
  suggestedMinutes?: number;
  suggestedQuestions?: number;
  targetSyllabusKey?: string | null;
  prerequisiteKey?: string | null;
  prerequisiteTitle?: string | null;
}

export interface MentorDisciplinePlaybook {
  family: string;
  label: string;
  howToCorrect: string;
  whenLacuna: string[];
  whenInterpretacao: string[];
  whenDesatencao: string[];
  activeReviewIdeas: string[];
}

export interface MentorProtocol {
  title: string;
  why: string;
  level: 1 | 2 | 3;
  levelLabel: string;
  recentErrorsCount: number;
  failedRetestsCount: number;
  repeatedSubReasonCount: number;
  reason: MentorReason;
  sub_reason: string | null;
  sub_reason_label: string | null;
  steps: MentorAction[];
  playbook: MentorDisciplinePlaybook;
  trap: string | null;
  prerequisites: Array<{ key: string; title: string; discipline: string }>;
}

export interface MentorPriorityItem {
  key: string | null;
  title: string;
  discipline: string | null;
  board: ExamBoard | null;
  errorCount: number;
  recentErrorCount: number;
  level: 1 | 2 | 3;
  incidenceWeight: number;
  percent: number | null;
  priorityTag: string | null;
  score: number;
}

export interface MentorCorrectionSummary {
  recoverablePointsCount: number;
  recoverableMessage: string;
  totalErrors: number;
  fragileHitsCount: number;
  causeDistribution: Array<{
    reason: MentorReason;
    label: string;
    count: number;
    pct: number;
    color: string;
  }>;
  topPriorities: MentorPriorityItem[];
  newRulesCount: number;
  reinforcedRulesCount: number;
  retestsScheduledCount: number;
  comparisonWithPrevious: {
    previousExamId: number;
    previousExamName: string;
    previousExamDate: string;
    prevDesatencaoPct: number;
    currentDesatencaoPct: number;
    deltaPct: number;
    message: string;
  } | null;
  suggestedGoals: string[];
}

export interface ExamCorrection {
  id: number;
  exam_id: number;
  status: 'in_progress' | 'done';
  current_step: number;
  checklist_json: string | null;
  summary_json: string | null;
  goals_json: string | null;
  checklist?: Record<string, boolean>;
  summary?: MentorCorrectionSummary | null;
  goals?: string[];
  started_at: number;
  finished_at: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface MentorFragileHit {
  id: number;
  exam_id: number | null;
  correction_id: number | null;
  area: ExamArea;
  question_number: number | null;
  item_label: string | null;
  confidence: 'duvida' | 'chute';
  topic: string | null;
  syllabus_key: string | null;
  note: string | null;
  reviewed: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface MentorRetest {
  id: number;
  error_id: number;
  step: 1 | 2 | 3 | number;
  due_date: string;
  status: 'pending' | 'done' | 'skipped';
  result: 'acertei' | 'acertei_com_dificuldade' | 'errei' | null;
  time_sec: number | null;
  note: string | null;
  done_at: number | null;
  created_at: number;
  updated_at: number;
  error_topic?: string;
  error_origin?: string;
  error_area?: ExamArea;
  error_board?: ExamBoard;
  error_reason?: MentorReason;
  error_sub_reason?: string | null;
  error_question_number?: number | null;
  error_syllabus_key?: string | null;
  error_mentor_level?: number | null;
  error_why_wrong?: string | null;
  error_key_insight?: string | null;
  error_resolved?: number;
  error_files?: ErrorFile[];
}

export interface MentorRule {
  id: number;
  text: string;
  reason: MentorReason | null;
  sub_reason: string | null;
  area: ExamArea | null;
  source_error_id: number | null;
  active: number;
  times_reinforced: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface MentorPendingExamCard {
  exam_id: number;
  exam_name: string;
  exam_date: string;
  exam_board: ExamBoard;
  session_kind: string;
  wrong_count: number;
  diagnosed_count: number;
  correction_id: number | null;
  correction_status: 'not_started' | 'in_progress' | 'done';
  current_step: number;
}

export interface MentorOverviewPayload {
  todayIso: string;
  pendingCorrections: MentorPendingExamCard[];
  retestsToday: MentorRetest[];
  retestsOverdue: MentorRetest[];
  retestsUpcoming: MentorRetest[];
  activeRulesCount: number;
  topRule: MentorRule | null;
  unreviewedFragileCount: number;
  globalPriorities: MentorPriorityItem[];
  activeErrorsCount: number;
}

export interface MentorCorrectionCandidateItem {
  key: string;
  kind: 'gabarito' | 'discursive' | 'error_only';
  area: ExamArea;
  question_number: number;
  item_label: string;
  choice?: string;
  points?: number | null;
  max_points?: number | null;
  discount_reason?: string | null;
  error: ErrorNote | null;
}

export interface MentorHitCandidateItem {
  key: string;
  area: ExamArea;
  question_number: number;
  item_label: string;
  choice?: string;
  confidence: 'certeza' | 'duvida' | 'chute';
  fragileHit: MentorFragileHit | null;
}

export interface MentorCorrectionDetailPayload {
  exam: Exam;
  correction: ExamCorrection;
  wrongItems: MentorCorrectionCandidateItem[];
  correctHits: MentorHitCandidateItem[];
  fragileHits: MentorFragileHit[];
  retests: MentorRetest[];
  rulesCreated: MentorRule[];
  totalWrongCount: number;
  diagnosedCount: number;
  estimatedMinutes: number;
}

export interface MentorTopicProtocolPayload {
  topicKey: string;
  protocol: MentorProtocol;
  activeErrors: ErrorNote[];
  pendingRetests: MentorRetest[];
  isPreventive: boolean;
}

export type QuestionStreakDayStatus = 'empty' | 'below' | 'hit' | 'future';

export interface QuestionStreakMonthGoal {
  month: string;
  daily_goal: number;
  created_at?: number;
  updated_at?: number;
}

export interface QuestionStreakDay {
  date: string;
  dayNumber: number;
  weekdayShort: string;
  count: number | null;
  timerCount: number;
  note: string | null;
  goal: number;
  status: QuestionStreakDayStatus;
  isToday: boolean;
  isFuture: boolean;
}

export interface QuestionStreakSummary {
  currentStreak: number;
  bestStreak: number;
  dailyGoal: number;
  hasExplicitGoal: boolean;
  inheritedFromMonth: string | null;
  totalQuestions: number;
  daysHit: number;
  daysBelow: number;
  recordedDaysCount: number;
  daysEligible: number;
  daysInMonth: number;
  targetMonthQuestions: number;
  targetElapsedQuestions: number;
  daysHitRatioPct: number;
  monthlyProgressPct: number;
  dailyAverage: number;
  recordedAverage: number;
  todayQuestions: number;
  todayTimerQuestions: number;
  todayGoal: number;
  todayHit: boolean;
}

export interface QuestionStreakPayload {
  month: string;
  todayIso: string;
  days: QuestionStreakDay[];
  summary: QuestionStreakSummary;
}

// ==================== BANCO DE QUESTÕES (GEMINI AI) ====================

export type QuestionDifficulty = 'facil' | 'media' | 'dificil';
export type QuestionDifficultySource = 'estimada' | 'ia' | 'historico' | 'manual';
export type QuestionTranscriptionStatus = 'pending' | 'ok' | 'needs_review' | 'conferida';
export type QuestionTranscriptionJobStatus = 'queued' | 'processing' | 'paused' | 'done' | 'error';
export type QuestionLanguage = 'ingles' | 'espanhol';
export type VisualBbox = [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalizado 0..1000

export interface QuestionAlternative {
  letter: 'A' | 'B' | 'C' | 'D' | 'E';
  text: string;
}

export interface ExamQuestionSupport {
  id: number;
  exam_id: number | null;
  file_id: number | null;
  practice_file_id: number | null;
  title: string | null;
  text: string;
  source_label: string | null;
  page_number: number | null;
  visual_description: string | null;
  has_visual: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface PracticeFile {
  id: number;
  title: string;
  date: string;
  subject_id: number | null;
  subject_name?: string | null;
  subject_color?: string | null;
  syllabus_key: string | null;
  topic_title?: string | null;
  kind: 'prova' | 'gabarito' | 'lista';
  original_name: string;
  mime: string;
  size: number;
  path: string;
  sha256: string | null;
  questions_count?: number;
  job?: ExamQuestionJob | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface ExamQuestion {
  id: number;
  exam_id: number | null;
  exam_name?: string | null;
  exam_board?: ExamBoard | string | null;
  session_kind?: string | null;
  file_id: number | null;
  file_name?: string | null;
  file_mime?: string | null;
  practice_file_id: number | null;
  practice_file_title?: string | null;
  practice_file_mime?: string | null;
  source_kind: 'exam' | 'practice';
  question_number: number | null;
  area: string | null;
  syllabus_key: string | null;
  topic_title?: string | null;
  topic_discipline?: string | null;
  topic_incidence_label?: string | null;
  topic_percent?: number | null;
  syllabus_confidence: number;
  syllabus_source: 'auto' | 'manual';
  support_id: number | null;
  support_title?: string | null;
  support_source_label?: string | null;
  statement: string;
  support_text: string | null;
  source_label: string | null;
  language: QuestionLanguage | null;
  alternatives: QuestionAlternative[];
  alternatives_json?: string;
  official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  my_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  is_correct: number | null;
  is_annulled: number;
  is_guess: number;
  difficulty: QuestionDifficulty;
  difficulty_score: number;
  difficulty_source: QuestionDifficultySource;
  difficulty_reason: string | null;
  difficulty_reasons?: string[];
  confidence: number;
  edited_manually: number;
  perceived_difficulty: number | null;
  attempts_count: number;
  wrong_count: number;
  avg_time_sec: number | null;
  has_visual: number;
  visual_description: string | null;
  visual_bbox: VisualBbox | null;
  page_number: number | null;
  status: QuestionTranscriptionStatus;
  raw_text: string | null;
  error_id: number | null;
  pedagogical_label?: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface ExamQuestionJob {
  id: number;
  target_kind: 'exam_file' | 'practice_file';
  target_id: number;
  exam_id: number | null;
  file_hash: string | null;
  status: QuestionTranscriptionJobStatus;
  total_pages: number;
  processed_pages: number;
  last_page: number;
  last_question_number: number;
  questions_extracted: number;
  needs_review_count: number;
  ocr_pages: number;
  error_message: string | null;
  prompt_version?: string | null;
  range_label?: string | null;
  detected_kind?: string | null;
  detected_booklet_color?: string | null;
  detected_day?: number | null;
  has_foreign_language_choice?: number;
  warnings?: string[];
  missing_numbers?: number[];
  gemini_calls_count?: number;
  expected_questions?: number;
  progress_pct?: number;
  started_at: number | null;
  finished_at: number | null;
  updated_at: number;
}

export interface QuestionBankStats {
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  accuracyPct: number | null;
  needsReviewCount: number;
  conferidaCount?: number;
  withGabaritoCount: number;
  dailyGeminiCalls?: number;
  byDifficulty: {
    facil: { total: number; answered: number; correct: number; wrong: number; accuracyPct: number | null; avgTimeSec?: number | null };
    media: { total: number; answered: number; correct: number; wrong: number; accuracyPct: number | null; avgTimeSec?: number | null };
    dificil: { total: number; answered: number; correct: number; wrong: number; accuracyPct: number | null; avgTimeSec?: number | null };
  };
  byArea?: Array<{
    area: string;
    total: number;
    answered: number;
    correct: number;
    wrong: number;
    accuracyPct: number | null;
  }>;
  byTopic?: Array<{
    syllabus_key: string;
    title: string;
    area: string | null;
    total: number;
    answered: number;
    correct: number;
    wrong: number;
    accuracyPct: number | null;
  }>;
  byLanguage?: {
    ingles: { total: number; answered: number; correct: number; accuracyPct: number | null };
    espanhol: { total: number; answered: number; correct: number; accuracyPct: number | null };
  };
  avgTimeByDifficulty?: {
    facil: number | null;
    media: number | null;
    dificil: number | null;
  };
  hardEvolution?: Array<{
    label: string;
    date: string;
    answered: number;
    correct: number;
    accuracyPct: number;
  }>;
  activeBaseErrors?: Array<{
    id: number;
    question_number: number | null;
    area: string | null;
    topic_title: string | null;
    statement: string;
    exam_name: string | null;
    error_id: number | null;
  }>;
  baseErrorsCount: number;
  fragileHitsCount: number;
  topWeakTopics: Array<{
    syllabus_key: string;
    title: string;
    area: string | null;
    total: number;
    wrong: number;
    accuracyPct: number | null;
    easyWrong: number;
  }>;
}

export interface QuestionTrainAnswerResult {
  question: ExamQuestion;
  is_correct: boolean | null;
  pedagogical_label: string | null;
  created_error_id: number | null;
  created_fragile_hit_id: number | null;
  practice_log_id: number | null;
  streak_updated: boolean;
}

export type RecapTone = 'strong' | 'steady' | 'gentle';

export interface RecapSlideSubjectItem {
  subjectId: number;
  name: string;
  color: string;
  area: string;
  seconds: number;
  pct: number;
}

export interface RecapWeeklyQuestionsPoint {
  label: string;
  from: string;
  to: string;
  total: number;
  correct: number;
  accuracyPct: number;
}

export interface RecapExamAreaStat {
  area: string;
  label: string;
  questions: number;
  correct: number;
  accuracyPct: number;
  avgTri: number | null;
}

export interface RecapCompetencyStat {
  key: 'c1' | 'c2' | 'c3' | 'c4' | 'c5';
  label: string;
  avg: number;
  prevAvg: number | null;
  delta: number | null;
}

export interface RecapMilestoneItem {
  id: string;
  title: string;
  badgeName: string;
  hoursThreshold: number;
  colorHex: string;
  tier: string;
}

export interface RecapSuperlative {
  id: string;
  title: string;
  subtitle: string;
  value: string;
  accentHex: string;
  iconKey: string;
}

export interface RecapPersonality {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  accentHex: string;
}

export interface RecapNextMonthGoal {
  headline: string;
  targetHours: number;
  targetQuestions: number;
  focusSubjectName: string | null;
  focusArea: string | null;
  actionTip: string;
  reason: string;
}

export interface MonthlyRecapPayload {
  month: string; // YYYY-MM
  year: number;
  monthNumber: number;
  monthNamePt: string;
  monthLabelPt: string;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  daysInMonth: number;
  prevMonth: string;
  generatedAt: number;
  seenAt: number | null;
  completedAt: number | null;
  isOfficialClosed: boolean;
  hasActivity: boolean;
  tone: RecapTone;
  user: {
    id: number;
    displayName: string;
    username: string;
    avatarColor: string;
    avatarUrl: string | null;
  };
  cover: {
    greeting: string;
    headline: string;
    subline: string;
  };
  studyTime: {
    totalSec: number;
    prevMonthSec: number;
    deltaPct: number | null;
    sessionsCount: number;
    avgPerStudiedDaySec: number;
    longestSessionSec: number;
    longestSessionSubject: string | null;
    longestSessionDay: string | null;
    topWeekdayIndex: number | null;
    topWeekdayLabel: string | null;
    topPeriodId: 'madrugada' | 'manha' | 'tarde' | 'noite' | null;
    topPeriodLabel: string | null;
    periodDistribution: Array<{ id: string; label: string; seconds: number; pct: number }>;
    copy: string;
  };
  consistency: {
    daysStudied: number;
    daysInMonth: number;
    bestStreakInMonth: number;
    currentStreakDays: number;
    mostProductiveDay: string | null;
    mostProductiveDaySec: number;
    heatmap: Array<{ date: string; day: number; seconds: number; level: 0 | 1 | 2 | 3 | 4; isDayOff: boolean }>;
    copy: string;
  };
  subjects: {
    totalActiveSubjects: number;
    ranking: RecapSlideSubjectItem[];
    topSubject: RecapSlideSubjectItem | null;
    forgottenSubject: { name: string; color: string; daysSinceLast: number | null } | null;
    copy: string;
  };
  questions: {
    total: number;
    correct: number;
    accuracyPct: number;
    prevMonthTotal: number;
    prevMonthAccuracyPct: number | null;
    deltaTotalPct: number | null;
    deltaAccuracyPts: number | null;
    bestSubject: { name: string; accuracyPct: number; total: number } | null;
    mostImprovedSubject: { name: string; deltaPts: number; accuracyPct: number } | null;
    weeklySeries: RecapWeeklyQuestionsPoint[];
    copy: string;
  };
  exams: {
    count: number;
    totalQuestions: number;
    totalCorrect: number;
    avgAccuracyPct: number | null;
    bestExamName: string | null;
    bestExamAccuracyPct: number | null;
    bestExamScoreLabel: string | null;
    prevMonthAvgAccuracyPct: number | null;
    evolutionPts: number | null;
    areaStats: RecapExamAreaStat[];
    copy: string;
  };
  essays: {
    count: number;
    gradedCount: number;
    avgScore: number | null;
    bestScore: number | null;
    bestTheme: string | null;
    prevMonthAvgScore: number | null;
    deltaScore: number | null;
    competencies: RecapCompetencyStat[];
    strongestComp: RecapCompetencyStat | null;
    weakestComp: RecapCompetencyStat | null;
    copy: string;
  };
  reviews: {
    contentReviewsDone: number;
    flashcardReviewsDone: number;
    recallRatePct: number | null;
    masteredCount: number;
    copy: string;
  };
  errors: {
    registered: number;
    resolved: number;
    resolutionPct: number | null;
    topReason: string | null;
    topReasonLabel: string | null;
    topReasonCount: number;
    copy: string;
  };
  reading: {
    booksActive: number;
    booksFinished: number;
    pagesRead: number;
    highlightsAdded: number;
    repertoiresAdded: number;
    copy: string;
  };
  gamification: {
    level: number;
    rankTitle: string;
    totalXp: number;
    monthXpEstimated: number;
    milestonesUnlocked: RecapMilestoneItem[];
    rankingPosition: number | null;
    rankingTotalUsers: number | null;
    rankingDelta: number | null;
    copy: string;
  };
  planning: {
    tasksTotal: number;
    tasksDone: number;
    tasksPct: number | null;
    scheduleEntriesTotal: number;
    scheduleEntriesDone: number;
    scheduleAdherencePct: number | null;
    goalsCompleted: number;
    goalsActive: number;
    copy: string;
  };
  superlatives: RecapSuperlative[];
  personality: RecapPersonality;
  nextMonthGoal: RecapNextMonthGoal;
  availableSlideIds: string[];
}

export interface MonthlyRecapSummaryCard {
  month: string;
  year: number;
  monthNumber: number;
  monthNamePt: string;
  monthLabelPt: string;
  hasActivity: boolean;
  totalHours: number;
  daysStudied: number;
  questionsTotal: number;
  personalityTitle: string;
  personalityAccentHex: string;
  seenAt: number | null;
  completedAt: number | null;
  isOfficialClosed: boolean;
}

export interface MonthlyRecapAvailability {
  todaySaoPaulo: string;
  currentMonth: string;
  latestReleasedMonth: string;
  forceLaunchMonth: string | null;
  showBanner: boolean;
  bannerMonth: string | null;
  bannerMonthNamePt: string | null;
  bannerHeadline: string | null;
  months: MonthlyRecapSummaryCard[];
}

export interface RecapAdminStatusPayload {
  currentMonth: string;
  latestReleasedMonth: string;
  forceLaunchMonth: string | null;
  testMonths: Array<{ month: string; label: string; hasCache: boolean; seenAt: number | null }>;
  demoUser: {
    id: number;
    username: string;
    displayName: string;
    exists: boolean;
    sessionsCount: number;
  } | null;
}





