import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Clock,
  Edit3,
  Flame,
  Image as ImageIcon,
  Pause,
  Play,
  Plus,
  Printer,
  Quote,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
  ArrowRight,
  Check,
  Smartphone,
  Tablet,
  Monitor,
  Headphones,
  BookMarked,
} from 'lucide-react';
import { api } from '../lib/api';
import { ApiFileImage } from '../lib/localFiles';
import { ColorPicker } from '../components/ColorPicker';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal, StopActionIcon } from '../components/MotionPrimitives';
import { useAppStore } from '../stores/useAppStore';
import {
  READING_MEDIA_META,
  READING_MEDIUM_OPTIONS,
  SUBJECT_COLOR_PALETTE,
  computeStudyDay,
  formatDateBR,
  formatHMS,
  formatHM,
} from '../shared/rules';
import { FUVEST_LITERARY_WORKS } from '../shared/syllabusData';
import { computeRequiredReadingPace } from '../shared/readingAnalytics';
import type {
  Axis,
  Book,
  BookHighlight,
  BookProgressEvent,
  BookStatus,
  ReadingMedium,
  ReadingPurposePreset,
  ReadingSessionDetail,
  Repertoire,
  Subject,
} from '../shared/types';

type ReadingTab = 'today' | 'shelf' | 'timer' | 'highlights' | 'stats' | 'goals';

const STATUS_LABELS: Record<BookStatus, string> = {
  want: 'Quero ler',
  reading: 'Lendo',
  paused: 'Pausado',
  done: 'Concluído',
  abandoned: 'Abandonado',
};

const MEDIUM_ICON_MAP: Record<ReadingMedium, React.ComponentType<{ className?: string }>> = {
  fisico: BookOpen,
  celular: Smartphone,
  tablet: Tablet,
  ereader: BookMarked,
  computador: Monitor,
  audiobook: Headphones,
};

function normalizeWorkTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function generateBookCoverStyle(title: string, customColor?: string | null): React.CSSProperties {
  const palette = ['#EA6A12', '#2563EB', '#10B981', '#7C3AED', '#EC4899', '#D97706', '#0EA5E9', '#DC2626'];
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  const base = customColor && /^#[0-9A-Fa-f]{6}$/.test(customColor) ? customColor : palette[hash % palette.length];
  return {
    background: `linear-gradient(145deg, ${base} 0%, ${base}CC 52%, rgba(15, 16, 22, 0.92) 100%)`,
  };
}

