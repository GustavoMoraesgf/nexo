import type { QuestionAlternative, QuestionTranscriptionStatus } from './types.ts';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export interface ParsedQuestionDraft {
  question_number: number | null;
  area: string | null;
  statement: string;
  support_text: string | null;
  alternatives: QuestionAlternative[];
  has_visual: boolean;
  page_number: number;
  status: QuestionTranscriptionStatus;
  raw_text: string;
}

const VISUAL_DEPENDENCY_RE =
  /\b(charge|tirinha|quadrinho|gr[aá]fico|tabela|mapa|figura|imagem|esquema|diagrama|ilustra[cç][aã]o|fotografia|cartograma|infogr[aá]fico|observe\s+o\s+quadro|no\s+plano\s+cartesiano|na\s+imagem\s+abaixo|a\s+partir\s+da\s+figura|o\s+esquema\s+representa)\b/i;

const BOILERPLATE_LINE_RE =
  /^(?:ENEM\s*\d{4}|(?:LC|CH|CN|MT)\s*[-–—]\s*\d[ºo]\s*dia.*|CADERNO\s+\d+.*|PROVA\s+(?:AZUL|AMARELA|BRANCA|ROSA|CINZA|LARANJA|VERDE).*|LINGUAGENS,\s*C[ÓO]DIGOS\s*E\s*SUAS\s*TECNOLOGIAS|CI[ÊE]NCIAS\s*HUMANAS\s*E\s*SUAS\s*TECNOLOGIAS|CI[ÊE]NCIAS\s*DA\s*NATUREZA\s*E\s*SUAS\s*TECNOLOGIAS|MATEM[ÁA]TICA\s*E\s*SUAS\s*TECNOLOGIAS|Quest[õo]es\s+de\s+\d+\s+a\s+\d+|P[áa]gina\s+\d+(?:\s+de\s+\d+)?|\*?\d{4}[-–]\d{2,}\*?|\*[A-Z0-9]{6,}\*|\d{1,3}\s*)$/i;

export function normalizePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl')
    .replace(/ﬅ/g, 'st')
    .replace(/ﬆ/g, 'st')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    // Junta palavras hifenizadas quebradas entre linhas (sem remover hífens com espaço ao redor)
    .replace(/([a-záéíóúâêôãõç])-\r?\n([a-záéíóúâêôãõç])/g, '$1$2');
}

/**
 * Ordena itens extraídos do PDF respeitando layout em 2 colunas (comum em provas do ENEM/simulados).
 * Itens no topo/rodapé ou span largo são tratados como faixa única; corpo em duas colunas é lido esquerda -> direita.
 */
