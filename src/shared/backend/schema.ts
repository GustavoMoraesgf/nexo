import type { DbLike } from './types.ts';

export const SCHEMA_VERSION = 30;

export const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cycles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        enem_day1 TEXT NOT NULL,
        enem_day2 TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subjects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        icon TEXT,
        area TEXT NOT NULL DEFAULT 'OUTRA',
        daily_goal_min INTEGER NOT NULL DEFAULT 60,
        weekly_goal_min INTEGER NOT NULL DEFAULT 360,
        position INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS books (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        author TEXT,
        cover_path TEXT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        total_pages INTEGER NOT NULL DEFAULT 100,
        current_page INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'reading',
        color TEXT,
        notes TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS study_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        book_id INTEGER REFERENCES books(id),
        task_id INTEGER,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        duration_sec INTEGER NOT NULL,
        study_day TEXT NOT NULL,
        note TEXT,
        source TEXT NOT NULL DEFAULT 'timer',
        exam_id INTEGER,
        essay_id INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_sessions_day ON study_sessions(study_day);
      CREATE INDEX IF NOT EXISTS idx_study_sessions_subject ON study_sessions(subject_id);

      CREATE TABLE IF NOT EXISTS running_timer (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        book_id INTEGER,
        task_id INTEGER,
        started_at INTEGER NOT NULL,
        paused_total_sec INTEGER NOT NULL DEFAULT 0,
        paused_at INTEGER,
        mode TEXT NOT NULL DEFAULT 'stopwatch',
        pomodoro_state TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        start_time TEXT,
        duration_min INTEGER,
        done INTEGER NOT NULL DEFAULT 0,
        done_at INTEGER,
        repeat_rule TEXT,
        parent_id INTEGER,
        notes TEXT,
        priority TEXT NOT NULL DEFAULT 'medium',
        position INTEGER NOT NULL DEFAULT 0,
        linked_type TEXT,
        linked_id INTEGER,
        planned_start TEXT,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(date);

      CREATE TABLE IF NOT EXISTS task_occurrences (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        done_at INTEGER,
        UNIQUE(task_id, date)
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 1,
        start_time TEXT,
        end_time TEXT,
        color TEXT NOT NULL,
        category TEXT NOT NULL,
        reminder_min INTEGER,
        repeat_rule TEXT,
        notes TEXT,
        linked_type TEXT,
        linked_id INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ddays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        color TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS essay_graders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'professor',
        notes TEXT,
        color TEXT NOT NULL DEFAULT '#FF7A1F',
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS essays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        theme TEXT NOT NULL,
        done_date TEXT NOT NULL,
        graded_date TEXT,
        grader_id INTEGER REFERENCES essay_graders(id),
        c1 INTEGER,
        c2 INTEGER,
        c3 INTEGER,
        c4 INTEGER,
        c5 INTEGER,
        total INTEGER,
        status TEXT NOT NULL DEFAULT 'draft',
        zero_reason TEXT,
        comment TEXT,
        tags TEXT NOT NULL DEFAULT '[]',
        time_spent_sec INTEGER,
        origin TEXT NOT NULL DEFAULT 'free',
        exam_id INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS essay_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        essay_id INTEGER NOT NULL REFERENCES essays(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'essay',
        path TEXT NOT NULL,
        original_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS exam_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#FF7A1F',
        icon TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'custom',
        is_system INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS exams (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'scheduled',
        color TEXT NOT NULL DEFAULT '#FF7A1F',
        split_mode TEXT NOT NULL DEFAULT 'day',
        enem_year INTEGER,
        enem_day INTEGER,
        application_type TEXT,
        notes TEXT,
        duration_sec INTEGER NOT NULL DEFAULT 0,
        essay_id INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS exam_blocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        area TEXT NOT NULL,
        questions INTEGER NOT NULL DEFAULT 45,
        correct INTEGER NOT NULL DEFAULT 0,
        blank INTEGER NOT NULL DEFAULT 0,
        tri_score REAL,
        time_sec INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS exam_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'prova',
        path TEXT NOT NULL,
        original_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS exam_splits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        at_sec INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS enem_years_config (
        year INTEGER PRIMARY KEY,
        color TEXT NOT NULL,
        day1_areas TEXT NOT NULL,
        day2_areas TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS errors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        origin TEXT NOT NULL,
        exam_id INTEGER,
        area TEXT NOT NULL,
        subject_id INTEGER,
        topic TEXT NOT NULL,
        reason TEXT NOT NULL,
        question_note TEXT,
        resolution TEXT,
        reviewed INTEGER NOT NULL DEFAULT 0,
        next_review_date TEXT,
        review_interval_days INTEGER NOT NULL DEFAULT 1,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        target_value REAL NOT NULL,
        current_value REAL NOT NULL DEFAULT 0,
        unit TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS library_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        subject_id INTEGER,
        kind TEXT NOT NULL DEFAULT 'nota',
        url_or_path TEXT,
        content TEXT,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS backups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT NOT NULL,
        kind TEXT NOT NULL,
        size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        manifest TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        entity TEXT NOT NULL,
        entity_id INTEGER,
        action TEXT NOT NULL,
        summary TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS change_counter (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        since_backup INTEGER NOT NULL DEFAULT 0,
        last_backup_at INTEGER
      );
      INSERT OR IGNORE INTO change_counter (id, since_backup, last_backup_at) VALUES (1, 0, NULL);
    `,
  },
  {
    version: 2,
    sql: `
      ALTER TABLE essays ADD COLUMN c1_comment TEXT;
      ALTER TABLE essays ADD COLUMN c2_comment TEXT;
      ALTER TABLE essays ADD COLUMN c3_comment TEXT;
      ALTER TABLE essays ADD COLUMN c4_comment TEXT;
      ALTER TABLE essays ADD COLUMN c5_comment TEXT;

      ALTER TABLE events ADD COLUMN google_event_id TEXT;
      ALTER TABLE events ADD COLUMN google_calendar_id TEXT;
      ALTER TABLE events ADD COLUMN synced_at INTEGER;
      CREATE INDEX IF NOT EXISTS idx_events_google ON events(google_calendar_id, google_event_id);
    `,
  },
  {
    version: 3,
    sql: `
      ALTER TABLE exams ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT 'digital';
      ALTER TABLE exams ADD COLUMN booklet_color TEXT;
      ALTER TABLE exam_blocks ADD COLUMN answers_json TEXT;
    `,
  },
  {
    version: 4,
    sql: `
      ALTER TABLE exam_blocks ADD COLUMN annulled INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS day_offs (
        date TEXT PRIMARY KEY,
        note TEXT,
        created_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 5,
    sql: `
      ALTER TABLE running_timer ADD COLUMN continuous_base_sec INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 6,
    sql: `
      CREATE TABLE IF NOT EXISTS study_checkins (
        date TEXT PRIMARY KEY,
        sleep_hours REAL,
        sleep_quality INTEGER,
        energy_level INTEGER,
        fatigue_level INTEGER,
        bedtime TEXT,
        wake_time TEXT,
        caffeine_late INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 7,
    sql: `
      ALTER TABLE essays ADD COLUMN exam_board TEXT NOT NULL DEFAULT 'ENEM';
      ALTER TABLE essays ADD COLUMN max_score REAL NOT NULL DEFAULT 1000;
      ALTER TABLE essays ADD COLUMN line_count INTEGER;
      ALTER TABLE essays ADD COLUMN essay_title TEXT;
      ALTER TABLE essays ADD COLUMN theme_option TEXT;
      ALTER TABLE essays ADD COLUMN rubric_data TEXT;

      ALTER TABLE exams ADD COLUMN exam_board TEXT NOT NULL DEFAULT 'ENEM';
      ALTER TABLE exams ADD COLUMN exam_edition TEXT;
      ALTER TABLE exams ADD COLUMN shift_kind TEXT;
      ALTER TABLE exams ADD COLUMN foreign_language TEXT;
      ALTER TABLE exams ADD COLUMN essay_max_score REAL;

      ALTER TABLE exam_blocks ADD COLUMN start_question INTEGER;
    `,
  },
  {
    version: 8,
    sql: `
      CREATE TABLE IF NOT EXISTS axes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#FF7A1F',
        description TEXT,
        keywords_json TEXT NOT NULL DEFAULT '[]',
        is_system INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS axis_topics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        axis_id INTEGER NOT NULL REFERENCES axes(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        board_hint TEXT,
        notes TEXT,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reading_purposes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#FF7A1F',
        is_system INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      ALTER TABLE books ADD COLUMN subtitle TEXT;
      ALTER TABLE books ADD COLUMN publisher TEXT;
      ALTER TABLE books ADD COLUMN pub_year INTEGER;
      ALTER TABLE books ADD COLUMN isbn TEXT;
      ALTER TABLE books ADD COLUMN genre TEXT;
      ALTER TABLE books ADD COLUMN language TEXT DEFAULT 'Português';
      ALTER TABLE books ADD COLUMN progress_unit TEXT NOT NULL DEFAULT 'pages';
      ALTER TABLE books ADD COLUMN purpose TEXT;
      ALTER TABLE books ADD COLUMN purposes_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE books ADD COLUMN medium TEXT NOT NULL DEFAULT 'fisico';
      ALTER TABLE books ADD COLUMN axes_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE books ADD COLUMN deadline TEXT;
      ALTER TABLE books ADD COLUMN daily_goal_pages INTEGER;
      ALTER TABLE books ADD COLUMN is_required INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE books ADD COLUMN loan_from TEXT;
      ALTER TABLE books ADD COLUMN loan_due TEXT;
      ALTER TABLE books ADD COLUMN rating INTEGER;
      ALTER TABLE books ADD COLUMN review TEXT;
      ALTER TABLE books ADD COLUMN abandon_reason TEXT;

      CREATE TABLE IF NOT EXISTS book_progress_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        event_date TEXT NOT NULL,
        from_page INTEGER NOT NULL DEFAULT 0,
        to_page INTEGER NOT NULL DEFAULT 0,
        delta_pages INTEGER NOT NULL DEFAULT 0,
        medium TEXT NOT NULL DEFAULT 'fisico',
        session_id INTEGER,
        note TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_book_progress_book ON book_progress_events(book_id);
      CREATE INDEX IF NOT EXISTS idx_book_progress_date ON book_progress_events(event_date);

      CREATE TABLE IF NOT EXISTS book_highlights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        page INTEGER,
        chapter TEXT,
        quote TEXT NOT NULL,
        comment TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        axes_json TEXT NOT NULL DEFAULT '[]',
        is_favorite INTEGER NOT NULL DEFAULT 0,
        repertoire_id INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_book_highlights_book ON book_highlights(book_id);

      CREATE TABLE IF NOT EXISTS reading_session_details (
        session_id INTEGER PRIMARY KEY REFERENCES study_sessions(id) ON DELETE CASCADE,
        book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        start_page INTEGER,
        end_page INTEGER,
        pages_read INTEGER NOT NULL DEFAULT 0,
        medium TEXT NOT NULL DEFAULT 'fisico',
        focus_rating INTEGER,
        place TEXT,
        counts_for_study_goal INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS repertoires (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        author_or_source TEXT,
        category TEXT NOT NULL DEFAULT 'livro',
        quote_or_summary TEXT NOT NULL,
        usage_hint TEXT,
        axis_id INTEGER REFERENCES axes(id),
        secondary_axes_json TEXT NOT NULL DEFAULT '[]',
        book_id INTEGER REFERENCES books(id),
        highlight_id INTEGER,
        tags_json TEXT NOT NULL DEFAULT '[]',
        is_favorite INTEGER NOT NULL DEFAULT 0,
        review_interval_days INTEGER NOT NULL DEFAULT 1,
        next_review_date TEXT,
        last_reviewed_at INTEGER,
        review_count INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_repertoires_axis ON repertoires(axis_id);

      CREATE TABLE IF NOT EXISTS repertoire_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        repertoire_id INTEGER NOT NULL REFERENCES repertoires(id) ON DELETE CASCADE,
        reviewed_at INTEGER NOT NULL,
        recall_quality INTEGER NOT NULL DEFAULT 3,
        next_interval_days INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS essay_repertoires (
        essay_id INTEGER NOT NULL REFERENCES essays(id) ON DELETE CASCADE,
        repertoire_id INTEGER NOT NULL REFERENCES repertoires(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'd1',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (essay_id, repertoire_id, role)
      );

      ALTER TABLE essays ADD COLUMN axis_id INTEGER;
      ALTER TABLE essays ADD COLUMN axis_topic_id INTEGER;
      ALTER TABLE exams ADD COLUMN unirv_model TEXT NOT NULL DEFAULT 'multiple_choice';
    `,
  },
  {
    version: 9,
    sql: `
      CREATE TABLE IF NOT EXISTS syllabus_progress (
        topic_key TEXT PRIMARY KEY,
        exam_board TEXT NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0,
        mastery TEXT NOT NULL DEFAULT 'nao_visto',
        starred INTEGER,
        notes TEXT,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_syllabus_board ON syllabus_progress(exam_board);

      ALTER TABLE errors ADD COLUMN board TEXT;
      ALTER TABLE errors ADD COLUMN question_number INTEGER;
      ALTER TABLE errors ADD COLUMN syllabus_key TEXT;
      ALTER TABLE errors ADD COLUMN action_plan TEXT;
      ALTER TABLE errors ADD COLUMN error_date TEXT;
      ALTER TABLE errors ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX IF NOT EXISTS idx_errors_board_date ON errors(board, error_date);
    `,
  },
  {
    version: 10,
    sql: `
      ALTER TABLE study_sessions ADD COLUMN syllabus_key TEXT;
      ALTER TABLE running_timer ADD COLUMN syllabus_key TEXT;
      ALTER TABLE tasks ADD COLUMN syllabus_key TEXT;
      CREATE INDEX IF NOT EXISTS idx_study_sessions_syllabus ON study_sessions(syllabus_key);
      CREATE INDEX IF NOT EXISTS idx_tasks_syllabus ON tasks(syllabus_key);

      CREATE TABLE IF NOT EXISTS practice_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        syllabus_key TEXT,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        area TEXT,
        board TEXT,
        source TEXT NOT NULL DEFAULT 'lista',
        source_label TEXT,
        total INTEGER NOT NULL,
        correct INTEGER NOT NULL,
        blank INTEGER NOT NULL DEFAULT 0,
        time_sec INTEGER,
        perceived_difficulty INTEGER,
        note TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_practice_log_date ON practice_log(date);
      CREATE INDEX IF NOT EXISTS idx_practice_log_syllabus ON practice_log(syllabus_key);
      CREATE INDEX IF NOT EXISTS idx_practice_log_subject ON practice_log(subject_id);
    `,
  },
  {
    version: 11,
    sql: `
      CREATE TABLE IF NOT EXISTS flashcard_decks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT,
        area TEXT,
        board TEXT,
        syllabus_key TEXT,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        color TEXT NOT NULL DEFAULT '#FF7A1F',
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_flashcard_decks_syllabus ON flashcard_decks(syllabus_key);

      CREATE TABLE IF NOT EXISTS flashcards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        deck_id INTEGER NOT NULL REFERENCES flashcard_decks(id) ON DELETE CASCADE,
        front TEXT NOT NULL,
        back TEXT NOT NULL,
        syllabus_key TEXT,
        source_error_id INTEGER REFERENCES errors(id) ON DELETE SET NULL,
        source_highlight_id INTEGER REFERENCES book_highlights(id) ON DELETE SET NULL,
        ease_factor REAL NOT NULL DEFAULT 2.5,
        interval_days INTEGER NOT NULL DEFAULT 0,
        repetitions INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        next_review_date TEXT,
        last_reviewed_at INTEGER,
        suspended INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_flashcards_deck ON flashcards(deck_id);
      CREATE INDEX IF NOT EXISTS idx_flashcards_next_review ON flashcards(next_review_date);
      CREATE INDEX IF NOT EXISTS idx_flashcards_syllabus ON flashcards(syllabus_key);

      CREATE TABLE IF NOT EXISTS flashcard_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id INTEGER NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
        reviewed_at INTEGER NOT NULL,
        rating INTEGER NOT NULL,
        ease_before REAL NOT NULL,
        ease_after REAL NOT NULL,
        interval_before INTEGER NOT NULL,
        interval_after INTEGER NOT NULL,
        elapsed_ms INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_flashcard_reviews_card ON flashcard_reviews(card_id);
      CREATE INDEX IF NOT EXISTS idx_flashcard_reviews_at ON flashcard_reviews(reviewed_at);

      ALTER TABLE errors ADD COLUMN ease_factor REAL NOT NULL DEFAULT 2.5;
      ALTER TABLE errors ADD COLUMN repetitions INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE errors ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE errors ADD COLUMN last_reviewed_at INTEGER;

      ALTER TABLE repertoires ADD COLUMN ease_factor REAL NOT NULL DEFAULT 2.5;
      ALTER TABLE repertoires ADD COLUMN repetitions INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE repertoires ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 12,
    sql: `
      CREATE TABLE IF NOT EXISTS study_plan_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        board TEXT NOT NULL DEFAULT 'ENEM',
        target_course TEXT NOT NULL DEFAULT 'Medicina',
        target_score REAL NOT NULL DEFAULT 790,
        weekly_hours_target REAL NOT NULL DEFAULT 30,
        weight_lc REAL NOT NULL DEFAULT 1,
        weight_ch REAL NOT NULL DEFAULT 1,
        weight_cn REAL NOT NULL DEFAULT 2,
        weight_mt REAL NOT NULL DEFAULT 2,
        weight_red REAL NOT NULL DEFAULT 3,
        available_days_json TEXT NOT NULL DEFAULT '["seg","ter","qua","qui","sex","sab"]',
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS study_plan_blocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_date TEXT NOT NULL,
        week_start TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'topic',
        title TEXT NOT NULL,
        area TEXT,
        board TEXT,
        syllabus_key TEXT,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        duration_min INTEGER NOT NULL DEFAULT 60,
        priority_score REAL NOT NULL DEFAULT 0,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        completed_at INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_plan_blocks_week ON study_plan_blocks(week_start);
      CREATE INDEX IF NOT EXISTS idx_plan_blocks_date ON study_plan_blocks(plan_date);
    `,
  },
  {
    version: 13,
    sql: `
      CREATE TABLE IF NOT EXISTS error_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        error_id INTEGER NOT NULL REFERENCES errors(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        original_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_error_files_error ON error_files(error_id);

      ALTER TABLE exams ADD COLUMN predicted_score REAL;
      ALTER TABLE exams ADD COLUMN predicted_percent REAL;
      ALTER TABLE exams ADD COLUMN perceived_fatigue INTEGER;
      ALTER TABLE exams ADD COLUMN calibration_note TEXT;

      ALTER TABLE errors ADD COLUMN triage_status TEXT NOT NULL DEFAULT 'pending';
      ALTER TABLE errors ADD COLUMN is_careless_easy INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE errors ADD COLUMN solve_time_sec INTEGER;
    `,
  },
  {
    version: 14,
    sql: `
      CREATE TABLE IF NOT EXISTS weekly_schedule_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        block_type TEXT NOT NULL DEFAULT 'study',
        day_of_week INTEGER NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        syllabus_key TEXT,
        color TEXT NOT NULL DEFAULT '#EA6A12',
        notes TEXT,
        priority TEXT NOT NULL DEFAULT 'normal',
        active INTEGER NOT NULL DEFAULT 1,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_weekly_tpl_day ON weekly_schedule_templates(day_of_week);

      CREATE TABLE IF NOT EXISTS weekly_schedule_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        week_start TEXT NOT NULL,
        entry_date TEXT NOT NULL,
        template_id INTEGER REFERENCES weekly_schedule_templates(id) ON DELETE SET NULL,
        day_of_week INTEGER NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        title TEXT NOT NULL,
        block_type TEXT NOT NULL DEFAULT 'study',
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        syllabus_key TEXT,
        color TEXT NOT NULL DEFAULT '#EA6A12',
        notes TEXT,
        priority TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'pending',
        rescheduled_from_id INTEGER,
        rescheduled_from_day INTEGER,
        rescheduled_to_entry_id INTEGER,
        feedback_focus INTEGER,
        feedback_fatigue INTEGER,
        feedback_note TEXT,
        actual_minutes INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_weekly_entries_week ON weekly_schedule_entries(week_start);
      CREATE INDEX IF NOT EXISTS idx_weekly_entries_date ON weekly_schedule_entries(entry_date);

      ALTER TABLE exams ADD COLUMN target_duration_sec INTEGER;
      ALTER TABLE exams ADD COLUMN essay_duration_sec INTEGER;
    `,
  },
  {
    version: 15,
    sql: `
      CREATE TABLE IF NOT EXISTS content_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        syllabus_key TEXT,
        board TEXT,
        area TEXT,
        last_total_questions INTEGER NOT NULL DEFAULT 10,
        last_correct_questions INTEGER NOT NULL DEFAULT 0,
        last_wrong_questions INTEGER NOT NULL DEFAULT 0,
        last_accuracy_pct REAL NOT NULL DEFAULT 0,
        last_feeling TEXT NOT NULL DEFAULT 'bom',
        notes TEXT,
        ease_factor REAL NOT NULL DEFAULT 2.5,
        difficulty_score REAL NOT NULL DEFAULT 5.0,
        stability_days REAL NOT NULL DEFAULT 1.0,
        interval_days INTEGER NOT NULL DEFAULT 1,
        repetitions INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        last_reviewed_date TEXT NOT NULL,
        next_review_date TEXT NOT NULL,
        sync_schedule INTEGER NOT NULL DEFAULT 0,
        linked_schedule_entry_id INTEGER REFERENCES weekly_schedule_entries(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'ativo',
        last_algorithm_reason TEXT,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_content_reviews_next_date ON content_reviews(next_review_date);
      CREATE INDEX IF NOT EXISTS idx_content_reviews_subject ON content_reviews(subject_id);
      CREATE INDEX IF NOT EXISTS idx_content_reviews_syllabus ON content_reviews(syllabus_key);

      CREATE TABLE IF NOT EXISTS content_review_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content_review_id INTEGER NOT NULL REFERENCES content_reviews(id) ON DELETE CASCADE,
        reviewed_date TEXT NOT NULL,
        reviewed_at INTEGER NOT NULL,
        total_questions INTEGER NOT NULL,
        correct_questions INTEGER NOT NULL,
        wrong_questions INTEGER NOT NULL,
        accuracy_pct REAL NOT NULL,
        feeling TEXT NOT NULL DEFAULT 'bom',
        note TEXT,
        ease_before REAL NOT NULL,
        ease_after REAL NOT NULL,
        stability_before REAL NOT NULL,
        stability_after REAL NOT NULL,
        interval_before INTEGER NOT NULL,
        interval_after INTEGER NOT NULL,
        next_review_date TEXT NOT NULL,
        algorithm_reason TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_content_review_logs_parent ON content_review_logs(content_review_id, reviewed_at DESC);

      CREATE TABLE IF NOT EXISTS content_review_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content_review_id INTEGER NOT NULL REFERENCES content_reviews(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'lista',
        path TEXT NOT NULL,
        original_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        external_url TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_content_review_files_parent ON content_review_files(content_review_id);
    `,
  },
  {
    version: 16,
    sql: `
      UPDATE cycles
      SET name = 'ENEM 2027',
          end_date = '2027-11-14',
          enem_day1 = '2027-11-07',
          enem_day2 = '2027-11-14',
          updated_at = (strftime('%s','now') * 1000)
      WHERE deleted_at IS NULL
        AND (active = 1 OR name LIKE 'ENEM%');

      UPDATE ddays
      SET date = '2027-11-07',
          updated_at = (strftime('%s','now') * 1000)
      WHERE deleted_at IS NULL
        AND (LOWER(title) LIKE '%enem%1º dia%' OR LOWER(title) LIKE '%enem%1o dia%' OR LOWER(title) LIKE '%enem - 1%');

      UPDATE ddays
      SET date = '2027-11-14',
          updated_at = (strftime('%s','now') * 1000)
      WHERE deleted_at IS NULL
        AND (LOWER(title) LIKE '%enem%2º dia%' OR LOWER(title) LIKE '%enem%2o dia%' OR LOWER(title) LIKE '%enem - 2%');
    `,
  },
  {
    version: 17,
    sql: `
      CREATE TABLE IF NOT EXISTS study_fronts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        board TEXT,
        description TEXT,
        professor TEXT,
        material_name TEXT,
        color TEXT NOT NULL DEFAULT '#8B5CF6',
        weekly_goal_minutes INTEGER NOT NULL DEFAULT 180,
        position INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_fronts_subject ON study_fronts(subject_id);

      CREATE TABLE IF NOT EXISTS study_front_topics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        front_id INTEGER NOT NULL REFERENCES study_fronts(id) ON DELETE CASCADE,
        syllabus_key TEXT,
        custom_title TEXT,
        status TEXT NOT NULL DEFAULT 'pendente',
        position INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        studied_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_front_topics_front ON study_front_topics(front_id);

      ALTER TABLE weekly_schedule_templates ADD COLUMN front_id INTEGER REFERENCES study_fronts(id) ON DELETE SET NULL;
      ALTER TABLE weekly_schedule_entries ADD COLUMN front_id INTEGER REFERENCES study_fronts(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_weekly_templates_front ON weekly_schedule_templates(front_id);
      CREATE INDEX IF NOT EXISTS idx_weekly_entries_front ON weekly_schedule_entries(front_id);
    `,
  },
  {
    version: 18,
    sql: `
      ALTER TABLE exams ADD COLUMN fuvest_phase TEXT;
      ALTER TABLE exams ADD COLUMN fuvest_format TEXT;
      ALTER TABLE exams ADD COLUMN fuvest_booklet TEXT;
      ALTER TABLE exams ADD COLUMN fuvest_day2_type INTEGER;
      ALTER TABLE exams ADD COLUMN fuvest_career TEXT;
      ALTER TABLE exams ADD COLUMN fuvest_is_simulado INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE IF NOT EXISTS exam_discursive_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        area TEXT NOT NULL,
        question_number INTEGER NOT NULL,
        subitem TEXT,
        points REAL,
        max_points REAL NOT NULL DEFAULT 5,
        self_assessed INTEGER NOT NULL DEFAULT 1,
        my_answer TEXT,
        expected_answer TEXT,
        discount_reason TEXT,
        notes TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_discursive_exam ON exam_discursive_items(exam_id);
    `,
  },
  {
    version: 19,
    sql: `
      CREATE TABLE IF NOT EXISTS weekly_tempo_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day_of_week INTEGER NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'tempo',
        title TEXT NOT NULL,
        duration_min INTEGER NOT NULL DEFAULT 60,
        block_type TEXT NOT NULL DEFAULT 'study',
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        front_id INTEGER REFERENCES study_fronts(id) ON DELETE SET NULL,
        syllabus_key TEXT,
        color TEXT NOT NULL DEFAULT '#3B82F6',
        notes TEXT,
        priority TEXT NOT NULL DEFAULT 'normal',
        active INTEGER NOT NULL DEFAULT 1,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_weekly_tempo_templates_day_pos
        ON weekly_tempo_templates(day_of_week, position);

      CREATE TABLE IF NOT EXISTS weekly_tempo_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        week_start TEXT NOT NULL,
        entry_date TEXT NOT NULL,
        template_id INTEGER REFERENCES weekly_tempo_templates(id) ON DELETE SET NULL,
        day_of_week INTEGER NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'tempo',
        title TEXT NOT NULL,
        duration_min INTEGER NOT NULL DEFAULT 60,
        block_type TEXT NOT NULL DEFAULT 'study',
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        front_id INTEGER REFERENCES study_fronts(id) ON DELETE SET NULL,
        syllabus_key TEXT,
        color TEXT NOT NULL DEFAULT '#3B82F6',
        notes TEXT,
        priority TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'pending',
        rescheduled_from_id INTEGER,
        rescheduled_from_day INTEGER,
        rescheduled_to_entry_id INTEGER,
        feedback_focus INTEGER,
        feedback_fatigue INTEGER,
        feedback_note TEXT,
        actual_minutes INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_weekly_tempo_entries_week_day_pos
        ON weekly_tempo_entries(week_start, day_of_week, position);
      CREATE INDEX IF NOT EXISTS idx_weekly_tempo_entries_date
        ON weekly_tempo_entries(entry_date);
    `,
  },
  {
    version: 20,
    sql: `
      ALTER TABLE ddays ADD COLUMN preset_key TEXT;
      CREATE INDEX IF NOT EXISTS idx_ddays_preset_key ON ddays(preset_key);

      UPDATE ddays
      SET preset_key = 'enem-dia-1'
      WHERE preset_key IS NULL
        AND deleted_at IS NULL
        AND (LOWER(title) LIKE '%enem%1º dia%' OR LOWER(title) LIKE '%enem%1o dia%' OR LOWER(title) LIKE '%enem — 1%');

      UPDATE ddays
      SET preset_key = 'enem-dia-2'
      WHERE preset_key IS NULL
        AND deleted_at IS NULL
        AND (LOWER(title) LIKE '%enem%2º dia%' OR LOWER(title) LIKE '%enem%2o dia%' OR LOWER(title) LIKE '%enem — 2%');
    `,
  },
  {
    version: 21,
    sql: `
      -- Sessão de correção guiada de uma prova
      CREATE TABLE IF NOT EXISTS exam_corrections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'in_progress',
        current_step INTEGER NOT NULL DEFAULT 0,
        checklist_json TEXT,
        summary_json TEXT,
        goals_json TEXT,
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_exam_corrections_exam
        ON exam_corrections(exam_id) WHERE deleted_at IS NULL;

      -- Campos novos em errors (opcionais)
      ALTER TABLE errors ADD COLUMN sub_reason TEXT;
      ALTER TABLE errors ADD COLUMN redo_result TEXT;
      ALTER TABLE errors ADD COLUMN correction_id INTEGER;
      ALTER TABLE errors ADD COLUMN mentor_level INTEGER;
      ALTER TABLE errors ADD COLUMN why_wrong TEXT;
      ALTER TABLE errors ADD COLUMN key_insight TEXT;

      -- Acertos frágeis (acertou chutando ou com dúvida)
      CREATE TABLE IF NOT EXISTS mentor_fragile_hits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
        correction_id INTEGER,
        area TEXT NOT NULL,
        question_number INTEGER,
        item_label TEXT,
        confidence TEXT NOT NULL,
        topic TEXT,
        syllabus_key TEXT,
        note TEXT,
        reviewed INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- Retestes espaçados da mesma questão
      CREATE TABLE IF NOT EXISTS mentor_retests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        error_id INTEGER NOT NULL REFERENCES errors(id) ON DELETE CASCADE,
        step INTEGER NOT NULL,
        due_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result TEXT,
        time_sec INTEGER,
        note TEXT,
        done_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mentor_retests_due ON mentor_retests(status, due_date);

      -- Regras pessoais de prova ("anti-erro")
      CREATE TABLE IF NOT EXISTS mentor_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        reason TEXT,
        sub_reason TEXT,
        area TEXT,
        source_error_id INTEGER,
        active INTEGER NOT NULL DEFAULT 1,
        times_reinforced INTEGER NOT NULL DEFAULT 1,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 22,
    sql: `
      CREATE TABLE IF NOT EXISTS question_streak_goals (
        month TEXT PRIMARY KEY,
        daily_goal INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS question_streak_days (
        date TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 0,
        timer_count INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 23,
    sql: `
      CREATE TABLE IF NOT EXISTS practice_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        syllabus_key TEXT,
        kind TEXT NOT NULL DEFAULT 'lista',
        original_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        path TEXT NOT NULL,
        sha256 TEXT,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_practice_files_date ON practice_files(date);
      CREATE INDEX IF NOT EXISTS idx_practice_files_syllabus ON practice_files(syllabus_key);

      CREATE TABLE IF NOT EXISTS exam_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
        file_id INTEGER REFERENCES exam_files(id) ON DELETE CASCADE,
        practice_file_id INTEGER REFERENCES practice_files(id) ON DELETE CASCADE,
        source_kind TEXT NOT NULL DEFAULT 'exam',
        question_number INTEGER,
        area TEXT,
        syllabus_key TEXT,
        syllabus_confidence REAL NOT NULL DEFAULT 0,
        syllabus_source TEXT NOT NULL DEFAULT 'auto',
        statement TEXT NOT NULL,
        support_text TEXT,
        alternatives_json TEXT NOT NULL DEFAULT '[]',
        official_answer TEXT,
        my_answer TEXT,
        is_correct INTEGER,
        is_annulled INTEGER NOT NULL DEFAULT 0,
        is_guess INTEGER NOT NULL DEFAULT 0,
        difficulty TEXT NOT NULL DEFAULT 'media',
        difficulty_score REAL NOT NULL DEFAULT 50,
        difficulty_source TEXT NOT NULL DEFAULT 'estimada',
        difficulty_reasons_json TEXT NOT NULL DEFAULT '[]',
        perceived_difficulty INTEGER,
        attempts_count INTEGER NOT NULL DEFAULT 0,
        wrong_count INTEGER NOT NULL DEFAULT 0,
        avg_time_sec REAL,
        has_visual INTEGER NOT NULL DEFAULT 0,
        page_number INTEGER,
        status TEXT NOT NULL DEFAULT 'ok',
        raw_text TEXT,
        error_id INTEGER REFERENCES errors(id) ON DELETE SET NULL,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_exam_questions_exam ON exam_questions(exam_id, question_number);
      CREATE INDEX IF NOT EXISTS idx_exam_questions_file ON exam_questions(file_id);
      CREATE INDEX IF NOT EXISTS idx_exam_questions_practice_file ON exam_questions(practice_file_id);
      CREATE INDEX IF NOT EXISTS idx_exam_questions_syllabus ON exam_questions(syllabus_key);
      CREATE INDEX IF NOT EXISTS idx_exam_questions_difficulty ON exam_questions(difficulty);

      CREATE TABLE IF NOT EXISTS exam_question_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        target_kind TEXT NOT NULL,
        target_id INTEGER NOT NULL,
        exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
        file_hash TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        total_pages INTEGER NOT NULL DEFAULT 0,
        processed_pages INTEGER NOT NULL DEFAULT 0,
        last_page INTEGER NOT NULL DEFAULT 0,
        last_question_number INTEGER NOT NULL DEFAULT 0,
        questions_extracted INTEGER NOT NULL DEFAULT 0,
        needs_review_count INTEGER NOT NULL DEFAULT 0,
        ocr_pages INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        started_at INTEGER,
        finished_at INTEGER,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_question_jobs_target
        ON exam_question_jobs(target_kind, target_id);
    `,
  },
  {
    version: 24,
    sql: `
      ALTER TABLE exams ADD COLUMN official_answers_json TEXT;
    `,
  },
  {
    version: 25,
    sql: `
      CREATE TABLE IF NOT EXISTS exam_question_supports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
        file_id INTEGER REFERENCES exam_files(id) ON DELETE CASCADE,
        practice_file_id INTEGER REFERENCES practice_files(id) ON DELETE CASCADE,
        title TEXT,
        text TEXT NOT NULL,
        source_label TEXT,
        page_number INTEGER,
        visual_description TEXT,
        has_visual INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_question_supports_exam ON exam_question_supports(exam_id);
      CREATE INDEX IF NOT EXISTS idx_question_supports_file ON exam_question_supports(file_id);
      CREATE INDEX IF NOT EXISTS idx_question_supports_practice ON exam_question_supports(practice_file_id);

      ALTER TABLE exam_questions ADD COLUMN support_id INTEGER REFERENCES exam_question_supports(id) ON DELETE SET NULL;
      ALTER TABLE exam_questions ADD COLUMN language TEXT;
      ALTER TABLE exam_questions ADD COLUMN visual_description TEXT;
      ALTER TABLE exam_questions ADD COLUMN visual_bbox_json TEXT;
      ALTER TABLE exam_questions ADD COLUMN difficulty_reason TEXT;
      ALTER TABLE exam_questions ADD COLUMN confidence REAL NOT NULL DEFAULT 0;
      ALTER TABLE exam_questions ADD COLUMN edited_manually INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE exam_questions ADD COLUMN source_label TEXT;
      CREATE INDEX IF NOT EXISTS idx_exam_questions_area ON exam_questions(area);
      CREATE INDEX IF NOT EXISTS idx_exam_questions_support ON exam_question_supports(id);

      ALTER TABLE exam_question_jobs ADD COLUMN prompt_version TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN range_label TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN detected_kind TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN detected_booklet_color TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN detected_day INTEGER;
      ALTER TABLE exam_question_jobs ADD COLUMN has_foreign_language_choice INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE exam_question_jobs ADD COLUMN warnings_json TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN missing_numbers_json TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN gemini_file_uri TEXT;
      ALTER TABLE exam_question_jobs ADD COLUMN gemini_file_expires_at INTEGER;
      ALTER TABLE exam_question_jobs ADD COLUMN gemini_calls_count INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 26,
    sql: `
      ALTER TABLE exam_question_jobs ADD COLUMN expected_questions INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE exam_question_jobs ADD COLUMN progress_pct INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 27,
    sql: `
      CREATE TABLE IF NOT EXISTS monthly_recaps (
        user_id INTEGER NOT NULL DEFAULT 0,
        month TEXT NOT NULL,
        json TEXT NOT NULL,
        generated_at INTEGER NOT NULL,
        seen_at INTEGER,
        completed_at INTEGER,
        PRIMARY KEY (user_id, month)
      );
      CREATE INDEX IF NOT EXISTS idx_monthly_recaps_month ON monthly_recaps(month DESC);
      CREATE INDEX IF NOT EXISTS idx_study_sessions_started_at ON study_sessions(started_at);
      CREATE INDEX IF NOT EXISTS idx_errors_created_at ON errors(created_at);
      CREATE INDEX IF NOT EXISTS idx_book_highlights_created_at ON book_highlights(created_at);
      CREATE INDEX IF NOT EXISTS idx_repertoires_created_at ON repertoires(created_at);
      CREATE INDEX IF NOT EXISTS idx_content_review_logs_date ON content_review_logs(reviewed_date);
    `,
  },
  {
    version: 28,
    sql: `
      ALTER TABLE running_timer ADD COLUMN last_heartbeat_at INTEGER;
      ALTER TABLE running_timer ADD COLUMN disconnected_at INTEGER;
    `,
  },
  {
    version: 29,
    sql: `
      CREATE INDEX IF NOT EXISTS idx_essay_files_essay ON essay_files(essay_id);
      CREATE INDEX IF NOT EXISTS idx_exam_files_exam ON exam_files(exam_id);
      CREATE INDEX IF NOT EXISTS idx_exam_blocks_exam ON exam_blocks(exam_id);
      CREATE INDEX IF NOT EXISTS idx_exam_splits_exam ON exam_splits(exam_id);
      CREATE INDEX IF NOT EXISTS idx_exams_session ON exams(session_id);
      CREATE INDEX IF NOT EXISTS idx_study_sessions_book ON study_sessions(book_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_subject ON tasks(subject_id);
      CREATE INDEX IF NOT EXISTS idx_task_occurrences_task ON task_occurrences(task_id);
      CREATE INDEX IF NOT EXISTS idx_essays_grader ON essays(grader_id);
      CREATE INDEX IF NOT EXISTS idx_books_subject ON books(subject_id);
      CREATE INDEX IF NOT EXISTS idx_axis_topics_axis ON axis_topics(axis_id);
      CREATE INDEX IF NOT EXISTS idx_repertoire_reviews_rep ON repertoire_reviews(repertoire_id);
      CREATE INDEX IF NOT EXISTS idx_essay_repertoires_essay ON essay_repertoires(essay_id);
      CREATE INDEX IF NOT EXISTS idx_essay_repertoires_rep ON essay_repertoires(repertoire_id);
      CREATE INDEX IF NOT EXISTS idx_reading_session_details_session ON reading_session_details(session_id);
      CREATE INDEX IF NOT EXISTS idx_reading_session_details_book ON reading_session_details(book_id);
      CREATE INDEX IF NOT EXISTS idx_flashcard_decks_subject ON flashcard_decks(subject_id);
    `,
  },
  {
    version: 30,
    sql: `
      CREATE TABLE IF NOT EXISTS custom_exam_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        board_name TEXT,
        institution TEXT,
        role_or_course TEXT,
        color TEXT NOT NULL DEFAULT '#8B5CF6',
        icon TEXT NOT NULL DEFAULT 'graduation-cap',
        favorite INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        current_version INTEGER NOT NULL DEFAULT 1,
        primary_date TEXT,
        total_questions INTEGER NOT NULL DEFAULT 0,
        total_duration_min INTEGER NOT NULL DEFAULT 0,
        total_max_score REAL NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_custom_exam_templates_archived ON custom_exam_templates(archived, deleted_at);
      CREATE INDEX IF NOT EXISTS idx_custom_exam_templates_fav ON custom_exam_templates(favorite);

      CREATE TABLE IF NOT EXISTS custom_exam_template_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        template_id INTEGER NOT NULL REFERENCES custom_exam_templates(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        blueprint_json TEXT NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE(template_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_custom_exam_versions_template ON custom_exam_template_versions(template_id, version DESC);

      CREATE TABLE IF NOT EXISTS custom_syllabus_progress (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        template_id INTEGER NOT NULL REFERENCES custom_exam_templates(id) ON DELETE CASCADE,
        topic_id TEXT NOT NULL,
        studied INTEGER NOT NULL DEFAULT 0,
        reviewed INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        updated_at INTEGER NOT NULL,
        UNIQUE(template_id, topic_id)
      );
      CREATE INDEX IF NOT EXISTS idx_custom_syllabus_template ON custom_syllabus_progress(template_id);

      ALTER TABLE exams ADD COLUMN custom_template_id INTEGER;
      ALTER TABLE exams ADD COLUMN custom_template_version INTEGER;
      ALTER TABLE exams ADD COLUMN custom_snapshot_json TEXT;
      ALTER TABLE exams ADD COLUMN custom_phase_key TEXT;
      ALTER TABLE exams ADD COLUMN custom_official_stage TEXT;
      ALTER TABLE exams ADD COLUMN custom_prelim_answers_json TEXT;
      ALTER TABLE exams ADD COLUMN custom_score_json TEXT;
      ALTER TABLE exams ADD COLUMN custom_goal_json TEXT;
      CREATE INDEX IF NOT EXISTS idx_exams_custom_template ON exams(custom_template_id);

      ALTER TABLE exam_blocks ADD COLUMN custom_section_id TEXT;
      ALTER TABLE exam_blocks ADD COLUMN wrong_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE exam_blocks ADD COLUMN score_obtained REAL;
      ALTER TABLE exam_blocks ADD COLUMN score_max REAL;
      ALTER TABLE exam_blocks ADD COLUMN section_meta_json TEXT;

      ALTER TABLE essays ADD COLUMN custom_template_id INTEGER;
      ALTER TABLE essays ADD COLUMN custom_essay_slot_id TEXT;
      ALTER TABLE essays ADD COLUMN is_ai_estimate INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE errors ADD COLUMN custom_template_id INTEGER;
      ALTER TABLE errors ADD COLUMN custom_section_id TEXT;
      ALTER TABLE errors ADD COLUMN custom_topic_id TEXT;
    `,
  },
];

export function ensureMigrationsTable(db: DbLike) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);
}

export function getPendingMigrations(db: DbLike) {
  ensureMigrationsTable(db);
  const appliedRows = db.prepare('SELECT version FROM _migrations').all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => Number(r.version)));
  return MIGRATIONS.filter((m) => !applied.has(m.version));
}

export function applyPendingMigrations(db: DbLike) {
  const pending = getPendingMigrations(db);
  for (const mig of pending) {
    const run = db.transaction(() => {
      db.exec(mig.sql);
      db.prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)').run(mig.version, Date.now());
    });
    run();
  }
  return pending.length;
}

export function logActivity(
  db: DbLike,
  entity: string,
  entityId: number | null,
  action: string,
  summary: string,
  countChange = true
) {
  const now = Date.now();
  db.prepare('INSERT INTO activity_log (ts, entity, entity_id, action, summary) VALUES (?, ?, ?, ?, ?)').run(
    now,
    entity,
    entityId,
    action,
    summary
  );
  if (countChange) {
    db.prepare('UPDATE change_counter SET since_backup = since_backup + 1 WHERE id = 1').run();
  }
}
