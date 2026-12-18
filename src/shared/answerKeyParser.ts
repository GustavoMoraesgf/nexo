export type AnswerLetter = 'A' | 'B' | 'C' | 'D' | 'E';

export interface ParsedAnswerKeyEntry {
  question_number: number;
  official_answer: AnswerLetter | null;
  is_annulled: boolean;
}

const VALID_LETTERS = new Set<string>(['A', 'B', 'C', 'D', 'E']);

function isAnnulledToken(token: string): boolean {
  const upper = token.trim().toUpperCase();
  return upper === 'X' || upper === '*' || upper === 'ANULADA' || upper === 'ANULADO' || upper === 'ANUL';
}

function normalizeForeignPref(foreignLanguage?: string | null): 'ing' | 'esp' {
  const lower = String(foreignLanguage ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (lower.includes('esp')) return 'esp';
  return 'ing';
}

/**
 * Extrai pares questão -> gabarito oficial de PDFs/imagens de gabarito sem uso de IA.
 * Suporta formatos:
 * - Tabular ENEM: "1  A  E", "91  C  92  D", multi-coluna "01 A 46 B 91 C 136 D"
 * - Texto explícito: "Questão 91: B", "Q.91 - D", "91) A", "91. ANULADA", "91 - C"
 * - Língua estrangeira nas questões 1..5 ("1 Inglês: A / Espanhol: E" ou duas colunas)
 */
export function parseAnswerKeyFromText(
  rawText: string,
  opts: { foreignLanguage?: string | null } = {}
): ParsedAnswerKeyEntry[] {
  const entries = new Map<number, ParsedAnswerKeyEntry>();
  const langPref = normalizeForeignPref(opts.foreignLanguage);

  const lines = String(rawText ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\|/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Ignora linhas puramente de cabeçalho/ano/caderno que contêm letras isoladas ou anos
    if (/^(?:ENEM\s*\d{4}|GABARITO|PROVA\s+(?:AZUL|AMARELA|BRANCA|ROSA)|CADERNO|\dº\s*DIA)/i.test(line) && !/\b0*[1-9]\d{0,2}\s+[A-EX*]\b/i.test(line)) {
      continue;
    }

    // 1) Formato explícito com idioma para Q1..Q5: "1 Inglês: A / Espanhol: E"
    const dualLangNamed = /^0*(\d{1,3})\s*(?:[-–.:)]|\s)\s*(?:ingl[eê]s|ing)[:\s-]*([A-EX*])[\s/|;,]+(?:espanhol|esp)[:\s-]*([A-EX*])/i.exec(line);
    if (dualLangNamed) {
      const qNum = Number(dualLangNamed[1]);
      const chosenToken = (langPref === 'esp' ? dualLangNamed[3] : dualLangNamed[2]).toUpperCase();
      if (qNum >= 1 && qNum <= 200) {
        if (isAnnulledToken(chosenToken)) {
          entries.set(qNum, { question_number: qNum, official_answer: null, is_annulled: true });
        } else if (VALID_LETTERS.has(chosenToken)) {
          entries.set(qNum, { question_number: qNum, official_answer: chosenToken as AnswerLetter, is_annulled: false });
        }
        continue;
      }
    }

    // 2) Linha tabular do ENEM Dia 1 com 2 respostas na mesma questão (1..5): "1  A  E" ou "01  C  *"
    const dualEnemStart = /^0*([1-5])\s+([A-EX*])\s+([A-EX*])$/.exec(line.toUpperCase());
    if (dualEnemStart) {
      const qNum = Number(dualEnemStart[1]);
      const chosenToken = langPref === 'esp' ? dualEnemStart[3] : dualEnemStart[2];
      if (isAnnulledToken(chosenToken)) {
        entries.set(qNum, { question_number: qNum, official_answer: null, is_annulled: true });
      } else if (VALID_LETTERS.has(chosenToken)) {
        entries.set(qNum, { question_number: qNum, official_answer: chosenToken as AnswerLetter, is_annulled: false });
      }
      continue;
    }

    // 3) Pares explícitos na linha: "Questão 91: B", "Q.91 - D", "91) C", "91. ANULADA", "91 A 92 B 93 *"
    const pairRe =
      /(?:(?:QUEST[ÃA]O|Quest[ãa]o|Q\.?)\s*)?\b0*(\d{1,3})\s*(?:[.:)\-–—]+\s*|\s+)(ANULAD[OA]|ANUL|[A-EX*])(?![A-Za-z0-9_])/gi;
    let m: RegExpExecArray | null;
    while ((m = pairRe.exec(line)) !== null) {
      const qNum = Number(m[1]);
      const token = m[2].toUpperCase();
      if (!Number.isInteger(qNum) || qNum < 1 || qNum > 200) continue;
      // Evita interpretar anos ou datas como "2024 A" ou "10/12 A"
      if (qNum > 180 && /20\d{2}/.test(m[1])) continue;
      if (isAnnulledToken(token)) {
        entries.set(qNum, { question_number: qNum, official_answer: null, is_annulled: true });
      } else if (VALID_LETTERS.has(token)) {
        entries.set(qNum, { question_number: qNum, official_answer: token as AnswerLetter, is_annulled: false });
      }
    }
  }

  return Array.from(entries.values()).sort((a, b) => a.question_number - b.question_number);
}