export function layoutTextItemsToString(items: PdfTextItem[], pageWidth = 595): string {
  if (!items || items.length === 0) return '';

  const cleanItems = items
    .map((it) => ({ ...it, str: normalizePdfText(String(it.str ?? '')).replace(/\s+/g, ' ') }))
    .filter((it) => it.str.trim().length > 0);
  if (cleanItems.length === 0) return '';

  const maxX = Math.max(pageWidth, ...cleanItems.map((i) => i.x + (i.width ?? 0)));
  const midX = maxX * 0.49;

  // Detecta se há distribuição bimodal clara entre esquerda e direita
  let leftCount = 0;
  let rightCount = 0;
  for (const it of cleanItems) {
    if (it.x < midX - 25) leftCount += 1;
    else if (it.x > midX + 10) rightCount += 1;
  }
  const hasTwoColumns = leftCount >= 10 && rightCount >= 10;

  const avgHeight =
    cleanItems.reduce((acc, it) => acc + (it.height && it.height > 4 && it.height < 28 ? it.height : 10), 0) /
    cleanItems.length;
  const lineTolerance = Math.max(3.8, Math.min(7.2, avgHeight * 0.48));

  const groupColumnLines = (colItems: PdfTextItem[]): string[] => {
    const sorted = [...colItems].sort((a, b) => {
      const yDiff = b.y - a.y; // PDF Y cresce de baixo para cima
      if (Math.abs(yDiff) > lineTolerance) return yDiff;
      return a.x - b.x;
    });

    const lines: Array<{ y: number; parts: PdfTextItem[] }> = [];
    for (const item of sorted) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(lastLine.y - item.y) <= lineTolerance) {
        lastLine.parts.push(item);
      } else {
        lines.push({ y: item.y, parts: [item] });
      }
    }

    return lines
      .map((line) => {
        line.parts.sort((a, b) => a.x - b.x);
        let text = '';
        let prevEnd = -1;
        for (const p of line.parts) {
          const piece = p.str.trim();
          if (!piece) continue;
          if (!text) {
            text = piece;
          } else {
            const gap = p.x - prevEnd;
            const noSpaceBefore = /^[,.;:!?)\]]/.test(piece);
            text += gap > 2.2 ? ` ${piece}` : noSpaceBefore ? piece : ` ${piece}`;
          }
          prevEnd = p.x + (p.width ?? piece.length * 4.5);
        }
        return text.trim();
      })
      .filter(Boolean);
  };

  if (!hasTwoColumns) {
    return groupColumnLines(cleanItems).join('\n');
  }

  // Separa cabeçalho superior e rodapé inferior (faixas horizontais que atravessam a página)
  const ys = cleanItems.map((i) => i.y);
  const maxY = Math.max(...ys);
  const minY = Math.min(...ys);
  const headerThreshold = maxY - (maxY - minY) * 0.08;
  const footerThreshold = minY + (maxY - minY) * 0.06;

  const headerItems: PdfTextItem[] = [];
  const footerItems: PdfTextItem[] = [];
  const leftItems: PdfTextItem[] = [];
  const rightItems: PdfTextItem[] = [];

  for (const it of cleanItems) {
    const itemEnd = it.x + (it.width ?? 0);
    const wide = (it.width ?? 0) > maxX * 0.52;
    const spansMid = it.x < midX && itemEnd > midX + 30;
    const centered = it.x > midX * 0.72 && itemEnd < midX * 1.28;
    if ((wide && spansMid) || ((it.y >= headerThreshold) && (wide || centered))) {
      headerItems.push(it);
    } else if ((it.y <= footerThreshold) && (wide || centered)) {
      footerItems.push(it);
    } else if (it.x < midX) {
      leftItems.push(it);
    } else {
      rightItems.push(it);
    }
  }

  return [
    ...groupColumnLines(headerItems),
    ...groupColumnLines(leftItems),
    ...groupColumnLines(rightItems),
    ...groupColumnLines(footerItems),
  ].join('\n');
}

export function stripBoilerplateLines(rawText: string): string {
  return normalizePdfText(rawText)
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (BOILERPLATE_LINE_RE.test(trimmed)) return false;
      return true;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function mapQuestionNumberToEnemArea(questionNumber: number | null): 'LC' | 'CH' | 'CN' | 'MT' | null {
  if (!questionNumber || !Number.isInteger(questionNumber) || questionNumber < 1 || questionNumber > 180) {
    return null;
  }
  if (questionNumber <= 45) return 'LC';
  if (questionNumber <= 90) return 'CH';
  if (questionNumber <= 135) return 'CN';
  return 'MT';
}

export function inferAreaByKeywords(text: string): 'LC' | 'CH' | 'CN' | 'MT' | null {
  const lower = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const scores: Record<'LC' | 'CH' | 'CN' | 'MT', number> = { LC: 0, CH: 0, CN: 0, MT: 0 };

  const checks: Array<{ area: 'LC' | 'CH' | 'CN' | 'MT'; re: RegExp; weight: number }> = [
    { area: 'MT', re: /\b(equacao|funcao|probabilidade|geometria|triangulo|circunferencia|logaritmo|porcentagem|matriz|pa|pg|seno|cosseno|plano cartesiano|polinomio|area total|volume)\b/g, weight: 2 },
    { area: 'CN', re: /\b(celula|dna|rna|mitose|meiose|fotossintese|ecossistema|atomo|molecula|estequiometria|ph|acido|base|reacao|velocidade|aceleracao|forca|energia|eletrica|resistor|termodinamica|mol)\b/g, weight: 2 },
    { area: 'CH', re: /\b(revolucao|imperio|republica|ditadura|escravidao|feudalismo|iluminismo|filosofo|sociologia|cidadania|democracia|industrializacao|globalizacao|urbanizacao|clima|relevo|geopolitica)\b/g, weight: 2 },
    { area: 'LC', re: /\b(poema|cronica|romance|literatura|modernismo|linguagem|intertextualidade|metafora|coesao|texto|leitor|arte|vanguarda|lingua inglesa|grammar|english|espanol)\b/g, weight: 2 },
  ];

  for (const c of checks) {
    const matches = lower.match(c.re);
    if (matches) {
      scores[c.area] += matches.length * c.weight;
    }
  }

  const best = (Object.entries(scores) as Array<['LC' | 'CH' | 'CN' | 'MT', number]>).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : null;
}

export function detectVisualDependency(text: string): boolean {
  return VISUAL_DEPENDENCY_RE.test(text);
}

interface QuestionBoundary {
  questionNumber: number | null;
  pageNumber: number;
  lines: string[];
  languageSection?: 'ing' | 'esp' | null;
}

const EXPLICIT_QUESTION_START_RE =
  /^(?:QUEST[ÃA]O|Quest[ãa]o|Q\.?)\s*0*(\d{1,3})\b[\s.:–—-]*(.*)$/;
const NUMERIC_QUESTION_START_RE =
  /^0*(\d{1,3})\s*(?:\.|\)|[–—-])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ"“(0-9])(.*)$/;

