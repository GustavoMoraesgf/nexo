import { formatHoursCompactPt } from '../shared/recap';
import type { MonthlyRecapPayload } from '../shared/types';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function renderRecapCardBlob(
  recap: MonthlyRecapPayload,
  options?: { hideName?: boolean }
): Promise<Blob> {
  const hideName = Boolean(options?.hideName);
  const width = 1080;
  const height = 1920;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não foi possível criar o contexto gráfico para a imagem.');

  const displayFont = '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif';
  const bodyFont = '"DM Sans", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
  const accent = recap.personality.accentHex || '#E25822';

  // Rich curated jewel-tone duotone poster background (matches preview 1:1)
  const bg = ctx.createLinearGradient(0, 0, width * 0.85, height);
  bg.addColorStop(0, accent);
  bg.addColorStop(0.58, '#241F5E');
  bg.addColorStop(1, '#0E1428');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle top Liquid Glass specular light wash
  const sheen = ctx.createLinearGradient(0, 0, 0, 420);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, 420);

  // Crisp Swiss concentric rings (top-right & subtle bottom-left)
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(width * 0.94, height * 0.1, 340, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(width * 0.94, height * 0.1, 232, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath();
  ctx.arc(width * 0.94, height * 0.1, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(width * 0.06, height * 0.9, 360, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Subtle inner poster glass frame border
  drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 48);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const drawGlassSurface = (
    x: number,
    yPos: number,
    w: number,
    h: number,
    r: number,
    fillAlpha = 0.14,
    borderAlpha = 0.22
  ) => {
    drawRoundedRect(ctx, x, yPos, w, h, r);
    const fill = ctx.createLinearGradient(x, yPos, x, yPos + h);
    fill.addColorStop(0, `rgba(255,255,255,${(fillAlpha + 0.05).toFixed(3)})`);
    fill.addColorStop(1, `rgba(255,255,255,${Math.max(fillAlpha - 0.03, 0.04).toFixed(3)})`);
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.strokeStyle = `rgba(255,255,255,${borderAlpha})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Top specular highlight edge
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x + r, yPos + 1.5);
    ctx.lineTo(x + w - r, yPos + 1.5);
    ctx.stroke();
    ctx.restore();
  };

  const padX = 88;
  const contentW = width - padX * 2;

  // Header row
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 38px ${displayFont}`;
  ctx.fillText('Nexo', padX, 132);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `600 30px ${monoFont}`;
  ctx.fillText(recap.monthLabelPt, width - padX, 132);
  ctx.textAlign = 'left';

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(padX, 168, contentW, 2);

  // User avatar + name (unless hidden)
  let y = 232;
  if (!hideName) {
    const avatarSize = 108;
    const cx = padX + avatarSize / 2;
    const cy = y + avatarSize / 2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, avatarSize / 2 + 4, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, avatarSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    let drewImg = false;
    if (recap.user.avatarUrl && recap.user.avatarUrl.startsWith('data:image/')) {
      const img = await loadImage(recap.user.avatarUrl);
      if (img) {
        ctx.drawImage(img, padX, y, avatarSize, avatarSize);
        drewImg = true;
      }
    }
    if (!drewImg) {
      ctx.fillStyle = recap.user.avatarColor || '#0F172A';
      ctx.fillRect(padX, y, avatarSize, avatarSize);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 44px ${displayFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const initial = (recap.user.displayName || 'N').trim().charAt(0).toUpperCase();
      ctx.fillText(initial, cx, cy + 2);
    }
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 42px ${displayFont}`;
    ctx.fillText(recap.user.displayName.slice(0, 26), padX + avatarSize + 30, nextOffset(y, 48));
    ctx.fillStyle = 'rgba(255,255,255,0.80)';
    ctx.font = `500 28px ${bodyFont}`;
    ctx.fillText('Retrospectiva mensal', padX + avatarSize + 30, nextOffset(y, 88));
    y += avatarSize + 68;
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = `500 30px ${bodyFont}`;
    ctx.fillText('Retrospectiva mensal', padX, y + 32);
    y += 96;
  }

  // Liquid Glass Personality Hero Panel
  drawGlassSurface(padX, y, contentW, 256, 38, 0.16, 0.26);

  ctx.fillStyle = '#FFE08A';
  ctx.font = `600 26px ${bodyFont}`;
  ctx.fillText('Perfil do mês', padX + 46, y + 66);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 62px ${displayFont}`;
  const titleLines = wrapText(ctx, recap.personality.title, contentW - 92, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 46, y + 138 + idx * 66);
  });

  ctx.fillStyle = 'rgba(255,255,255,0.84)';
  ctx.font = `400 27px ${bodyFont}`;
  ctx.fillText(recap.personality.subtitle.slice(0, 48), padX + 46, y + 218);

  y += 304;

  // Liquid Glass 3x2 Metric Tiles (matching the summary preview 1:1)
  const cards: Array<{ label: string; value: string; suffix?: string; hint: string }> = recap.hasActivity
    ? [
        {
          label: 'Horas',
          value: formatHoursCompactPt(recap.studyTime.totalSec),
          hint: `${recap.studyTime.sessionsCount} sessões`,
        },
        {
          label: 'Dias',
          value: `${recap.consistency.daysStudied}`,
          suffix: `/${recap.consistency.daysInMonth}`,
          hint: 'ativos no mês',
        },
        {
          label: 'Sequência',
          value: `${recap.consistency.bestStreakInMonth}d`,
          hint: 'melhor marca',
        },
        {
          label: 'Questões',
          value: `${recap.questions.total}`,
          hint: recap.questions.total > 0 ? `${recap.questions.accuracyPct}% acerto` : 'sem listas',
        },
        {
          label: 'Simulados',
          value: `${recap.exams.count}`,
          hint: recap.exams.avgAccuracyPct !== null ? `média ${recap.exams.avgAccuracyPct}%` : 'concluídos',
        },
        {
          label: 'Redação',
          value: recap.essays.avgScore !== null ? `${recap.essays.avgScore}` : `${recap.essays.count}`,
          hint: recap.essays.avgScore !== null ? 'pts média' : 'feitas',
        },
      ]
    : [
        { label: 'Ritmo', value: 'Pausa', hint: 'recomeçar leve' },
        { label: 'Meta', value: `${recap.nextMonthGoal.targetHours}h`, hint: 'próximo mês' },
        { label: 'Questões', value: `${recap.nextMonthGoal.targetQuestions}`, hint: 'sugeridas' },
      ];

  const cols = 3;
  const gap = 22;
  const colW = (contentW - gap * (cols - 1)) / cols;
  const cardH = 196;

  cards.forEach((card, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (colW + gap);
    const cy = y + row * (cardH + gap);

    drawGlassSurface(x, cy, colW, cardH, 28, 0.13, 0.2);

    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = `500 23px ${bodyFont}`;
    ctx.fillText(card.label, x + 28, cy + 48);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 54px ${displayFont}`;
    ctx.fillText(card.value, x + 28, cy + 118);

    if (card.suffix) {
      const valueW = ctx.measureText(card.value).width;
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = `500 28px ${monoFont}`;
      ctx.fillText(card.suffix, x + 30 + valueW, cy + 116);
    }

    ctx.fillStyle = '#FFE08A';
    ctx.font = `500 21px ${monoFont}`;
    ctx.fillText(card.hint, x + 28, cy + 162);
  });

  const rowsCount = Math.ceil(cards.length / cols);
  y += rowsCount * (cardH + gap) + 34;

  // Top 3 Subjects Liquid Glass dark-tinted strip
  const top3 = recap.subjects.ranking.slice(0, 3);
  if (top3.length > 0) {
    const rowH = 92;
    const panelH = 88 + top3.length * rowH + 18;
    drawRoundedRect(ctx, padX, y, contentW, panelH, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX + 32, y + 1.5);
    ctx.lineTo(padX + contentW - 32, y + 1.5);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.74)';
    ctx.font = `600 24px ${bodyFont}`;
    ctx.fillText('Matérias que lideraram', padX + 38, y + 54);

    const maxPct = Math.max(...top3.map((s) => s.pct), 1);

    top3.forEach((subj, idx) => {
      const sy = y + 96 + idx * rowH;

      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.font = `600 28px ${monoFont}`;
      ctx.fillText(`${idx + 1}.`, padX + 38, sy + 28);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `600 32px ${displayFont}`;
      ctx.fillText(subj.name.slice(0, 24), padX + 86, sy + 28);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFE08A';
      ctx.font = `700 30px ${monoFont}`;
      ctx.fillText(`${subj.pct}%`, padX + contentW - 38, sy + 28);
      ctx.textAlign = 'left';

      // Proportional Liquid Glass track bar
      const barX = padX + 86;
      const barW = contentW - 124;
      const barY = sy + 46;
      drawRoundedRect(ctx, barX, barY, barW, 12, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fill();

      const fillW = Math.max((subj.pct / maxPct) * barW, 20);
      drawRoundedRect(ctx, barX, barY, fillW, 12, 6);
      ctx.fillStyle = idx === 0 ? '#FFE08A' : 'rgba(255,255,255,0.72)';
      ctx.fill();
    });
  }

  // Discreet Footer (no email / no PII)
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(padX, height - 156, contentW, 2);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `600 28px ${displayFont}`;
  ctx.fillText('Feito com o Nexo', padX, height - 96);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = `500 26px ${monoFont}`;
  ctx.fillText(recap.month, width - padX, height - 96);
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Falha ao exportar imagem PNG.'));
      },
      'image/png',
      0.95
    );
  });
}

function nextOffset(base: number, delta: number): number {
  return base + delta;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function shareRecapCard(
  blob: Blob,
  filename: string,
  monthLabelPt: string
): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };
  if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
    try {
      await nav.share({
        title: `Retrospectiva Nexo · ${monthLabelPt}`,
        text: `Minha retrospectiva de estudos de ${monthLabelPt} no Nexo.`,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export async function copyRecapCardToClipboard(blob: Blob): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}