async function compressCoverImage(file: File): Promise<File> {
  if (typeof document === 'undefined') return file;
  try {
    const imgUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = imgUrl;
    });
    const maxW = 540;
    const scale = img.width > maxW ? maxW / img.width : 1;
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      URL.revokeObjectURL(imgUrl);
      return file;
    }
    ctx.drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(imgUrl);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.84);
    });
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'capa'}.webp`, { type: 'image/webp' });
  } catch {
    return file;
  }
}

interface ReadingOverviewPayload {
  todayIso: string;
  kpis: {
    totalBooks: number;
    want: number;
    reading: number;
    paused: number;
    done: number;
    abandoned: number;
    pagesToday: number;
    pagesWeek: number;
    pagesMonth: number;
    pagesYear: number;
    totalPagesReadOverall: number;
    totalPagesCatalog: number;
    secToday: number;
    secWeek: number;
    secMonth: number;
    secTotal: number;
    avgPagesPerHour: number | null;
    highlightsCount: number;
    highlightsConvertedCount: number;
    currentStreak: number;
    bestStreak: number;
    activeDaysTotal: number;
  };
  books: Array<
    Book & {
      pace: {
        remainingPages: number;
        percent: number;
        daysUntilDeadline: number | null;
        pagesPerDayNeeded: number | null;
        overdue: boolean;
      };
    }
  >;
  velocity: {
    byMedium: Array<{ medium: ReadingMedium; pages: number; sec: number; pagesPerHour: number | null }>;
    byPurpose: Array<{ purpose: string; pages: number; sec: number; pagesPerHour: number | null }>;
    byGenre: Array<{ genre: string; pages: number; sec: number; pagesPerHour: number | null }>;
  };
  byMediumBooks: Array<{ medium: string; booksCount: number; pages: number; sec: number; pagesPerHour: number | null }>;
  byPurposeBooks: Array<{ purpose: string; booksCount: number; doneCount: number; pages: number; sec: number }>;
  heatmap: Array<{ date: string; pages: number; minutes: number; level: 0 | 1 | 2 | 3 | 4 }>;
  dailySeries30d: Array<{ date: string; pages: number; minutes: number; level: 0 | 1 | 2 | 3 | 4 }>;
  recentEvents: BookProgressEvent[];
  recentSessions: ReadingSessionDetail[];
  highlights: BookHighlight[];
  coachInsights: Array<{ id: string; tone: 'info' | 'warning' | 'success'; title: string; text: string }>;
  purposes: ReadingPurposePreset[];
  axes: Axis[];
  leituraSubjectId: number;
  readingCountsTowardStudyGoal: boolean;
}

interface BookDetailPayload {
  book: Book;
  pace: {
    remainingPages: number;
    percent: number;
    daysUntilDeadline: number | null;
    pagesPerDayNeeded: number | null;
    overdue: boolean;
  };
  avgPagesPerHour: number | null;
  progressEvents: BookProgressEvent[];
  highlights: BookHighlight[];
  sessions: ReadingSessionDetail[];
  repertoires: Repertoire[];
}

export function ReadingsPage() {
  const {
    route,
    navigate,
    runningTimer,
    elapsedSec,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    setFocusModeOpen,
    settings,
    updateSettings,
    pushToast,
    bumpData,
    dataVersion,
  } = useAppStore();

  const [tab, setTab] = useState<ReadingTab>('today');
  const [overview, setOverview] = useState<ReadingOverviewPayload | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BookStatus>('all');
  const [purposeFilter, setPurposeFilter] = useState<string>('all');
  const [mediumFilter, setMediumFilter] = useState<string>('all');
  const [hlAxisFilter, setHlAxisFilter] = useState<string>('all');
  const [hlBookFilter, setHlBookFilter] = useState<string>('all');

  // Book CRUD Modal
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [showExtraBookFields, setShowExtraBookFields] = useState(false);
  const [bTitle, setBTitle] = useState('');
  const [bSubtitle, setBSubtitle] = useState('');
  const [bAuthor, setBAuthor] = useState('');
  const [bTotalPages, setBTotalPages] = useState('200');
  const [bCurrentPage, setBCurrentPage] = useState('0');
  const [bStatus, setBStatus] = useState<BookStatus>('reading');
  const [bMedium, setBMedium] = useState<ReadingMedium>('fisico');
  const [bPurposes, setBPurposes] = useState<string[]>([]);
  const [bAxes, setBAxes] = useState<number[]>([]);
  const [bSubjectId, setBSubjectId] = useState<number>(0);
  const [bColor, setBColor] = useState('#EA6A12');
  const [bDeadline, setBDeadline] = useState('');
  const [bDailyGoalPages, setBDailyGoalPages] = useState('');
  const [bIsRequired, setBIsRequired] = useState(false);
  const [bLoanFrom, setBLoanFrom] = useState('');
  const [bLoanDue, setBLoanDue] = useState('');
  const [bPublisher, setBPublisher] = useState('');
  const [bPubYear, setBPubYear] = useState('');
  const [bIsbn, setBIsbn] = useState('');
  const [bGenre, setBGenre] = useState('');
  const [bLanguage, setBLanguage] = useState('Português');
  const [bRating, setBRating] = useState<number | null>(null);
  const [bReview, setBReview] = useState('');
  const [bAbandonReason, setBAbandonReason] = useState('');
  const [bNotes, setBNotes] = useState('');
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [pendingCoverPreview, setPendingCoverPreview] = useState<string | null>(null);
  const [savingBook, setSavingBook] = useState(false);
  const [newPurposeName, setNewPurposeName] = useState('');
  const [newPurposeColor, setNewPurposeColor] = useState('#FF7A1F');

  // Book Detail Modal
  const [detailBookId, setDetailBookId] = useState<number | null>(null);
  const [bookDetail, setBookDetail] = useState<BookDetailPayload | null>(null);
  const [manualPageInput, setManualPageInput] = useState('');

  // Quick Highlight Modal / Form
  const [hlModalOpen, setHlModalOpen] = useState(false);
  const [hlBookId, setHlBookId] = useState<number>(0);
  const [hlPage, setHlPage] = useState('');
  const [hlChapter, setHlChapter] = useState('');
  const [hlQuote, setHlQuote] = useState('');
  const [hlNote, setHlNote] = useState('');
  const [hlAxisId, setHlAxisId] = useState<number | ''>('');
  const [hlTagsText, setHlTagsText] = useState('');

  // Reading Timer Tab & Stop Reading Session Modal
  const [selectedTimerBookId, setSelectedTimerBookId] = useState<number>(0);
  const [timerMode, setTimerMode] = useState<'stopwatch' | 'pomodoro'>('stopwatch');
  const [stopReadingModalOpen, setStopReadingModalOpen] = useState(false);
  const [stopEndPage, setStopEndPage] = useState('');
  const [stopMedium, setStopMedium] = useState<ReadingMedium>('fisico');
  const [stopFocus, setStopFocus] = useState<number>(4);
  const [stopPlace, setStopPlace] = useState('');
  const [stopNote, setStopNote] = useState('');
  const [stopHighlight, setStopHighlight] = useState('');
  const [stoppingTimer, setStoppingTimer] = useState(false);

  const [importingFuvestBooks, setImportingFuvestBooks] = useState(false);

  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [ov, subs] = await Promise.all([
        api.get<ReadingOverviewPayload>('/readings/overview?days=90'),
        api.get<Subject[]>('/subjects'),
      ]);
      setOverview(ov);
      setSubjects(subs);
      if (ov.books.length > 0 && selectedTimerBookId === 0) {
        const activeBook = ov.books.find((b) => b.status === 'reading') ?? ov.books[0];
        if (activeBook) setSelectedTimerBookId(activeBook.id);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [selectedTimerBookId]);

  useEffect(() => {
    loadData();
  }, [loadData, dataVersion]);

  // Query param ?bookId= or ?tab=
  useEffect(() => {
    const qs = route.split('?')[1] || '';
    const params = new URLSearchParams(qs);
    const bId = Number(params.get('bookId'));
    const tabParam = params.get('tab') as ReadingTab | null;
    if (tabParam && ['today', 'shelf', 'timer', 'highlights', 'stats', 'goals'].includes(tabParam)) {
      setTab(tabParam);
    }
    if (bId > 0) {
      setDetailBookId(bId);
    }
  }, [route]);

  const loadBookDetail = useCallback(async (id: number) => {
    try {
      const detail = await api.get<BookDetailPayload>(`/books/${id}/detail`);
      setBookDetail(detail);
      setManualPageInput(String(detail.book.current_page));
    } catch {
      setDetailBookId(null);
      setBookDetail(null);
    }
  }, []);

  useEffect(() => {
    if (detailBookId) {
      loadBookDetail(detailBookId);
    } else {
      setBookDetail(null);
    }
  }, [detailBookId, dataVersion, loadBookDetail]);

  const openCreateBookModal = useCallback(() => {
    setEditingBook(null);
    setShowExtraBookFields(false);
    setBTitle('');
    setBSubtitle('');
    setBAuthor('');
    setBTotalPages('220');
    setBCurrentPage('0');
    setBStatus('reading');
    setBMedium('fisico');
    setBPurposes(overview?.purposes[0] ? [overview.purposes[0].name] : []);
    setBAxes([]);
    setBSubjectId(overview?.leituraSubjectId ?? 0);
    setBColor('#EA6A12');
    setBDeadline('');
    setBDailyGoalPages('');
    setBIsRequired(false);
    setBLoanFrom('');
    setBLoanDue('');
    setBPublisher('');
    setBPubYear('');
    setBIsbn('');
    setBGenre('');
    setBLanguage('Português');
    setBRating(null);
    setBReview('');
    setBAbandonReason('');
    setBNotes('');
    setPendingCoverFile(null);
    setPendingCoverPreview(null);
    setBookModalOpen(true);
  }, [overview]);

  const openEditBookModal = (book: Book) => {
    setEditingBook(book);
    setShowExtraBookFields(Boolean(book.publisher || book.isbn || book.genre || book.loan_from || book.loan_due || book.review));
    setBTitle(book.title);
    setBSubtitle(book.subtitle || '');
    setBAuthor(book.author || '');
    setBTotalPages(String(book.total_pages));
    setBCurrentPage(String(book.current_page));
    setBStatus(book.status);
    setBMedium(book.medium || 'fisico');
    setBPurposes(book.purposes && book.purposes.length > 0 ? book.purposes : book.purpose ? [book.purpose] : []);
    setBAxes(book.axes ?? []);
    setBSubjectId(book.subject_id || overview?.leituraSubjectId || 0);
    setBColor(book.color || '#EA6A12');
    setBDeadline(book.deadline || '');
    setBDailyGoalPages(book.daily_goal_pages ? String(book.daily_goal_pages) : '');
    setBIsRequired(Boolean(book.is_required));
    setBLoanFrom(book.loan_from || '');
    setBLoanDue(book.loan_due || '');
    setBPublisher(book.publisher || '');
    setBPubYear(book.pub_year ? String(book.pub_year) : '');
    setBIsbn(book.isbn || '');
    setBGenre(book.genre || '');
    setBLanguage(book.language || 'Português');
    setBRating(book.rating ?? null);
    setBReview(book.review || '');
    setBAbandonReason(book.abandon_reason || '');
    setBNotes(book.notes || '');
    setPendingCoverFile(null);
    setPendingCoverPreview(null);
    setBookModalOpen(true);
  };

  useEffect(() => {
    const onNewBook = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      openCreateBookModal();
      if (prefill?.title) setBTitle(prefill.title);
    };
    const onNewHighlight = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      const defaultBook =
        overview?.books.find((b) => b.status === 'reading') ?? overview?.books[0] ?? null;
      if (defaultBook) setHlBookId(defaultBook.id);
      setHlQuote(prefill?.title || '');
      setHlPage('');
      setHlChapter('');
      setHlNote('');
      setHlTagsText('');
      setHlModalOpen(true);
    };
    window.addEventListener('enemhub:new-book', onNewBook);
    window.addEventListener('enemhub:new-highlight', onNewHighlight);
    return () => {
      window.removeEventListener('enemhub:new-book', onNewBook);
      window.removeEventListener('enemhub:new-highlight', onNewHighlight);
    };
  }, [openCreateBookModal, overview?.books]);

  const handleCoverFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressCoverImage(file);
    setPendingCoverFile(compressed);
    if (pendingCoverPreview) URL.revokeObjectURL(pendingCoverPreview);
    setPendingCoverPreview(URL.createObjectURL(compressed));
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim()) return;
    setSavingBook(true);
    try {
      const payload = {
        title: bTitle.trim(),
        subtitle: bSubtitle.trim() || null,
        author: bAuthor.trim() || null,
        total_pages: Math.max(1, Number(bTotalPages) || 1),
        current_page: Math.max(0, Number(bCurrentPage) || 0),
        status: bStatus,
        medium: bMedium,
        purpose: bPurposes[0] ?? null,
        purposes: bPurposes,
        axes: bAxes,
        subject_id: bSubjectId || overview?.leituraSubjectId || null,
        color: bColor,
        deadline: bDeadline || null,
        daily_goal_pages: bDailyGoalPages ? Number(bDailyGoalPages) : null,
        is_required: bIsRequired,
        loan_from: bLoanFrom.trim() || null,
        loan_due: bLoanDue || null,
        publisher: bPublisher.trim() || null,
        pub_year: bPubYear ? Number(bPubYear) : null,
        isbn: bIsbn.trim() || null,
        genre: bGenre.trim() || null,
        language: bLanguage.trim() || 'Português',
        rating: bRating,
        review: bReview.trim() || null,
        abandon_reason: bStatus === 'abandoned' ? bAbandonReason.trim() || null : null,
        notes: bNotes.trim() || null,
      };

      let savedBook: Book;
      if (editingBook) {
        savedBook = await api.patch<Book>(`/books/${editingBook.id}`, payload);
      } else {
        savedBook = await api.post<Book>('/books', payload);
      }

      if (pendingCoverFile && savedBook?.id) {
        const fd = new FormData();
        fd.append('file', pendingCoverFile);
        await api.upload(`/books/${savedBook.id}/cover`, fd);
      }

      pushToast({ message: editingBook ? 'Livro atualizado!' : 'Livro cadastrado na estante!', tone: 'success' });
      setBookModalOpen(false);
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao salvar livro.', tone: 'error' });
    } finally {
      setSavingBook(false);
    }
  };

  const handleQuickProgress = async (book: Book, delta: number) => {
    try {
      await api.post(`/books/${book.id}/progress`, {
        delta_pages: delta,
        medium: book.medium || 'fisico',
      });
      pushToast({ message: `+${delta} páginas em "${book.title}"`, tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao registrar avanço.', tone: 'error' });
    }
  };

  const handleDirectPageSubmit = async (book: Book) => {
    const target = Number(manualPageInput);
    if (!Number.isFinite(target)) return;
    try {
      await api.post(`/books/${book.id}/progress`, {
        to_page: target,
        medium: book.medium || 'fisico',
      });
      pushToast({ message: `Página atualizada para ${Math.min(book.total_pages, Math.max(0, Math.round(target)))}.`, tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao atualizar página.', tone: 'error' });
    }
  };

  const handleImportFuvestReadings = async () => {
    if (!overview || importingFuvestBooks) return;
    setImportingFuvestBooks(true);
    try {
      const existingTitles = new Set((overview.books ?? []).map((b) => normalizeWorkTitle(b.title)));
      const purposeLabel = 'Obra obrigatória FUVEST 2027';
      let createdCount = 0;
      for (const work of FUVEST_LITERARY_WORKS) {
        if (existingTitles.has(normalizeWorkTitle(work.title))) continue;
        await api.post<Book>('/books', {
          title: work.title,
          author: work.author,
          pub_year: work.year,
          genre: work.genre,
          language: 'Português',
          subject_id: overview.leituraSubjectId || null,
          total_pages: 160,
          current_page: 0,
          progress_unit: 'pages',
          status: 'want',
          purpose: purposeLabel,
          purposes: [purposeLabel],
          medium: 'fisico',
          is_required: true,
          color: work.color,
          notes: `${work.contextNote} Temas: ${work.themes.join(', ')}. (Ajuste o total de páginas conforme a sua edição.)`,
        });
        existingTitles.add(normalizeWorkTitle(work.title));
        createdCount += 1;
      }

      if (createdCount === 0) {
        pushToast({
          message: 'Todas as 9 obras obrigatórias da FUVEST 2027 já estão na sua estante.',
          tone: 'info',
        });
      } else {
        pushToast({
          message: `${createdCount} obra(s) obrigatória(s) da FUVEST 2027 importada(s) para sua estante!`,
          tone: 'success',
        });
        setTab('shelf');
        bumpData();
      }
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao importar leituras da FUVEST 2027.', tone: 'error' });
    } finally {
      setImportingFuvestBooks(false);
    }
  };

  const handleDeleteBook = async (book: Book) => {
    try {
      await api.del(`/books/${book.id}`);
      if (detailBookId === book.id) setDetailBookId(null);
      pushToast({ message: `"${book.title}" movido para a lixeira.`, tone: 'info' });
      bumpData();
    } catch {
      // ignore
    }
  };

  const handleAddCustomPurpose = async () => {
    const clean = newPurposeName.trim();
    if (clean.length < 2) return;
    try {
      const created = await api.post<ReadingPurposePreset>('/reading/purposes', {
        name: clean,
        color: newPurposeColor,
      });
      setNewPurposeName('');
      setBPurposes((prev) => (prev.includes(created.name) ? prev : [...prev, created.name]));
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao criar finalidade.', tone: 'error' });
    }
  };

  const handleCreateHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hlBookId || !hlQuote.trim()) return;
    try {
      await api.post('/reading/highlights', {
        book_id: hlBookId,
        page: hlPage ? Number(hlPage) : null,
        chapter: hlChapter.trim() || null,
        quote: hlQuote.trim(),
        note: hlNote.trim() || null,
        axis_id: hlAxisId ? Number(hlAxisId) : null,
        tags: hlTagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setHlModalOpen(false);
      setHlQuote('');
      setHlNote('');
      setHlPage('');
      setHlChapter('');
      setHlTagsText('');
      pushToast({ message: 'Destaque registrado!', tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao salvar destaque.', tone: 'error' });
    }
  };

  const handleConvertHighlight = async (hl: BookHighlight) => {
    try {
      const res = await api.post<{ repertoire: Repertoire; alreadyExisted: boolean }>(
        `/reading/highlights/${hl.id}/to-repertoire`,
        { axis_id: hl.axis_id ?? undefined }
      );
      pushToast({
        message: res.alreadyExisted
          ? 'Este destaque já possui um repertório vinculado!'
          : `Repertório "${res.repertoire.title}" criado em ${res.repertoire.axis_name || 'Eixo Temático'}!`,
        tone: 'success',
        actionLabel: 'Abrir Repertórios',
        onAction: () => navigate(`/repertorios?axisId=${res.repertoire.axis_id}`),
      });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao converter destaque.', tone: 'error' });
    }
  };

  const openStopReadingModal = () => {
    if (!runningTimer) return;
    const book = overview?.books.find((b) => b.id === runningTimer.book_id);
    setStopEndPage(String(book?.current_page ?? runningTimer.book_current_page ?? 0));
    setStopMedium((book?.medium ?? runningTimer.book_medium ?? 'fisico') as ReadingMedium);
    setStopFocus(4);
    setStopPlace('');
    setStopNote('');
    setStopHighlight('');
    setStopReadingModalOpen(true);
  };

  const handleConfirmStopReading = async (e: React.FormEvent) => {
    e.preventDefault();
    setStoppingTimer(true);
    try {
      await stopTimer({
        book_end_page: stopEndPage !== '' ? Number(stopEndPage) : null,
        book_medium: stopMedium,
        book_focus: stopFocus,
        book_place: stopPlace.trim() || null,
        book_note: stopNote.trim() || null,
        book_highlight: stopHighlight.trim() || null,
        save_to_reading_session: true,
      });
      setStopReadingModalOpen(false);
      bumpData();
    } finally {
      setStoppingTimer(false);
    }
  };

  const handlePrintReadingReport = () => {
    if (!overview) return;
    const k = overview.kpis;
    const rowsHtml = overview.books
      .map(
        (b) => `
        <tr>
          <td><strong>${b.title}</strong>${b.author ? `<br/><small>${b.author}</small>` : ''}</td>
          <td>${STATUS_LABELS[b.status]}</td>
          <td>${b.current_page}/${b.total_pages} (${b.pace.percent}%)</td>
          <td>${READING_MEDIA_META[b.medium || 'fisico']?.short || 'Físico'}</td>
          <td>${(b.purposes && b.purposes.length > 0 ? b.purposes : [b.purpose || '—']).join(', ')}</td>
          <td>${formatHM(b.total_sec ?? 0)}</td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório de Leituras — Nexo</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #18181b; padding: 28px; max-width: 960px; margin: 0 auto; }
    h1 { font-size: 22px; margin: 0 0 6px; }
    .meta { color: #52525b; font-size: 13px; margin-bottom: 20px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 22px; }
    .kpi { border: 1px solid #e4e4e7; border-radius: 10px; padding: 10px 12px; }
    .kpi .v { font-size: 18px; font-weight: 700; }
    .kpi .l { font-size: 11px; color: #52525b; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e4e4e7; }
    th { background: #f4f4f5; font-weight: 600; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>Relatório Completo de Leituras</h1>
  <div class="meta">Gerado em ${formatDateBR(overview.todayIso)} · Sequência ativa: ${k.currentStreak} dias (Recorde: ${k.bestStreak}d)</div>
  <div class="kpis">
    <div class="kpi"><div class="v">${k.done}/${k.totalBooks}</div><div class="l">Concluídos / Estante</div></div>
    <div class="kpi"><div class="v">${k.totalPagesReadOverall}</div><div class="l">Páginas lidas</div></div>
    <div class="kpi"><div class="v">${formatHM(k.secTotal)}</div><div class="l">Tempo cronometrado</div></div>
    <div class="kpi"><div class="v">${k.avgPagesPerHour ?? '—'} pág/h</div><div class="l">Velocidade média</div></div>
  </div>
  <table>
    <thead><tr><th>Obra</th><th>Status</th><th>Progresso</th><th>Formato</th><th>Finalidade</th><th>Tempo</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

    const iframe = printFrameRef.current;
    if (iframe && iframe.contentWindow) {
      iframe.srcdoc = html;
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `relatorio-leituras-${overview.todayIso}.html`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
        }
      }, 250);
    }
  };

  const todayIso = overview?.todayIso || computeStudyDay(Date.now(), Number(settings.rolloverHour ?? 5));

  const filteredBooks = useMemo(() => {
    if (!overview) return [];
    const q = searchQ.trim().toLowerCase();
    return overview.books.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (mediumFilter !== 'all' && (b.medium || 'fisico') !== mediumFilter) return false;
      if (purposeFilter !== 'all') {
        const list = b.purposes && b.purposes.length > 0 ? b.purposes : b.purpose ? [b.purpose] : [];
        if (!list.includes(purposeFilter)) return false;
      }
      if (q) {
        const hay = `${b.title} ${b.author || ''} ${b.genre || ''} ${b.purpose || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview, searchQ, statusFilter, purposeFilter, mediumFilter]);

  const filteredHighlights = useMemo(() => {
    if (!overview) return [];
    return overview.highlights.filter((h) => {
      if (hlBookFilter !== 'all' && String(h.book_id) !== hlBookFilter) return false;
      if (hlAxisFilter !== 'all' && String(h.axis_id ?? '') !== hlAxisFilter) return false;
      return true;
    });
  }, [overview, hlBookFilter, hlAxisFilter]);

  const readingBooks = useMemo(
    () => (overview?.books ?? []).filter((b) => b.status === 'reading'),
    [overview]
  );

  const requiredOrLoanBooks = useMemo(
    () =>
      (overview?.books ?? []).filter(
        (b) => b.is_required || Boolean(b.deadline) || Boolean(b.loan_due)
      ),
    [overview]
  );

  const activeBookForTimer = useMemo(() => {
    if (!overview) return null;
    if (runningTimer?.book_id) {
      return overview.books.find((b) => b.id === runningTimer.book_id) ?? null;
    }
    return overview.books.find((b) => b.id === selectedTimerBookId) ?? overview.books[0] ?? null;
  }, [overview, runningTimer, selectedTimerBookId]);

  const renderBookCover = (book: Book, sizeClass = 'w-16 h-24') => {
    if (book.cover_path) {
      return (
        <div className={`${sizeClass} rounded-xl overflow-hidden shrink-0 border border-[var(--border-hairline)] bg-[var(--surface-2)] shadow-sm`}>
          <ApiFileImage
            key={`${book.cover_path}-${book.updated_at}`}
            apiPath={`/api/books/${book.id}/cover?v=${book.updated_at}`}
            alt={book.title}
            className="w-full h-full object-cover"
          />
        </div>
      );
    }
    return (
      <div
        className={`${sizeClass} rounded-xl shrink-0 border border-white/15 p-2 flex flex-col justify-between text-white shadow-sm select-none overflow-hidden`}
        style={generateBookCoverStyle(book.title, book.color)}
      >
        <div className="text-[9px] font-semibold uppercase tracking-wider opacity-80 truncate">
          {book.author || 'Leitura'}
        </div>
        <div className="text-[11px] font-display font-bold leading-tight line-clamp-3">
          {book.title}
        </div>
      </div>
    );
  };

  if (loading && !overview) {
    return (
      <div className="space-y-4 py-8">
        <div className="h-10 w-56 rounded-2xl bg-[var(--surface-2)] animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-[22px] liquid-glass animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hidden iframe for crisp local print report */}
      <iframe ref={printFrameRef} title="Relatório de Leituras" className="hidden" />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">Leituras & Acervo</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {overview?.kpis.reading ?? 0} em andamento · {overview?.kpis.done ?? 0} concluídos · {overview?.kpis.pagesToday ?? 0} págs hoje · {overview?.kpis.currentStreak ?? 0}d seguidos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={importingFuvestBooks || !overview}
            onClick={handleImportFuvestReadings}
            className="px-3.5 py-2 rounded-full liquid-glass border border-[#F59E0B]/35 text-xs font-semibold text-[#D97706] dark:text-[#FBBF24] inline-flex items-center gap-1.5 hover:bg-[#F59E0B]/10 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <BookMarked className="w-3.5 h-3.5" />
            <span>{importingFuvestBooks ? 'Importando...' : 'Importar leituras obrigatórias da FUVEST 2027'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrintReadingReport}
            className="px-3.5 py-2 rounded-full liquid-glass text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir relatório</span>
          </button>
          <button
            type="button"
            onClick={openCreateBookModal}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo livro</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs + Goal Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPills
          groupId="readings-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'today', label: 'Hoje' },
            { value: 'shelf', label: `Estante (${overview?.kpis.totalBooks ?? 0})` },
            { value: 'timer', label: runningTimer?.book_id ? 'Timer Ativo' : 'Timer' },
            { value: 'highlights', label: `Destaques (${overview?.kpis.highlightsCount ?? 0})` },
            { value: 'stats', label: 'Estatísticas' },
            { value: 'goals', label: 'Metas & Prazos' },
          ]}
        />

        <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none px-3 py-1.5 rounded-full liquid-glass">
          <input
            type="checkbox"
            checked={Boolean(overview?.readingCountsTowardStudyGoal ?? true)}
            onChange={(e) => {
              updateSettings({ readingCountsTowardStudyGoal: e.target.checked }).then(bumpData);
            }}
          />
          <span>Somar tempo de leitura nas metas globais</span>
        </label>
      </div>

      {/* ==================== TAB: HOJE ==================== */}
      {tab === 'today' && overview && (
        <div className="space-y-6">
          {/* Today KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[20px] liquid-glass p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">Páginas hoje</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">{overview.kpis.pagesToday}</div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">{overview.kpis.pagesWeek} na semana · {overview.kpis.pagesMonth} no mês</div>
            </div>
            <div className="rounded-[20px] liquid-glass p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">Tempo lido</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">{formatHM(overview.kpis.secToday)}</div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">{formatHM(overview.kpis.secTotal)} acumulados</div>
            </div>
            <div className="rounded-[20px] liquid-glass p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">Ritmo médio</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">
                {overview.kpis.avgPagesPerHour ? `${overview.kpis.avgPagesPerHour} pág/h` : '—'}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">{overview.kpis.highlightsCount} destaques salvos</div>
            </div>
            <div className="rounded-[20px] liquid-glass p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">Sequência de leitura</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1 flex items-center gap-1.5">
                <Flame className="w-5 h-5 text-[var(--accent)]" />
                {overview.kpis.currentStreak}d
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">Recorde: {overview.kpis.bestStreak} dias</div>
            </div>
          </div>

          {/* Coach Insights */}
          {overview.coachInsights.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {overview.coachInsights.slice(0, 4).map((ins) => (
                <div
                  key={ins.id}
                  className={`rounded-2xl liquid-glass p-3.5 border-l-4 ${
                    ins.tone === 'warning'
                      ? 'border-l-[var(--semantic-warning)]'
                      : ins.tone === 'success'
                        ? 'border-l-[var(--semantic-success)]'
                        : 'border-l-[var(--accent)]'
                  }`}
                >
                  <div className="text-xs font-semibold">{ins.title}</div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">{ins.text}</p>
                </div>
              ))}
            </div>
          )}

          {/* Em Andamento */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold">Leituras em andamento</h2>
              <button
                type="button"
                onClick={() => setTab('shelf')}
                className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 hover:underline"
              >
                Ver toda estante <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {readingBooks.length === 0 ? (
              <div className="rounded-[22px] liquid-glass p-8 text-center space-y-3">
                <BookOpen className="w-8 h-8 mx-auto text-[var(--text-tertiary)]" />
                <p className="text-sm font-medium">Nenhum livro marcado como "Lendo" no momento.</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Cadastre uma obra literária, livro de repertório ou leitura de lazer para registrar páginas e tempo.
                </p>
                <button
                  type="button"
                  onClick={openCreateBookModal}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Cadastrar primeiro livro
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {readingBooks.map((book) => {
                  const pct = book.pace.percent;
                  const MediumIcon = MEDIUM_ICON_MAP[book.medium || 'fisico'] ?? BookOpen;
                  const isTimerOnThis = runningTimer?.book_id === book.id;
                  return (
                    <div key={book.id} className="rounded-[22px] liquid-glass p-4 flex gap-4">
                      <button type="button" onClick={() => setDetailBookId(book.id)} className="shrink-0 text-left">
                        {renderBookCover(book, 'w-20 h-28')}
                      </button>

                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setDetailBookId(book.id)}
                              className="text-left min-w-0 hover:text-[var(--accent)] transition-colors"
                            >
                              <h3 className="text-sm font-display font-bold truncate">{book.title}</h3>
                              <p className="text-xs text-[var(--text-secondary)] truncate">
                                {[book.author, READING_MEDIA_META[book.medium || 'fisico']?.short, book.purpose].filter(Boolean).join(' · ')}
                              </p>
                            </button>
                            <button
                              type="button"
                              aria-label={`Editar ${book.title}`}
                              onClick={() => openEditBookModal(book)}
                              className="p-1.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] shrink-0"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Progress bar */}
                          <div className="mt-2.5 space-y-1">
                            <div className="flex items-center justify-between text-xs font-mono-tabular">
                              <span>
                                Pág. <strong>{book.current_page}</strong> / {book.total_pages}
                              </span>
                              <span className="font-semibold text-[var(--accent)]">{pct}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{ width: `${pct}%`, backgroundColor: book.color || 'var(--accent)' }}
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-tertiary)]">
                              <span className="inline-flex items-center gap-1">
                                <MediumIcon className="w-3 h-3" /> {READING_MEDIA_META[book.medium || 'fisico']?.short}
                              </span>
                              <span>·</span>
                              <span className="font-mono-tabular">{formatHM(book.total_sec ?? 0)} lidos</span>
                              {book.pace.pagesPerDayNeeded !== null && (
                                <>
                                  <span>·</span>
                                  <span className={book.pace.overdue ? 'text-[var(--semantic-error)] font-semibold' : ''}>
                                    Meta: {book.pace.pagesPerDayNeeded} pág/dia
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Quick Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            {[5, 10, 20].map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => handleQuickProgress(book, d)}
                                className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-mono-tabular font-semibold whitespace-nowrap"
                              >
                                +{d}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {isTimerOnThis ? (
                              <button
                                type="button"
                                onClick={() => setTab('timer')}
                                className="px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                <span className="font-mono-tabular">{formatHMS(elapsedSec)}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={async () => {
                                  await startTimer(book.subject_id, book.id, null, timerMode);
                                  setSelectedTimerBookId(book.id);
                                  setTab('timer');
                                }}
                                className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              >
                                <Play className="w-3.5 h-3.5" /> Ler agora
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB: ESTANTE ==================== */}
      {tab === 'shelf' && overview && (
        <div className="space-y-4">
          <div className="rounded-[20px] liquid-glass p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Buscar título, autor, gênero ou finalidade..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-2)] text-xs outline-none"
              />
            </div>

            <LiquidSelect
              ariaLabel="Filtrar status"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as 'all' | BookStatus)}
              options={[
                { value: 'all', label: 'Todos os status' },
                { value: 'reading', label: 'Lendo' },
                { value: 'want', label: 'Quero ler' },
                { value: 'paused', label: 'Pausados' },
                { value: 'done', label: 'Concluídos' },
                { value: 'abandoned', label: 'Abandonados' },
              ]}
              className="w-40"
            />

            <LiquidSelect
              ariaLabel="Filtrar finalidade"
              value={purposeFilter}
              onChange={setPurposeFilter}
              options={[
                { value: 'all', label: 'Todas finalidades' },
                ...overview.purposes.map((p) => ({ value: p.name, label: p.name })),
              ]}
              className="w-48"
            />

            <LiquidSelect
              ariaLabel="Filtrar formato"
              value={mediumFilter}
              onChange={setMediumFilter}
              options={[
                { value: 'all', label: 'Todos formatos' },
                ...READING_MEDIUM_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
              ]}
              className="w-44"
            />
          </div>

          {filteredBooks.length === 0 ? (
            <div className="rounded-[22px] liquid-glass p-10 text-center text-sm text-[var(--text-secondary)]">
              Nenhum livro encontrado com os filtros atuais.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredBooks.map((book) => {
                const pct = book.pace.percent;
                return (
                  <div key={book.id} className="rounded-[22px] liquid-glass p-4 flex flex-col justify-between gap-3">
                    <div className="flex gap-3.5">
                      <button type="button" onClick={() => setDetailBookId(book.id)} className="shrink-0">
                        {renderBookCover(book, 'w-16 h-24')}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailBookId(book.id)}
                            className="text-left min-w-0 hover:text-[var(--accent)]"
                          >
                            <h3 className="text-sm font-display font-bold truncate">{book.title}</h3>
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Editar ${book.title}`}
                              onClick={() => openEditBookModal(book)}
                              className="p-1 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Excluir ${book.title}`}
                              onClick={() => handleDeleteBook(book)}
                              className="p-1 rounded-full text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-[var(--text-secondary)] truncate">
                          {book.author || 'Autor não informado'}
                        </p>

                        <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                          {[STATUS_LABELS[book.status], READING_MEDIA_META[book.medium || 'fisico']?.short, book.purpose].filter(Boolean).join(' · ')}
                        </div>

                        {book.rating && (
                          <div className="flex items-center gap-0.5 pt-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className={`w-3 h-3 ${n <= book.rating! ? 'fill-amber-400 text-amber-400' : 'text-[var(--text-tertiary)]/40'}`}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-mono-tabular">
                        <span className="text-[var(--text-secondary)]">
                          {book.current_page}/{book.total_pages} pág
                        </span>
                        <span className="font-semibold">{pct}% · {formatHM(book.total_sec ?? 0)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: book.color || 'var(--accent)' }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleQuickProgress(book, 5)}
                          className="px-2 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-mono-tabular font-semibold"
                        >
                          +5
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickProgress(book, 15)}
                          className="px-2 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-mono-tabular font-semibold"
                        >
                          +15
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailBookId(book.id)}
                          className="px-2.5 py-1 rounded-full text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-2)]"
                        >
                          Detalhes
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await startTimer(book.subject_id, book.id, null, timerMode);
                            setSelectedTimerBookId(book.id);
                            setTab('timer');
                          }}
                          className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" /> Timer
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB: TIMER DE LEITURA ==================== */}
      {tab === 'timer' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-[24px] liquid-glass p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-display font-bold">Cronômetro Exclusivo de Leitura</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Registre sessões por obra, dispositivo usado, página parada e citação rápida.
                </p>
              </div>
              {!runningTimer && (
                <SegmentedPills
                  groupId="reading-timer-mode"
                  value={timerMode}
                  onChange={setTimerMode}
                  buttonClassName="px-3 py-1 text-xs"
                  options={[
                    { value: 'stopwatch', label: 'Cronômetro' },
                    { value: 'pomodoro', label: 'Pomodoro' },
                  ]}
                />
              )}
            </div>

            {runningTimer ? (
              <div className="space-y-5">
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-[var(--surface-2)]/70">
                  {activeBookForTimer && renderBookCover(activeBookForTimer, 'w-14 h-20')}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[var(--accent)] font-semibold uppercase tracking-wider">
                      {runningTimer.book_title ? 'Lendo agora' : `Timer ativo (${runningTimer.subject_name})`}
                    </div>
                    <div className="text-base font-display font-bold truncate">
                      {runningTimer.book_title || runningTimer.subject_name}
                    </div>
                    {activeBookForTimer && (
                      <div className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-0.5">
                        Página atual: {activeBookForTimer.current_page}/{activeBookForTimer.total_pages} · Formato: {READING_MEDIA_META[activeBookForTimer.medium || 'fisico']?.short}
                      </div>
                    )}
                  </div>
                </div>

                <div className="text-center py-4">
                  <div className="text-6xl font-mono-tabular font-semibold tracking-tight">
                    {formatHMS(elapsedSec)}
                  </div>
                  <div className="text-xs text-[var(--text-tertiary)] mt-1">
                    {runningTimer.paused_at ? 'Pausado' : 'Contando tempo de leitura'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => (runningTimer.paused_at ? resumeTimer() : pauseTimer())}
                    className="px-5 py-2.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-sm font-medium inline-flex items-center gap-2"
                  >
                    {runningTimer.paused_at ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    {runningTimer.paused_at ? 'Retomar' : 'Pausar'}
                  </button>

                  {runningTimer.book_id ? (
                    <button
                      type="button"
                      onClick={openStopReadingModal}
                      className="px-6 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-2"
                    >
                      <StopActionIcon className="w-4 h-4" />
                      Finalizar e registrar páginas
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => stopTimer()}
                      className="px-6 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-2"
                    >
                      <StopActionIcon className="w-4 h-4" />
                      Finalizar sessão
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setFocusModeOpen(true)}
                    className="px-4 py-2.5 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
                  >
                    Modo foco
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {overview.books.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-[var(--surface-2)]/60 text-center space-y-2">
                    <p className="text-sm font-medium">Cadastre um livro primeiro para iniciar o timer de leitura.</p>
                    <button
                      type="button"
                      onClick={openCreateBookModal}
                      className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                    >
                      Cadastrar livro
                    </button>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Selecione o livro para cronometrar</label>
                      <LiquidSelect
                        ariaLabel="Selecionar livro para timer"
                        value={String(selectedTimerBookId || overview.books[0]?.id || '')}
                        onChange={(v) => setSelectedTimerBookId(Number(v))}
                        options={overview.books.map((b) => ({
                          value: String(b.id),
                          label: `${b.title} (${b.current_page}/${b.total_pages} pág)`,
                        }))}
                        className="w-full"
                      />
                    </div>

                    {activeBookForTimer && (
                      <div className="flex items-center gap-4 p-4 rounded-2xl bg-[var(--surface-2)]/65">
                        {renderBookCover(activeBookForTimer, 'w-14 h-20')}
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold truncate">{activeBookForTimer.title}</div>
                          <div className="text-xs text-[var(--text-secondary)] truncate">
                            {[activeBookForTimer.author, READING_MEDIA_META[activeBookForTimer.medium || 'fisico']?.label, activeBookForTimer.purpose].filter(Boolean).join(' · ')}
                          </div>
                          <div className="text-xs font-mono-tabular text-[var(--text-tertiary)] mt-1">
                            Progresso: {activeBookForTimer.current_page}/{activeBookForTimer.total_pages} pág ({activeBookForTimer.pace.percent}%)
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => startTimer(activeBookForTimer.subject_id, activeBookForTimer.id, null, timerMode)}
                          className="px-5 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 shrink-0"
                        >
                          <Play className="w-4 h-4" /> Iniciar Leitura
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Recent reading sessions */}
          <div className="lg:col-span-5 rounded-[24px] liquid-glass p-5 space-y-3">
            <h3 className="text-sm font-display font-bold">Sessões recentes de leitura</h3>
            {overview.recentSessions.length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)] py-6 text-center">
                Nenhuma sessão cronometrada ainda. Inicie o timer em um livro para medir páginas/hora.
              </p>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {overview.recentSessions.slice(0, 12).map((s) => {
                  const bk = overview.books.find((b) => b.id === s.book_id);
                  return (
                    <div key={s.id} className="p-3 rounded-xl bg-[var(--surface-2)]/70 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{bk?.title || `Livro #${s.book_id}`}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {formatDateBR(s.study_day)} · {READING_MEDIA_META[s.medium]?.short}
                          {s.pages_read > 0 ? ` · +${s.pages_read} pág` : ''}
                          {s.place ? ` · ${s.place}` : ''}
                        </div>
                      </div>
                      <span className="text-xs font-mono-tabular font-semibold text-[var(--accent)] shrink-0">
                        {formatHM(s.duration_sec)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB: DESTAQUES ==================== */}
      {tab === 'highlights' && overview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] liquid-glass p-3.5">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <LiquidSelect
                ariaLabel="Filtrar livro dos destaques"
                value={hlBookFilter}
                onChange={setHlBookFilter}
                options={[
                  { value: 'all', label: 'Todos os livros' },
                  ...overview.books.map((b) => ({ value: String(b.id), label: b.title })),
                ]}
                className="w-52"
              />
              <LiquidSelect
                ariaLabel="Filtrar eixo dos destaques"
                value={hlAxisFilter}
                onChange={setHlAxisFilter}
                options={[
                  { value: 'all', label: 'Todos os eixos temáticos' },
                  ...overview.axes.map((a) => ({ value: String(a.id), label: a.name })),
                ]}
                className="w-52"
              />
            </div>

            <button
              type="button"
              disabled={overview.books.length === 0}
              onClick={() => {
                setHlBookId(overview.books[0]?.id ?? 0);
                setHlModalOpen(true);
              }}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Novo destaque
            </button>
          </div>

          {filteredHighlights.length === 0 ? (
            <div className="rounded-[22px] liquid-glass p-8 text-center text-sm text-[var(--text-secondary)]">
              Nenhum destaque ou citação cadastrada ainda. Salve trechos marcantes e transforme em repertórios de redação com 1 clique.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredHighlights.map((hl) => (
                <div key={hl.id} className="rounded-[22px] liquid-glass p-4 space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-[var(--accent)] truncate">
                        {hl.book_title || 'Leitura'}
                        {hl.page ? ` · p. ${hl.page}` : ''}
                        {hl.chapter ? ` · ${hl.chapter}` : ''}
                      </div>
                      <button
                        type="button"
                        aria-label="Excluir destaque"
                        onClick={async () => {
                          await api.del(`/reading/highlights/${hl.id}`);
                          bumpData();
                        }}
                        className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <blockquote className="text-sm italic leading-relaxed border-l-2 border-[var(--accent)]/60 pl-3">
                      "{hl.quote}"
                    </blockquote>
                    {hl.note && <p className="text-xs text-[var(--text-secondary)]">{hl.note}</p>}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
                    <span className="text-[11px] text-[var(--text-tertiary)] truncate">
                      {hl.axis_name || 'Sem eixo vinculado'}
                      {hl.tags.length > 0 ? ` · ${hl.tags.join(', ')}` : ''}
                    </span>
                    {hl.repertoire_id ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/repertorios?axisId=${hl.axis_id || ''}`)}
                        className="text-xs font-semibold text-[var(--semantic-success)] inline-flex items-center gap-1 hover:underline"
                      >
                        <Check className="w-3.5 h-3.5" /> No banco de repertórios
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleConvertHighlight(hl)}
                        className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        <Sparkles className="w-3 h-3" /> Virar repertório
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB: ESTATÍSTICAS ==================== */}
      {tab === 'stats' && overview && (
        <div className="space-y-6">
          {/* Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { l: 'Concluídos', v: `${overview.kpis.done}` },
              { l: 'Páginas (mês)', v: `${overview.kpis.pagesMonth}` },
              { l: 'Páginas (ano)', v: `${overview.kpis.pagesYear}` },
              { l: 'Tempo total', v: formatHM(overview.kpis.secTotal) },
              { l: 'Velocidade', v: overview.kpis.avgPagesPerHour ? `${overview.kpis.avgPagesPerHour} p/h` : '—' },
              { l: 'Conversões', v: `${overview.kpis.highlightsConvertedCount}/${overview.kpis.highlightsCount}` },
            ].map((item) => (
              <div key={item.l} className="rounded-2xl liquid-glass p-3.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">{item.l}</div>
                <div className="text-lg font-mono-tabular font-bold mt-0.5">{item.v}</div>
              </div>
            ))}
          </div>

          {/* 30d Pages Bar Chart */}
          <div className="rounded-[22px] liquid-glass p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold">Ritmo diário de páginas (últimos 30 dias)</h3>
              <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                {overview.kpis.activeDaysTotal} dias ativos no total
              </span>
            </div>
            <div className="h-36 flex items-end gap-1">
              {(() => {
                const maxPages = Math.max(10, ...overview.dailySeries30d.map((d) => d.pages));
                return overview.dailySeries30d.map((d) => {
                  const hPct = d.pages > 0 ? Math.max(8, Math.round((d.pages / maxPages) * 100)) : 3;
                  return (
                    <div
                      key={d.date}
                      title={`${formatDateBR(d.date)}: ${d.pages} pág (${d.minutes} min)`}
                      className="flex-1 flex flex-col items-center justify-end h-full group"
                    >
                      <div
                        className="w-full rounded-t-md transition-all"
                        style={{
                          height: `${hPct}%`,
                          backgroundColor: d.pages > 0 ? 'var(--accent)' : 'var(--surface-2)',
                          opacity: d.pages > 0 ? 0.9 : 0.6,
                        }}
                      />
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Breakdown by Medium & Purpose */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-[22px] liquid-glass p-5 space-y-3">
              <h3 className="text-sm font-display font-bold">Leitura por Formato / Dispositivo</h3>
              {overview.byMediumBooks.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)]">Sem dados suficientes.</p>
              ) : (
                <div className="space-y-2.5">
                  {overview.byMediumBooks.map((m) => (
                    <div key={m.medium} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">
                          {READING_MEDIA_META[m.medium as ReadingMedium]?.label || m.medium}
                        </span>
                        <span className="font-mono-tabular text-[var(--text-secondary)]">
                          {m.booksCount} obras · {m.pages} pág · {formatHM(m.sec)}
                          {m.pagesPerHour ? ` · ${m.pagesPerHour} p/h` : ''}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{
                            width: `${Math.min(100, Math.round((m.pages / Math.max(1, overview.kpis.totalPagesReadOverall)) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-[22px] liquid-glass p-5 space-y-3">
              <h3 className="text-sm font-display font-bold">Leitura por Finalidade</h3>
              {overview.byPurposeBooks.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)]">Sem dados suficientes.</p>
              ) : (
                <div className="space-y-2.5">
                  {overview.byPurposeBooks.map((p) => (
                    <div key={p.purpose} className="p-3 rounded-xl bg-[var(--surface-2)]/70 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold truncate">{p.purpose}</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                        {p.doneCount}/{p.booksCount} obras · {p.pages} pág · {formatHM(p.sec)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 90-day Reading Heatmap */}
          <div className="rounded-[22px] liquid-glass p-5 space-y-3">
            <h3 className="text-sm font-display font-bold">Consistência nos últimos 90 dias</h3>
            <div className="flex flex-wrap gap-1.5">
              {overview.heatmap.map((cell) => {
                const colors = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-5)'];
                return (
                  <div
                    key={cell.date}
                    title={`${formatDateBR(cell.date)}: ${cell.pages} páginas · ${cell.minutes} min`}
                    className="w-3.5 h-3.5 rounded-[4px]"
                    style={{ backgroundColor: colors[cell.level] }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB: METAS & PRAZOS ==================== */}
      {tab === 'goals' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-[22px] liquid-glass p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold">Obras Obrigatórias, Prazos & Empréstimos</h3>
              <span className="text-xs text-[var(--text-tertiary)]">Devoluções sincronizam com a Agenda</span>
            </div>
            {requiredOrLoanBooks.length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)] py-6 text-center">
                Nenhuma obra com prazo, meta obrigatória ou empréstimo configurado.
              </p>
            ) : (
              <div className="space-y-2.5">
                {requiredOrLoanBooks.map((b) => (
                  <div key={b.id} className="p-3.5 rounded-2xl bg-[var(--surface-2)]/70 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{b.title}</div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {b.deadline ? `Meta até ${formatDateBR(b.deadline)} (${b.pace.pagesPerDayNeeded ?? 0} pág/dia)` : ''}
                        {b.loan_due ? ` · Devolver em ${formatDateBR(b.loan_due)}${b.loan_from ? ` (${b.loan_from})` : ''}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditBookModal(b)}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] text-xs font-medium shrink-0"
                    >
                      Ajustar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Purposes Preset Manager */}
          <div className="lg:col-span-5 rounded-[22px] liquid-glass p-5 space-y-3">
            <h3 className="text-sm font-display font-bold">Finalidades de Leitura</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={newPurposeName}
                onChange={(e) => setNewPurposeName(e.target.value)}
                placeholder="Ex: Obra obrigatória USP, Crônicas..."
                className="flex-1 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs outline-none"
              />
              <button
                type="button"
                onClick={handleAddCustomPurpose}
                className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold shrink-0"
              >
                Adicionar
              </button>
            </div>
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {overview.purposes.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface-2)]/65 text-xs">
                  <span className="flex items-center gap-2 truncate">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <span className="truncate">{p.name}</span>
                  </span>
                  {!p.is_system && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.del(`/reading/purposes/${p.id}`);
                        bumpData();
                      }}
                      className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CADASTRAR / EDITAR LIVRO ==================== */}
      <SpringModal
        open={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        ariaLabel={editingBook ? 'Editar livro' : 'Novo livro'}
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-2xl rounded-[24px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveBook} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-display font-bold">{editingBook ? 'Editar livro' : 'Cadastrar novo livro'}</h3>
            <button type="button" onClick={() => setBookModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Cover Upload + Essential Info */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex flex-col items-center gap-2 shrink-0">
              {pendingCoverPreview ? (
                <img src={pendingCoverPreview} alt="Prévia capa" className="w-24 h-36 rounded-xl object-cover border border-[var(--border-hairline)]" />
              ) : editingBook?.cover_path ? (
                <ApiFileImage
                  apiPath={`/api/books/${editingBook.id}/cover?v=${editingBook.updated_at}`}
                  alt={editingBook.title}
                  className="w-24 h-36 rounded-xl object-cover border border-[var(--border-hairline)]"
                />
              ) : (
                <div
                  className="w-24 h-36 rounded-xl border border-white/15 p-2 flex flex-col justify-between text-white"
                  style={generateBookCoverStyle(bTitle || 'Novo Livro', bColor)}
                >
                  <ImageIcon className="w-4 h-4 opacity-70" />
                  <span className="text-[11px] font-bold leading-tight line-clamp-3">{bTitle || 'Capa automática'}</span>
                </div>
              )}
              <label className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1">
                <Upload className="w-3 h-3" /> Subir capa
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleCoverFilePick} />
              </label>
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Título *</label>
                <input
                  type="text"
                  required
                  value={bTitle}
                  onChange={(e) => setBTitle(e.target.value)}
                  placeholder="Ex: Vidas Secas, A Utopia, 1984..."
                  className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Autor(a)</label>
                <input
                  type="text"
                  value={bAuthor}
                  onChange={(e) => setBAuthor(e.target.value)}
                  placeholder="Opcional"
                  className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Total de páginas *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={bTotalPages}
                  onChange={(e) => setBTotalPages(e.target.value)}
                  className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Página atual</label>
                <input
                  type="number"
                  min={0}
                  value={bCurrentPage}
                  onChange={(e) => setBCurrentPage(e.target.value)}
                  className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Por onde está lendo</label>
                <LiquidSelect
                  ariaLabel="Formato de leitura"
                  value={bMedium}
                  onChange={(v) => setBMedium(v as ReadingMedium)}
                  options={READING_MEDIUM_OPTIONS.map((m) => ({ value: m.value, label: m.label }))}
                  className="w-full"
                />
              </div>
            </div>
          </div>

          {/* Status & Purposes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Situação</label>
              <LiquidSelect
                ariaLabel="Situação da leitura"
                value={bStatus}
                onChange={(v) => setBStatus(v as BookStatus)}
                options={[
                  { value: 'reading', label: 'Lendo agora' },
                  { value: 'want', label: 'Quero ler' },
                  { value: 'paused', label: 'Pausado' },
                  { value: 'done', label: 'Concluído' },
                  { value: 'abandoned', label: 'Abandonado' },
                ]}
                className="w-full"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria no Timer (opcional)</label>
              <LiquidSelect
                ariaLabel="Matéria vinculada"
                value={String(bSubjectId || overview?.leituraSubjectId || '')}
                onChange={(v) => setBSubjectId(Number(v))}
                options={subjects.map((s) => ({ value: String(s.id), label: s.name }))}
                className="w-full"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Finalidade da leitura (pode marcar mais de uma)</label>
            <div className="flex flex-wrap gap-1.5">
              {(overview?.purposes ?? []).map((p) => {
                const selected = bPurposes.includes(p.name);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setBPurposes((prev) => (prev.includes(p.name) ? prev.filter((x) => x !== p.name) : [...prev, p.name]))
                    }
                    className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>

          <ColorPicker label="Cor da estante / fallback" value={bColor} onChange={setBColor} presets={SUBJECT_COLOR_PALETTE.slice(0, 8)} />

          <button
            type="button"
            onClick={() => setShowExtraBookFields((v) => !v)}
            className="text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            {showExtraBookFields ? 'Ocultar detalhes extras' : '+ Adicionar prazo, empréstimo, eixos temáticos, avaliação e ISBN'}
          </button>

          {showExtraBookFields && (
            <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Prazo / Meta até</label>
                  <LiquidDatePicker
                    compact
                    ariaLabel="Prazo / Meta até"
                    value={bDeadline}
                    onChange={(iso) => setBDeadline(iso)}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Meta diária (págs)</label>
                  <input type="number" min={1} value={bDailyGoalPages} onChange={(e) => setBDailyGoalPages(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
                </div>
                <label className="flex items-center gap-2 text-xs pt-5 cursor-pointer">
                  <input type="checkbox" checked={bIsRequired} onChange={(e) => setBIsRequired(e.target.checked)} />
                  Obra obrigatória de vestibular
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Emprestado de (biblioteca/pessoa)</label>
                  <input type="text" value={bLoanFrom} onChange={(e) => setBLoanFrom(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Data de devolução (vai para a Agenda)</label>
                  <LiquidDatePicker
                    compact
                    ariaLabel="Data de devolução"
                    value={bLoanDue}
                    onChange={(iso) => setBLoanDue(iso)}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Gênero / Área</label>
                  <input type="text" value={bGenre} onChange={(e) => setBGenre(e.target.value)} placeholder="Romance, Ensaio..." className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Editora</label>
                  <input type="text" value={bPublisher} onChange={(e) => setBPublisher(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Avaliação (1–5)</label>
                  <div className="flex items-center gap-1 pt-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button type="button" key={n} onClick={() => setBRating(bRating === n ? null : n)}>
                        <Star className={`w-4 h-4 ${bRating && n <= bRating ? 'fill-amber-400 text-amber-400' : 'text-[var(--text-tertiary)]'}`} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Eixos temáticos relacionados</label>
                <div className="flex flex-wrap gap-1.5">
                  {(overview?.axes ?? []).map((ax) => {
                    const active = bAxes.includes(ax.id);
                    return (
                      <button
                        key={ax.id}
                        type="button"
                        onClick={() => setBAxes((prev) => (prev.includes(ax.id) ? prev.filter((x) => x !== ax.id) : [...prev, ax.id]))}
                        className={`px-2.5 py-1 rounded-full text-[11px] border ${
                          active ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold' : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
                        }`}
                      >
                        {ax.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Notas / Resenha</label>
                <textarea rows={2} value={bNotes} onChange={(e) => setBNotes(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] p-2.5 text-xs" />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBookModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">
              Cancelar
            </button>
            <button type="submit" disabled={savingBook} className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
              {savingBook ? 'Salvando...' : 'Salvar livro'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== MODAL: DETALHES DO LIVRO ==================== */}
      <SpringModal
        open={Boolean(detailBookId && bookDetail)}
        onClose={() => setDetailBookId(null)}
        ariaLabel="Detalhes do livro"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-3xl rounded-[26px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        {bookDetail && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex gap-4 min-w-0">
                {renderBookCover(bookDetail.book, 'w-24 h-36')}
                <div className="min-w-0 space-y-1.5">
                  <h3 className="text-xl font-display font-bold">{bookDetail.book.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {[bookDetail.book.author, bookDetail.book.publisher, bookDetail.book.pub_year].filter(Boolean).join(' · ') || 'Obra cadastrada'}
                  </p>
                  <div className="text-xs text-[var(--text-tertiary)]">
                    {STATUS_LABELS[bookDetail.book.status]} · {READING_MEDIA_META[bookDetail.book.medium || 'fisico']?.label}
                    {bookDetail.avgPagesPerHour ? ` · ${bookDetail.avgPagesPerHour} pág/h` : ''}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await startTimer(bookDetail.book.subject_id, bookDetail.book.id, null, timerMode);
                        setDetailBookId(null);
                        setTab('timer');
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" /> Iniciar timer neste livro
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDetailBookId(null);
                        openEditBookModal(bookDetail.book);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editar
                    </button>
                  </div>
                </div>
              </div>
              <button type="button" onClick={() => setDetailBookId(null)} className="p-2 rounded-full hover:bg-[var(--surface-2)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Direct Page Updater */}
            <div className="rounded-2xl bg-[var(--surface-2)]/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 flex-1 min-w-[200px]">
                <div className="flex items-center justify-between text-xs font-mono-tabular">
                  <span>Progresso: {bookDetail.book.current_page} / {bookDetail.book.total_pages} páginas</span>
                  <span className="font-bold text-[var(--accent)]">{bookDetail.pace.percent}%</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-1)] overflow-hidden">
                  <div className="h-full bg-[var(--accent)] rounded-full" style={{ width: `${bookDetail.pace.percent}%` }} />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={bookDetail.book.total_pages}
                  value={manualPageInput}
                  onChange={(e) => setManualPageInput(e.target.value)}
                  className="w-20 rounded-xl bg-[var(--surface-1)] px-2.5 py-1.5 text-xs font-mono-tabular"
                />
                <button
                  type="button"
                  onClick={() => handleDirectPageSubmit(bookDetail.book)}
                  className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
                >
                  Atualizar página
                </button>
              </div>
            </div>

            {/* Highlights & Timeline */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    Destaques ({bookDetail.highlights.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setHlBookId(bookDetail.book.id);
                      setHlModalOpen(true);
                    }}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    + Novo destaque
                  </button>
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {bookDetail.highlights.length === 0 ? (
                    <p className="text-xs text-[var(--text-tertiary)]">Nenhum destaque salvo neste livro.</p>
                  ) : (
                    bookDetail.highlights.map((h) => (
                      <div key={h.id} className="p-3 rounded-xl bg-[var(--surface-2)]/70 space-y-1.5 text-xs">
                        <div className="italic">"{h.quote}"</div>
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                          <span>{h.page ? `p. ${h.page}` : 'Sem pág.'}</span>
                          {!h.repertoire_id ? (
                            <button
                              type="button"
                              onClick={() => handleConvertHighlight(h)}
                              className="text-[var(--accent)] font-semibold hover:underline"
                            >
                              Virar repertório
                            </button>
                          ) : (
                            <span className="text-[var(--semantic-success)] font-semibold">Convertido</span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                  Histórico de progresso ({bookDetail.progressEvents.length})
                </h4>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {bookDetail.progressEvents.length === 0 ? (
                    <p className="text-xs text-[var(--text-tertiary)]">Nenhuma atualização registrada ainda.</p>
                  ) : (
                    bookDetail.progressEvents.map((ev) => (
                      <div key={ev.id} className="p-2.5 rounded-xl bg-[var(--surface-2)]/70 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono-tabular font-semibold">
                            p. {ev.from_page} → {ev.to_page} (+{ev.delta_pages})
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                            {formatDateBR(ev.date)} · {READING_MEDIA_META[ev.medium]?.short}
                            {ev.note ? ` · ${ev.note}` : ''}
                          </div>
                        </div>
                        {ev.duration_sec > 0 && (
                          <span className="font-mono-tabular text-[11px] text-[var(--accent)] shrink-0">
                            {formatHM(ev.duration_sec)}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </SpringModal>

      {/* ==================== MODAL: NOVO DESTAQUE ==================== */}
      <SpringModal
        open={hlModalOpen}
        onClose={() => setHlModalOpen(false)}
        ariaLabel="Novo destaque de leitura"
        zIndexClass="z-[85]"
        panelClassName="w-full max-w-lg rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleCreateHighlight} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">Salvar Destaque / Citação</h3>
            <button type="button" onClick={() => setHlModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Livro</label>
            <LiquidSelect
              ariaLabel="Livro do destaque"
              value={String(hlBookId)}
              onChange={(v) => setHlBookId(Number(v))}
              options={(overview?.books ?? []).map((b) => ({ value: String(b.id), label: b.title }))}
              className="w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Página</label>
              <input type="number" min={1} value={hlPage} onChange={(e) => setHlPage(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs font-mono-tabular" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Capítulo</label>
              <input type="text" value={hlChapter} onChange={(e) => setHlChapter(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Trecho ou citação *</label>
            <textarea required rows={3} value={hlQuote} onChange={(e) => setHlQuote(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] p-2.5 text-xs" />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Comentário / Como usar na redação</label>
            <input type="text" value={hlNote} onChange={(e) => setHlNote(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Eixo Temático</label>
              <LiquidSelect
                ariaLabel="Eixo do destaque"
                value={String(hlAxisId)}
                onChange={(v) => setHlAxisId(v ? Number(v) : '')}
                options={[
                  { value: '', label: 'Detectar automaticamente' },
                  ...(overview?.axes ?? []).map((a) => ({ value: String(a.id), label: a.name })),
                ]}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Tags (vírgula)</label>
              <input type="text" value={hlTagsText} onChange={(e) => setHlTagsText(e.target.value)} placeholder="desigualdade, estado" className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setHlModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">
              Cancelar
            </button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
              Salvar destaque
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== MODAL: FINALIZAR SESSÃO DE LEITURA ==================== */}
      <SpringModal
        open={stopReadingModalOpen}
        onClose={() => setStopReadingModalOpen(false)}
        ariaLabel="Registrar sessão de leitura"
        zIndexClass="z-[86]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleConfirmStopReading} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">Registrar Sessão de Leitura</h3>
            <button type="button" onClick={() => setStopReadingModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Parou em qual página?</label>
              <input
                type="number"
                min={0}
                value={stopEndPage}
                onChange={(e) => setStopEndPage(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Formato usado</label>
              <LiquidSelect
                ariaLabel="Formato usado na sessão"
                value={stopMedium}
                onChange={(v) => setStopMedium(v as ReadingMedium)}
                options={READING_MEDIUM_OPTIONS.map((m) => ({ value: m.value, label: m.short }))}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Foco (1–5)</label>
              <LiquidSelect
                ariaLabel="Foco"
                value={String(stopFocus)}
                onChange={(v) => setStopFocus(Number(v))}
                options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}/5` }))}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Local (opcional)</label>
              <input type="text" value={stopPlace} onChange={(e) => setStopPlace(e.target.value)} placeholder="Mesa, ônibus, biblioteca" className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Citação rápida desta leitura (opcional)</label>
            <textarea rows={2} value={stopHighlight} onChange={(e) => setStopHighlight(e.target.value)} placeholder="Se você marcar um trecho aqui, já vira Destaque automático." className="w-full rounded-xl bg-[var(--surface-2)] p-2.5 text-xs" />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Observação (opcional)</label>
            <input type="text" value={stopNote} onChange={(e) => setStopNote(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStopReadingModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">
              Cancelar
            </button>
            <button type="submit" disabled={stoppingTimer} className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
              {stoppingTimer ? 'Salvando...' : 'Confirmar e salvar'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