const EXPECTED_ORDER: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];

interface AltCandidate {
  letter: 'A' | 'B' | 'C' | 'D' | 'E';
  body: string;
  explicitDelimiter: boolean;
}

function matchAlternativeLine(line: string): AltCandidate | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // 1) Formato explícito: (A) texto, A) texto, A. texto, A - texto, a) texto
  let m = /^(?:\(([A-Ea-e])\)|([A-Ea-e])\)|([A-Ea-e])\.\s+|([A-Ea-e])\s*[–—-]\s*)(.+)$/.exec(trimmed);
  if (m) {
    const letter = (m[1] || m[2] || m[3] || m[4] || '').toUpperCase() as 'A' | 'B' | 'C' | 'D' | 'E';
    const body = m[5].trim();
    if (letter && body) return { letter, body, explicitDelimiter: true };
  }

  // 2) Formato ENEM (círculo extraído como letra maiúscula + espaço): "A texto..." ou "A a partir..."
  m = /^([A-E])\s+(.+)$/.exec(trimmed);
  if (m) {
    const letter = m[1] as 'A' | 'B' | 'C' | 'D' | 'E';
    const body = m[2].trim();
    if (body.length >= 1) {
      return { letter, body, explicitDelimiter: false };
    }
  }

  // 3) Letra isolada na linha (círculo ENEM extraído antes do texto da alternativa)
  if (/^[A-E]$/.test(trimmed)) {
    return { letter: trimmed as 'A' | 'B' | 'C' | 'D' | 'E', body: '', explicitDelimiter: false };
  }

  return null;
}

/**
 * Localiza o bloco de alternativas A..E usando ancoragem sequencial:
 * Evita falsos positivos no meio do texto de apoio (ex.: "A lei...") sem descartar
 * alternativas reais que comecem com "A partir...", "A sociedade..." ou minúsculas.
 */
function findBestAlternativeSequence(lines: string[]): Map<number, AltCandidate> {
  const candidates = lines.map((l) => matchAlternativeLine(l));

  interface SeqCandidate {
    startIdx: number;
    mapping: Map<number, AltCandidate>;
    score: number;
  }

  const sequences: SeqCandidate[] = [];

  for (let start = 0; start < lines.length; start++) {
    const first = candidates[start];
    if (!first || first.letter !== 'A') continue;

    // Se for 'A texto' sem delimitador explícito e muito próximo do início sem B por perto, validamos via cadeia
    const mapping = new Map<number, AltCandidate>();
    mapping.set(start, first);
    let expectedIdx = 1; // B
    let explicitHits = first.explicitDelimiter ? 1 : 0;

    for (let j = start + 1; j < lines.length && expectedIdx < EXPECTED_ORDER.length; j++) {
      const c = candidates[j];
      if (!c) continue;
      const idx = EXPECTED_ORDER.indexOf(c.letter);
      if (idx === expectedIdx) {
        mapping.set(j, c);
        if (c.explicitDelimiter) explicitHits += 1;
        expectedIdx += 1;
      } else if (idx > expectedIdx && mapping.size >= 2) {
        // Permite pular no máximo 1 letra se uma linha OCR falhou, desde que já tenha A e B
        mapping.set(j, c);
        if (c.explicitDelimiter) explicitHits += 1;
        expectedIdx = idx + 1;
      }
    }

    // Precisa ao menos A->B ou A explícito; preferimos sequências completas (4 ou 5 letras) mais próximas do fim
    if (mapping.size >= 2 || (first.explicitDelimiter && mapping.size >= 1)) {
      const score = mapping.size * 100 + explicitHits * 15 + start * 0.05;
      sequences.push({ startIdx: start, mapping, score });
    }
  }

  if (sequences.length === 0) return new Map();

  // Escolhe a sequência de maior pontuação (comprimento A..E primeiro, depois posição mais abaixo)
  sequences.sort((a, b) => b.score - a.score);
  return sequences[0].mapping;
}

function splitStatementAndAlternatives(lines: string[]): {
  statement: string;
  support_text: string | null;
  alternatives: QuestionAlternative[];
} {
  const altHits = findBestAlternativeSequence(lines);
  const stemLines: string[] = [];
  const altMap = new Map<'A' | 'B' | 'C' | 'D' | 'E', string[]>();
  let currentAlt: 'A' | 'B' | 'C' | 'D' | 'E' | null = null;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      if (!currentAlt && stemLines.length > 0 && stemLines[stemLines.length - 1] !== '') {
        stemLines.push('');
      }
      continue;
    }

    const hit = altHits.get(i);
    if (hit) {
      currentAlt = hit.letter;
      altMap.set(currentAlt, hit.body ? [hit.body] : []);
      continue;
    }

    if (currentAlt) {
      altMap.get(currentAlt)!.push(trimmed);
    } else {
      stemLines.push(trimmed);
    }
  }

  const alternatives: QuestionAlternative[] = [];
  for (const letter of EXPECTED_ORDER) {
    const parts = altMap.get(letter);
    if (parts) {
      const text = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (text) {
        alternatives.push({ letter, text });
      }
    }
  }

  const fullStem = stemLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Separa texto base (citações, trechos literários, "Disponível em:") do comando final sem duplicar o texto
  let support_text: string | null = null;
  let statement = fullStem;

  const paragraphs = fullStem.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length >= 2) {
    const lastPara = paragraphs[paragraphs.length - 1];
    const earlier = paragraphs.slice(0, -1).join('\n\n');
    if (earlier.length >= 40 && lastPara.length >= 20) {
      support_text = earlier;
      statement = lastPara;
    }
  }

  return { statement, support_text, alternatives };
}

function normalizeForeignPref(foreignLanguage?: string | null): 'ing' | 'esp' | null {
  if (!foreignLanguage) return null;
  const lower = foreignLanguage
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (lower.includes('esp')) return 'esp';
  if (lower.includes('ing')) return 'ing';
  return null;
}

function detectLanguageCue(text: string): 'ing' | 'esp' | null {
  const lower = text.toLowerCase();
  const ingHits = (lower.match(/\b(the|and|that|with|for|from|this|have|which|their|was|were|they|into|about)\b/g) ?? []).length;
  const espHits = (lower.match(/\b(los|las|una|del|por|con|para|pero|como|este|esta|entre|sobre|tambien|también|años|desde|hasta)\b/g) ?? []).length;
  if (ingHits >= espHits + 2) return 'ing';
  if (espHits >= ingHits + 2) return 'esp';
  return null;
}

export function parseQuestionsFromPages(
  pages: Array<{ pageNumber: number; text: string }>,
  opts: {
    isEnem?: boolean;
    defaultArea?: string | null;
    startingQuestionNumber?: number;
    foreignLanguage?: string | null;
  } = {}
): ParsedQuestionDraft[] {
  const blocks: QuestionBoundary[] = [];
  let current: QuestionBoundary | null = null;
  let activeLangSection: 'ing' | 'esp' | null = null;
  const foreignPref = normalizeForeignPref(opts.foreignLanguage);

  for (const page of pages) {
    const cleaned = stripBoilerplateLines(page.text || '');
    if (!cleaned) continue;

    const lines = cleaned.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (current) current.lines.push('');
        continue;
      }

      if (opts.isEnem) {
        if (/\b(?:L[ÍI]NGUA\s+INGLESA|OP[ÇC][ÃA]O\s+INGL[ÊE]S|QUEST[ÕO]ES\s+DE\s+0?1\s+A\s+0?5.*INGL)/i.test(line)) {
          activeLangSection = 'ing';
        } else if (/\b(?:L[ÍI]NGUA\s+ESPANHOLA|OP[ÇC][ÃA]O\s+ESPANHOL|QUEST[ÕO]ES\s+DE\s+0?1\s+A\s+0?5.*ESPAN)/i.test(line)) {
          activeLangSection = 'esp';
        }
      }

      let matchedNumber: number | null = null;
      let restOfLine = '';

      const explicitMatch = EXPLICIT_QUESTION_START_RE.exec(line);
      if (explicitMatch) {
        const num = Number(explicitMatch[1]);
        if (num >= 1 && num <= 300) {
          matchedNumber = num;
          restOfLine = explicitMatch[2]?.trim() ?? '';
        }
      } else {
        const numericMatch = NUMERIC_QUESTION_START_RE.exec(line);
        if (numericMatch) {
          const num = Number(numericMatch[1]);
          const prevNum = current?.questionNumber ?? opts.startingQuestionNumber ?? 0;
          const plausibleSequence =
            num >= 1 &&
            num <= 200 &&
            (prevNum === 0 || (num >= prevNum + 1 && num <= prevNum + 5));
          if (plausibleSequence) {
            matchedNumber = num;
            restOfLine = numericMatch[2]?.trim() ?? '';
          }
        }
      }

      if (matchedNumber !== null) {
        if (current) {
          blocks.push(current);
        }
        // Quando sair das questões 1..5, limpa marcação de seção de língua estrangeira
        if (matchedNumber > 5) {
          activeLangSection = null;
        }
        current = {
          questionNumber: matchedNumber,
          pageNumber: page.pageNumber,
          lines: restOfLine ? [restOfLine] : [],
          languageSection: matchedNumber <= 5 ? activeLangSection : null,
        };
      } else if (current) {
        current.lines.push(line);
      }
    }
  }

  if (current) {
    blocks.push(current);
  }

  // Fallback para arquivos de imagem única ou lista pequena sem cabeçalho "Questão N"
  if (blocks.length === 0) {
    const joined = pages.map((p) => stripBoilerplateLines(p.text || '')).filter(Boolean).join('\n');
    if (joined.trim().length >= 30) {
      blocks.push({
        questionNumber: opts.startingQuestionNumber ? opts.startingQuestionNumber + 1 : 1,
        pageNumber: pages[0]?.pageNumber ?? 1,
        lines: joined.split(/\r?\n/),
      });
    }
  }

  // Se for ENEM Dia 1 com questões 1..5 duplicadas (Inglês + Espanhol), mantém apenas a língua estrangeira selecionada
  let filteredBlocks = blocks;
  if (opts.isEnem && foreignPref) {
    const q1To5Count = new Map<number, number>();
    for (const b of blocks) {
      if (b.questionNumber && b.questionNumber >= 1 && b.questionNumber <= 5) {
        q1To5Count.set(b.questionNumber, (q1To5Count.get(b.questionNumber) ?? 0) + 1);
      }
    }
    const hasDuplicates = Array.from(q1To5Count.values()).some((c) => c > 1);
    if (hasDuplicates) {
      const seenIndices = new Map<number, number>();
      filteredBlocks = blocks.filter((b) => {
        if (!b.questionNumber || b.questionNumber < 1 || b.questionNumber > 5) return true;
        const dupCount = q1To5Count.get(b.questionNumber) ?? 1;
        if (dupCount <= 1) return true;
        if (b.languageSection) {
          return b.languageSection === foreignPref;
        }
        const cue = detectLanguageCue(b.lines.join(' '));
        if (cue) {
          return cue === foreignPref;
        }
        // Fallback posicional do caderno ENEM: 1ª ocorrência = Inglês, 2ª = Espanhol
        const occ = (seenIndices.get(b.questionNumber) ?? 0) + 1;
        seenIndices.set(b.questionNumber, occ);
        return foreignPref === 'ing' ? occ === 1 : occ === 2;
      });
    }
  }

  const drafts: ParsedQuestionDraft[] = [];
  for (const b of filteredBlocks) {
    const { statement, support_text, alternatives } = splitStatementAndAlternatives(b.lines);
    const raw_text = b.lines.join('\n').trim();
    const combinedText = `${support_text ? `${support_text}\n` : ''}${statement}\n${alternatives.map((a) => `${a.letter}) ${a.text}`).join('\n')}`;
    const has_visual = detectVisualDependency(combinedText);

    const enemArea = opts.isEnem ? mapQuestionNumberToEnemArea(b.questionNumber) : null;
    const area = enemArea ?? inferAreaByKeywords(combinedText) ?? opts.defaultArea ?? null;

    const status: QuestionTranscriptionStatus =
      alternatives.length >= 4 && statement.trim().length >= 20
        ? alternatives.length === 5
          ? 'ok'
          : 'needs_review'
        : 'needs_review';

    if (statement.trim().length < 8 && alternatives.length === 0) {
      continue;
    }

    drafts.push({
      question_number: b.questionNumber,
      area,
      statement: statement.trim() || raw_text.slice(0, 500),
      support_text,
      alternatives,
      has_visual,
      page_number: b.pageNumber,
      status,
      raw_text,
    });
  }

  return drafts;
}
