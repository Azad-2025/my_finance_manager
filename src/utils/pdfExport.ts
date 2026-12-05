import jsPDF from 'jspdf';
import {
  Transaction,
  SalaryAdvance,
  SalaryAdjustment,
  Borrowing,
  BorrowingRepayment,
  Lending,
  LendingCollection,
  Account,
  MonthlySalary,
} from '../types/finance';
import { formatDate } from './formatters';
import { getSavedUserProfile } from '../lib/supabase';

// ============================================================================
// HIGH-DPI CANVAS PDF ENGINE (Full Native Bengali + English Script Shaping)
// ============================================================================
// Standard jsPDF fonts (Helvetica/Times) corrupt Bengali Unicode characters and
// even embedded TTFs lack HarfBuzz OpenType shaping for Bengali conjuncts.
// Rendering pages via high-DPI HTML5 Canvas uses the browser's native HarfBuzz
// shaping engine for crisp, properly-shaped Bengali & English on every device,
// both online and offline (PWA).

const PAGE_W_MM = 210;
const PAGE_H_MM = 297;
const PX_PER_MM = 8; // 1680 x 2376 px (~203 DPI crisp A4)
const MARGIN_X_MM = 14;
const CONTENT_W_MM = PAGE_W_MM - MARGIN_X_MM * 2; // 182mm
const FOOTER_SAFE_MM = 16;

const PDF_FONT_FAMILY =
  "'Plus Jakarta Sans', 'Noto Sans Bengali', 'Hind Siliguri', 'SolaimanLipi', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function mm(val: number): number {
  return val * PX_PER_MM;
}

function pt(val: number): number {
  // 1pt = 0.3528mm -> scaled to px
  return val * 0.3528 * PX_PER_MM;
}

function drawRoundedRectPath(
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
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number
): string[] {
  const raw = String(text ?? '').replace(/\r/g, '');
  if (!raw) return [''];

  const paragraphs = raw.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidthPx) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = '';
        }
        // Handle single long token wider than cell
        if (ctx.measureText(word).width > maxWidthPx) {
          let chunk = '';
          for (const ch of Array.from(word)) {
            const nextChunk = chunk + ch;
            if (ctx.measureText(nextChunk).width > maxWidthPx && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = nextChunk;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines.length > 0 ? lines : [''];
}

async function ensureFontsLoaded(): Promise<void> {
  try {
    if (typeof document !== 'undefined' && document.fonts) {
      await Promise.race([
        Promise.all([
          document.fonts.ready,
          document.fonts.load("400 16px 'Noto Sans Bengali'").catch(() => {}),
          document.fonts.load("700 16px 'Noto Sans Bengali'").catch(() => {}),
        ]),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    }
  } catch {
    // Ignore font loading errors in offline mode; browser fallback fonts handle Bengali cleanly
  }
}

async function loadImageSafe(src?: string, timeoutMs = 1800): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

let cachedBrandLogoImg: HTMLImageElement | null = null;

async function loadBrandLogo(): Promise<HTMLImageElement | null> {
  if (cachedBrandLogoImg && cachedBrandLogoImg.complete && cachedBrandLogoImg.naturalWidth > 0) {
    return cachedBrandLogoImg;
  }
  const img = await loadImageSafe('/app-emblem-transparent.png');
  if (img) {
    cachedBrandLogoImg = img;
  }
  return img;
}

async function loadProfileAvatar(src?: string): Promise<HTMLImageElement | null> {
  return loadImageSafe(src);
}

async function createPDFBuilder(avatarSrc?: string): Promise<CanvasPDFBuilder> {
  const [avatarImg, brandLogoImg] = await Promise.all([
    loadProfileAvatar(avatarSrc),
    loadBrandLogo(),
  ]);
  return new CanvasPDFBuilder(avatarImg, brandLogoImg);
}

function getDhakaTimestamp(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date());
}

function formatCurrency(amount: number): string {
  return (
    '৳' +
    Number(amount || 0).toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })
  );
}

interface TableColumn {
  header: string;
  widthMm: number | 'auto';
  align?: 'left' | 'right' | 'center';
  bold?: boolean;
  color?: string;
}

interface KPICardItem {
  label: string;
  value: string;
  color: string;
}

class CanvasPDFBuilder {
  private pages: HTMLCanvasElement[] = [];
  private ctx!: CanvasRenderingContext2D;
  private cursorY = 0; // in mm
  private avatarImg: HTMLImageElement | null = null;
  private brandLogoImg: HTMLImageElement | null = null;

  constructor(avatarImg: HTMLImageElement | null = null, brandLogoImg: HTMLImageElement | null = null) {
    this.avatarImg = avatarImg;
    this.brandLogoImg = brandLogoImg;
    this.addPage();
  }

  private addPage() {
    const canvas = document.createElement('canvas');
    canvas.width = mm(PAGE_W_MM);
    canvas.height = mm(PAGE_H_MM);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Crisp white A4 background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    this.pages.push(canvas);
    this.ctx = ctx;
    this.cursorY = 14;
  }

  private ensureSpace(heightMm: number) {
    if (this.cursorY + heightMm > PAGE_H_MM - FOOTER_SAFE_MM) {
      this.addPage();
    }
  }

  private setFont(sizePt: number, weight: '400' | '600' | '700' = '400') {
    this.ctx.font = `${weight} ${pt(sizePt)}px ${PDF_FONT_FAMILY}`;
  }

  drawHeaderBanner(opts: {
    subtitle: string;
    subtitleColor?: string;
    accentColor: string;
    rightTitle?: string;
    rightMeta: string;
  }) {
    const bannerH = 30;
    const ctx = this.ctx;

    // Slate-900 header background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, mm(PAGE_W_MM), mm(bannerH));

    // Bottom 2mm accent bar
    ctx.fillStyle = opts.accentColor;
    ctx.fillRect(0, mm(bannerH - 2), mm(PAGE_W_MM), mm(2));

    // Reserve space for right-side profile avatar & metadata
    let rightTextX = PAGE_W_MM - MARGIN_X_MM;
    if (this.avatarImg) {
      rightTextX = PAGE_W_MM - MARGIN_X_MM - 15 - 3.5;
    }

    // Left: Transparent Brand Logo blended onto header + Brand Title & Subtitle
    let textLeftMm = MARGIN_X_MM;
    if (this.brandLogoImg) {
      const logoHMm = 14.5;
      const ratio =
        this.brandLogoImg.naturalWidth > 0 && this.brandLogoImg.naturalHeight > 0
          ? this.brandLogoImg.naturalWidth / this.brandLogoImg.naturalHeight
          : 1.28;
      const logoWMm = logoHMm * ratio;
      const logoYMm = (bannerH - 2 - logoHMm) / 2;

      ctx.save();
      ctx.shadowColor = 'rgba(255, 255, 255, 0.45)';
      ctx.shadowBlur = mm(1.0);
      ctx.drawImage(
        this.brandLogoImg,
        mm(MARGIN_X_MM),
        mm(logoYMm),
        mm(logoWMm),
        mm(logoHMm)
      );
      ctx.restore();

      textLeftMm = MARGIN_X_MM + logoWMm + 3.6;
    }

    const maxLeftTextW = mm(Math.max(55, rightTextX - 48 - textLeftMm));

    // Left: Brand title
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    this.setFont(14.2, '700');
    ctx.fillText('MY FINANCE MANAGER', mm(textLeftMm), mm(12.2), maxLeftTextW);

    // Left: Report subtitle (supports Bengali + English)
    ctx.fillStyle = opts.subtitleColor || '#cbd5e1';
    this.setFont(8.4, '600');
    ctx.fillText(opts.subtitle, mm(textLeftMm), mm(19.5), maxLeftTextW);

    // Right: Profile photo (if uploaded) + Account Holder & BST timestamp
    if (this.avatarImg) {
      const diameterMm = 15;
      const radiusMm = diameterMm / 2;
      const centerXMm = PAGE_W_MM - MARGIN_X_MM - radiusMm;
      const centerYMm = 14;

      ctx.save();
      ctx.beginPath();
      ctx.arc(mm(centerXMm), mm(centerYMm), mm(radiusMm), 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(
        this.avatarImg,
        mm(centerXMm - radiusMm),
        mm(centerYMm - radiusMm),
        mm(diameterMm),
        mm(diameterMm)
      );
      ctx.restore();

      // Subtle ring around profile photo
      ctx.beginPath();
      ctx.arc(mm(centerXMm), mm(centerYMm), mm(radiusMm), 0, Math.PI * 2);
      ctx.strokeStyle = opts.accentColor || '#10b981';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      rightTextX = PAGE_W_MM - MARGIN_X_MM - diameterMm - 3.5;
    }

    ctx.textAlign = 'right';
    if (opts.rightTitle) {
      ctx.fillStyle = '#ffffff';
      this.setFont(8.5, '700');
      ctx.fillText(opts.rightTitle, mm(rightTextX), mm(12));
    }

    ctx.fillStyle = '#94a3b8';
    this.setFont(7.5, '400');
    ctx.fillText(opts.rightMeta, mm(rightTextX), mm(19.5));

    ctx.textAlign = 'left';
    this.cursorY = bannerH + 6;
  }

  drawKPICards(cards: KPICardItem[]) {
    const boxH = 24;
    this.ensureSpace(boxH + 4);
    const ctx = this.ctx;
    const startY = this.cursorY;

    drawRoundedRectPath(
      ctx,
      mm(MARGIN_X_MM),
      mm(startY),
      mm(CONTENT_W_MM),
      mm(boxH),
      mm(2.2)
    );
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();

    const colW = CONTENT_W_MM / cards.length;
    cards.forEach((card, i) => {
      const cellX = MARGIN_X_MM + i * colW + 4;
      const maxW = mm(colW - 6);

      // Subtle vertical divider between KPI columns
      if (i > 0) {
        ctx.beginPath();
        ctx.moveTo(mm(MARGIN_X_MM + i * colW), mm(startY + 4));
        ctx.lineTo(mm(MARGIN_X_MM + i * colW), mm(startY + boxH - 4));
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#64748b';
      this.setFont(7.2, '700');
      const labelLines = wrapText(ctx, card.label, maxW);
      ctx.fillText(labelLines[0], mm(cellX), mm(startY + 8));

      ctx.fillStyle = card.color;
      this.setFont(11, '700');
      const valLines = wrapText(ctx, card.value, maxW);
      ctx.fillText(valLines[0], mm(cellX), mm(startY + 17.5));
    });

    this.cursorY = startY + boxH + 6;
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(14);
    const ctx = this.ctx;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0f172a';
    this.setFont(9.8, '700');
    ctx.fillText(title, mm(MARGIN_X_MM), mm(this.cursorY + 3));
    this.cursorY += 6;
  }

  drawTable(opts: {
    columns: TableColumn[];
    rows: string[][];
    footerRow?: string[];
    headerBg?: string;
    footerTextColor?: string;
    fontSizePt?: number;
  }) {
    const fontSize = opts.fontSizePt ?? 7.6;
    const lineHeightMm = fontSize * 0.46 + 0.5;
    const padXMm = 1.8;
    const padYMm = 2.0;

    // Resolve column widths in mm
    let fixedSum = 0;
    let autoCount = 0;
    for (const c of opts.columns) {
      if (c.widthMm === 'auto') autoCount++;
      else fixedSum += c.widthMm;
    }
    const autoW = autoCount > 0 ? Math.max(18, (CONTENT_W_MM - fixedSum) / autoCount) : 0;
    const colWidthsMm = opts.columns.map((c) => (c.widthMm === 'auto' ? autoW : c.widthMm));

    // Helper to measure & draw a single row
    const measureRow = (
      cells: string[],
      isHeader: boolean,
      isFooter: boolean
    ): { heightMm: number; wrappedCells: string[][] } => {
      this.setFont(
        isHeader ? fontSize + 0.2 : fontSize,
        isHeader || isFooter ? '700' : '400'
      );
      let maxLines = 1;
      const wrappedCells = cells.map((cellText, ci) => {
        if (!isHeader && !isFooter && opts.columns[ci].bold) {
          this.setFont(fontSize, '700');
        } else {
          this.setFont(isHeader ? fontSize + 0.2 : fontSize, isHeader || isFooter ? '700' : '400');
        }
        const availW = Math.max(mm(4), mm(colWidthsMm[ci] - padXMm * 2));
        const wrapped = wrapText(this.ctx, cellText, availW);
        if (wrapped.length > maxLines) maxLines = wrapped.length;
        return wrapped;
      });
      const heightMm = Math.max(6.8, maxLines * lineHeightMm + padYMm * 2);
      return { heightMm, wrappedCells };
    };

    const drawRow = (
      wrappedCells: string[][],
      heightMm: number,
      style: {
        bgColor: string;
        defaultTextColor: string;
        isHeader?: boolean;
        isFooter?: boolean;
      }
    ) => {
      const ctx = this.ctx;
      const startY = this.cursorY;
      let curX = MARGIN_X_MM;

      // Row background
      ctx.fillStyle = style.bgColor;
      ctx.fillRect(mm(MARGIN_X_MM), mm(startY), mm(CONTENT_W_MM), mm(heightMm));

      // Cells
      wrappedCells.forEach((lines, ci) => {
        const col = opts.columns[ci];
        const wMm = colWidthsMm[ci];

        // Cell border
        ctx.strokeStyle = style.isHeader ? '#334155' : '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.strokeRect(mm(curX), mm(startY), mm(wMm), mm(heightMm));

        // Font & color
        const isBold = Boolean(style.isHeader || style.isFooter || col.bold);
        this.setFont(style.isHeader ? fontSize + 0.2 : fontSize, isBold ? '700' : '400');
        ctx.fillStyle =
          style.isHeader
            ? '#ffffff'
            : style.isFooter
            ? opts.footerTextColor || '#0f172a'
            : col.color || style.defaultTextColor;

        const align = style.isFooter && ci > 0 && lines[0] !== '' && ci === opts.columns.length - 1
          ? col.align || 'right'
          : col.align || 'left';

        ctx.textAlign = align;
        ctx.textBaseline = 'middle';

        const totalTextH = lines.length * lineHeightMm;
        const firstLineCenterY = startY + (heightMm - totalTextH) / 2 + lineHeightMm / 2;

        let textX = curX + padXMm;
        if (align === 'center') textX = curX + wMm / 2;
        else if (align === 'right') textX = curX + wMm - padXMm;

        lines.forEach((line, li) => {
          ctx.fillText(line, mm(textX), mm(firstLineCenterY + li * lineHeightMm));
        });

        curX += wMm;
      });

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      this.cursorY = startY + heightMm;
    };

    // Draw header
    const headerMeasured = measureRow(
      opts.columns.map((c) => c.header),
      true,
      false
    );
    this.ensureSpace(headerMeasured.heightMm + 8);
    drawRow(headerMeasured.wrappedCells, headerMeasured.heightMm, {
      bgColor: opts.headerBg || '#1e293b',
      defaultTextColor: '#ffffff',
      isHeader: true,
    });

    // Draw body rows with automatic pagination & repeated table header
    opts.rows.forEach((rowCells, idx) => {
      const measured = measureRow(rowCells, false, false);
      if (this.cursorY + measured.heightMm > PAGE_H_MM - FOOTER_SAFE_MM) {
        this.addPage();
        drawRow(headerMeasured.wrappedCells, headerMeasured.heightMm, {
          bgColor: opts.headerBg || '#1e293b',
          defaultTextColor: '#ffffff',
          isHeader: true,
        });
      }
      drawRow(measured.wrappedCells, measured.heightMm, {
        bgColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
        defaultTextColor: '#1e293b',
      });
    });

    // Draw footer row if provided
    if (opts.footerRow) {
      const footMeasured = measureRow(opts.footerRow, false, true);
      if (this.cursorY + footMeasured.heightMm > PAGE_H_MM - FOOTER_SAFE_MM) {
        this.addPage();
      }
      drawRow(footMeasured.wrappedCells, footMeasured.heightMm, {
        bgColor: '#f1f5f9',
        defaultTextColor: opts.footerTextColor || '#0f172a',
        isFooter: true,
      });
    }

    this.cursorY += 7;
  }

  drawCalloutBox(opts: {
    text: string;
    bgColor: string;
    borderColor: string;
    textColor?: string;
  }) {
    const ctx = this.ctx;
    this.setFont(8.4, '700');
    const lines = wrapText(ctx, opts.text, mm(CONTENT_W_MM - 10));
    const boxH = Math.max(13, lines.length * 4.5 + 6);
    this.ensureSpace(boxH + 4);

    const startY = this.cursorY;
    drawRoundedRectPath(
      ctx,
      mm(MARGIN_X_MM),
      mm(startY),
      mm(CONTENT_W_MM),
      mm(boxH),
      mm(1.8)
    );
    ctx.fillStyle = opts.bgColor;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = opts.borderColor;
    ctx.stroke();

    ctx.fillStyle = opts.textColor || '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const totalH = lines.length * 4.5;
    const firstY = startY + (boxH - totalH) / 2 + 2.25;
    lines.forEach((line, i) => {
      ctx.fillText(line, mm(PAGE_W_MM / 2), mm(firstY + i * 4.5));
    });

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    this.cursorY = startY + boxH + 6;
  }

  drawSignatures(opts: {
    leftTitle: string;
    leftSub: string;
    rightTitle: string;
    rightSub: string;
  }) {
    this.ensureSpace(32);
    const ctx = this.ctx;
    const sigLineY = this.cursorY + 14;

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;

    // Left signature
    ctx.beginPath();
    ctx.moveTo(mm(20), mm(sigLineY));
    ctx.lineTo(mm(75), mm(sigLineY));
    ctx.stroke();

    // Right signature
    ctx.beginPath();
    ctx.moveTo(mm(PAGE_W_MM - 75), mm(sigLineY));
    ctx.lineTo(mm(PAGE_W_MM - 20), mm(sigLineY));
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    this.setFont(8, '600');
    ctx.fillText(opts.leftTitle, mm(47.5), mm(sigLineY + 5));
    ctx.fillText(opts.rightTitle, mm(PAGE_W_MM - 47.5), mm(sigLineY + 5));

    this.setFont(7.6, '400');
    ctx.fillText(opts.leftSub, mm(47.5), mm(sigLineY + 9.2));
    ctx.fillText(opts.rightSub, mm(PAGE_W_MM - 47.5), mm(sigLineY + 9.2));

    ctx.textAlign = 'left';
    this.cursorY = sigLineY + 14;
  }

  save(fileName: string, footerLabel: string) {
    const totalPages = this.pages.length;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    this.pages.forEach((canvas, idx) => {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.font = `400 ${pt(7.5)}px ${PDF_FONT_FAMILY}`;
        ctx.fillText(
          `Page ${idx + 1} of ${totalPages} · ${footerLabel}`,
          mm(PAGE_W_MM / 2),
          mm(PAGE_H_MM - 6)
        );
      }

      if (idx > 0) doc.addPage();
      const imgData = canvas.toDataURL('image/png');
      doc.addImage(imgData, 'PNG', 0, 0, PAGE_W_MM, PAGE_H_MM, undefined, 'FAST');
    });

    doc.save(fileName);
  }
}

// ============================================================================
// 1. OFFICE EXPENSES & REIMBURSEMENT REPORT PDF
// ============================================================================

export interface PDFExportOptions {
  periodTitle?: string;
  totalExpense: number;
  totalReimbursed: number;
  pendingReimbursement: number;
  ownMoneyTotal?: number;
  officeCashTotal?: number;
}

export async function exportOfficeExpensesToPDF(
  expenses: Transaction[],
  summary: PDFExportOptions
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  const ownTotal =
    summary.ownMoneyTotal ??
    expenses
      .filter((t) => t.office_fund_source !== 'office_cash')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
  const officeCashTotal =
    summary.officeCashTotal ??
    expenses
      .filter((t) => t.office_fund_source === 'office_cash')
      .reduce((s, t) => s + Number(t.amount || 0), 0);

  builder.drawHeaderBanner({
    subtitle: 'OFFICE EXPENSES & REIMBURSEMENT REPORT (অফিস খরচ ও বিল রিপোর্ট)',
    subtitleColor: '#fde68a',
    accentColor: '#d97706',
    rightTitle: profile.name ? `${profile.name}` : undefined,
    rightMeta: `${profile.phone ? profile.phone + ' · ' : ''}Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL OFFICE EXPENSE (মোট)', value: formatCurrency(summary.totalExpense), color: '#1e293b' },
    { label: 'OWN MONEY (নিজের টাকায়)', value: formatCurrency(ownTotal), color: '#d97706' },
    { label: 'OFFICE CASH (অফিসের টাকায়)', value: formatCurrency(officeCashTotal), color: '#0284c7' },
    { label: 'PENDING RECEIVABLE (পাওনা)', value: formatCurrency(summary.pendingReimbursement), color: '#e11d48' },
  ]);

  const rows = expenses.map((tx, idx) => {
    const isOfficeCash = tx.office_fund_source === 'office_cash';
    const fundLabel = isOfficeCash ? 'অফিসের টাকায়' : 'নিজের টাকায়';
    const reimbursed = isOfficeCash ? 0 : Number(tx.reimbursed_amount || 0);
    const pending = isOfficeCash ? 0 : Math.max(0, Number(tx.amount || 0) - reimbursed);
    return [
      (idx + 1).toString(),
      formatDate(tx.date),
      tx.description || '-',
      fundLabel,
      tx.category || 'Office',
      tx.payment_method || '-',
      formatCurrency(tx.amount),
      isOfficeCash ? '-' : formatCurrency(reimbursed),
      isOfficeCash ? '-' : formatCurrency(pending),
      isOfficeCash ? 'Office Paid' : (tx.reimbursement_status || 'Not Submitted'),
    ];
  });

  if (rows.length === 0) {
    rows.push(['-', '-', 'No office expense records found', '-', '-', '-', formatCurrency(0), '-', '-', '-']);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 7, align: 'center' },
      { header: 'Date', widthMm: 18 },
      { header: 'Description', widthMm: 'auto' },
      { header: 'Fund Source', widthMm: 21, align: 'center' },
      { header: 'Category', widthMm: 20 },
      { header: 'Paid Via', widthMm: 15 },
      { header: 'Amount', widthMm: 19, align: 'right', bold: true },
      { header: 'Reimbursed', widthMm: 18, align: 'right' },
      { header: 'Pending', widthMm: 18, align: 'right', bold: true, color: '#d97706' },
      { header: 'Status', widthMm: 20, align: 'center' },
    ],
    rows,
    footerRow: [
      '',
      '',
      `Total (${summary.periodTitle || 'All Time'})`,
      '',
      '',
      '',
      formatCurrency(summary.totalExpense),
      formatCurrency(summary.totalReimbursed),
      formatCurrency(summary.pendingReimbursement),
      '',
    ],
    headerBg: '#1e293b',
    footerTextColor: '#0f172a',
    fontSizePt: 7.2,
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `Office_Expenses_${summary.periodTitle ? summary.periodTitle.replace(/\s+/g, '_') : 'Report'}_${dateStr}.pdf`;
  builder.save(fileName, 'Confidential Financial Statement · My Finance Manager');
}

// ============================================================================
// 2. SALARY & OFFICE EXPENSE RECONCILIATION STATEMENT PDF (বেতন ও অগ্রিম)
// ============================================================================

export interface SalaryAdvancePDFOptions {
  employeeName?: string;
  employeePhone?: string;
  totalAdvanceReceived: number;
  totalSalaryAdjusted: number;
  outstandingAdvance: number;
  salaryMonthFilter?: string;
  // Enhanced Monthly Salary + Own Office Expense Reconciliation fields
  monthLabel?: string;
  baseSalary?: number;
  ownOfficeExpenseTotal?: number;
  grossSalaryPayable?: number;
  netRemainingSalary?: number;
  monthlySalaries?: MonthlySalary[];
  ownOfficeExpenses?: Transaction[];
  ownOfficeSpentTotal?: number;
  ownOfficeReimbursedTotal?: number;
  officeCashTotal?: number;
  officeCashExpenses?: Transaction[];
}

export async function exportSalaryAdvanceStatementToPDF(
  advances: SalaryAdvance[],
  adjustments: SalaryAdjustment[],
  options: SalaryAdvancePDFOptions
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const employeeName = options.employeeName || profile.name || 'Employee';
  const employeePhone = options.employeePhone || profile.phone || '';
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  const isUnifiedSalaryReport = options.baseSalary !== undefined;

  if (isUnifiedSalaryReport) {
    const baseSalary = Number(options.baseSalary || 0);
    const ownExpense = Number(options.ownOfficeExpenseTotal || 0);
    const grossPayable = options.grossSalaryPayable ?? baseSalary + ownExpense;
    const totalAdvance = Number(options.totalAdvanceReceived || 0);
    const netRemaining = options.netRemainingSalary ?? grossPayable - totalAdvance;
    const periodText = options.monthLabel || 'All Months';

    builder.drawHeaderBanner({
      subtitle: `SALARY & OFFICE EXPENSE STATEMENT (বেতন ও হিসাব বিবরণী · ${periodText})`,
      subtitleColor: '#a7f3d0',
      accentColor: '#10b981',
      rightTitle: employeeName,
      rightMeta: `${employeePhone ? employeePhone + ' · ' : ''}Generated: ${generatedAt} (BST)`,
    });

    builder.drawKPICards([
      { label: 'MONTHLY SALARY (মূল বেতন)', value: formatCurrency(baseSalary), color: '#1e293b' },
      { label: '+ OWN OFFICE EXP (নিজের খরচ)', value: formatCurrency(ownExpense), color: '#d97706' },
      { label: '- SALARY ADVANCE (অগ্রিম)', value: formatCurrency(totalAdvance), color: '#e11d48' },
      {
        label: 'NET PAYABLE (অবশিষ্ট প্রাপ্য)',
        value: formatCurrency(netRemaining),
        color: netRemaining >= 0 ? '#059669' : '#dc2626',
      },
    ]);

    // Net Salary Calculation Formula Summary Table
    builder.drawSectionTitle(`1. Salary & Reimbursement Calculation Summary (${periodText})`);
    builder.drawTable({
      columns: [
        { header: 'Step', widthMm: 14, align: 'center' },
        { header: 'Calculation Component (হিসাবের বিবরণ)', widthMm: 'auto', bold: true },
        { header: 'Operation', widthMm: 26, align: 'center' },
        { header: 'Amount (BDT)', widthMm: 36, align: 'right', bold: true },
      ],
      rows: [
        ['1', 'মাসিক মূল বেতন (Monthly Base Salary)', 'Base (+)', formatCurrency(baseSalary)],
        ['2', 'নিজের টাকায় অফিস খরচ (Own-Money Office Expenses)', 'Add (+)', `+ ${formatCurrency(ownExpense)}`],
        ['3', 'মোট প্রাপ্য বেতন (Gross Salary Payable = Base + Own Expense)', 'Subtotal (=)', formatCurrency(grossPayable)],
        ['4', 'অগ্রিম বেতন গ্রহণ (Less: Salary Advances Taken)', 'Deduct (-)', `- ${formatCurrency(totalAdvance)}`],
      ],
      footerRow: [
        '=',
        netRemaining >= 0
          ? 'অবশিষ্ট প্রাপ্য নিট বেতন (Net Remaining Salary Payable)'
          : 'অতিরিক্ত অগ্রিম গৃহীত (Excess Advance Balance)',
        'NET PAYABLE',
        formatCurrency(netRemaining),
      ],
      headerBg: '#0f172a',
      footerTextColor: netRemaining >= 0 ? '#059669' : '#dc2626',
    });

    // Section 2: Monthly Base Salary Entries
    const salaryList = options.monthlySalaries || [];
    builder.drawSectionTitle('2. Monthly Base Salary Records (মাসিক মূল বেতনের হিসাব)');
    const salRows = salaryList.map((s, idx) => [
      (idx + 1).toString(),
      s.salary_month,
      s.notes || 'Monthly Base Salary',
      formatDate(s.created_at.slice(0, 10)),
      formatCurrency(s.amount),
    ]);
    if (salRows.length === 0) {
      salRows.push(['-', periodText, 'No monthly base salary entry recorded for this period', '-', formatCurrency(0)]);
    }
    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Salary Month', widthMm: 32, bold: true },
        { header: 'Notes / Description', widthMm: 'auto' },
        { header: 'Recorded Date', widthMm: 28 },
        { header: 'Amount', widthMm: 30, align: 'right', bold: true, color: '#059669' },
      ],
      rows: salRows,
      footerRow: ['', '', 'Total Base Salary', '', formatCurrency(baseSalary)],
      headerBg: '#1e293b',
    });

    // Section 3: Own-Money Office Expenses
    const ownExpList = options.ownOfficeExpenses || [];
    builder.drawSectionTitle('3. Own-Money Office Expenses (নিজের টাকায় অফিস খরচ)');
    const expRows = ownExpList.map((tx, idx) => {
      const amt = Number(tx.amount || 0);
      const reimb = Number(tx.reimbursed_amount || 0);
      const pending = Math.max(0, amt - reimb);
      const statusTxt =
        pending === 0
          ? 'পরিশোধিত (Paid)'
          : reimb > 0
          ? `বকেয়া ${formatCurrency(pending)}`
          : 'বকেয়া (Pending)';
      return [
        (idx + 1).toString(),
        formatDate(tx.date),
        tx.description || '-',
        tx.category || 'Office',
        statusTxt,
        formatCurrency(amt),
        formatCurrency(pending),
      ];
    });
    if (expRows.length === 0) {
      expRows.push(['-', '-', 'No own-money office expenses for this period', '-', '-', formatCurrency(0), formatCurrency(0)]);
    }
    const spentOwnTotal =
      options.ownOfficeSpentTotal ??
      ownExpList.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Date', widthMm: 22 },
        { header: 'Description', widthMm: 'auto' },
        { header: 'Category', widthMm: 24 },
        { header: 'Status', widthMm: 26, align: 'center' },
        { header: 'Spent', widthMm: 22, align: 'right' },
        { header: 'Unpaid Amt', widthMm: 24, align: 'right', bold: true, color: '#d97706' },
      ],
      rows: expRows,
      footerRow: ['', '', 'Total Own-Money Office Expenses', '', '', formatCurrency(spentOwnTotal), formatCurrency(ownExpense)],
      headerBg: '#b45309',
      footerTextColor: '#b45309',
    });

    if (options.officeCashExpenses && options.officeCashExpenses.length > 0) {
      builder.drawSectionTitle('3b. Office-Cash Expenses (অফিসের টাকায় খরচ · বেতনে যোগ হবে না)');
      const ocRows = options.officeCashExpenses.map((tx, idx) => [
        (idx + 1).toString(),
        formatDate(tx.date),
        tx.description || '-',
        tx.category || 'Office',
        tx.payment_method || 'Office Cash',
        formatCurrency(tx.amount),
      ]);
      builder.drawTable({
        columns: [
          { header: '#', widthMm: 8, align: 'center' },
          { header: 'Date', widthMm: 24 },
          { header: 'Description', widthMm: 'auto' },
          { header: 'Category', widthMm: 28 },
          { header: 'Paid Via', widthMm: 24 },
          { header: 'Amount', widthMm: 26, align: 'right', bold: true, color: '#0284c7' },
        ],
        rows: ocRows,
        footerRow: [
          '',
          '',
          'Total Office-Cash Costing (Excluded from Salary)',
          '',
          '',
          formatCurrency(options.officeCashTotal ?? 0),
        ],
        headerBg: '#0369a1',
        footerTextColor: '#0369a1',
      });
    }

    // Section 4: Salary Advances Taken
    builder.drawSectionTitle('4. Salary Advances Received from Office (গৃহীত অগ্রিম বেতন)');
    const advancesRows = advances.map((adv, idx) => [
      (idx + 1).toString(),
      formatDate(adv.date),
      adv.purpose || 'Salary Advance',
      adv.received_from || 'Office Manager',
      adv.payment_method || 'Cash',
      formatCurrency(adv.amount),
    ]);
    if (advancesRows.length === 0) {
      advancesRows.push(['-', '-', 'No salary advances taken for this period', '-', '-', formatCurrency(0)]);
    }
    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Date', widthMm: 24 },
        { header: 'Purpose / Note', widthMm: 'auto' },
        { header: 'Received From', widthMm: 32 },
        { header: 'Method', widthMm: 24 },
        { header: 'Advance Amt', widthMm: 28, align: 'right', bold: true, color: '#e11d48' },
      ],
      rows: advancesRows,
      footerRow: ['', '', 'Total Salary Advances Deducted', '', '', formatCurrency(totalAdvance)],
      headerBg: '#be123c',
      footerTextColor: '#be123c',
    });

    const summaryCallout =
      netRemaining >= 0
        ? `অবশিষ্ট প্রাপ্য বেতন: ${formatCurrency(netRemaining)} (মূল বেতন ${formatCurrency(baseSalary)} + নিজের খরচ ${formatCurrency(ownExpense)} − অগ্রিম ${formatCurrency(totalAdvance)})`
        : `অতিরিক্ত অগ্রিম গৃহীত: ${formatCurrency(Math.abs(netRemaining))} (মোট প্রাপ্য ${formatCurrency(grossPayable)} − অগ্রিম ${formatCurrency(totalAdvance)})`;

    builder.drawCalloutBox({
      text: summaryCallout,
      bgColor: netRemaining >= 0 ? '#ecfdf5' : '#fef3c7',
      borderColor: netRemaining >= 0 ? '#10b981' : '#f59e0b',
      textColor: '#0f172a',
    });

    builder.drawSignatures({
      leftTitle: 'Employee Signature',
      leftSub: employeeName,
      rightTitle: 'Authorized Office Accounts / HR',
      rightSub: 'Signature & Date',
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    const cleanName = employeeName.replace(/[^a-zA-Z0-9]/g, '_') || 'Employee';
    builder.save(
      `Salary_Statement_${cleanName}_${dateStr}.pdf`,
      'Official Monthly Salary & Expense Reconciliation Statement · Confidential'
    );
    return;
  }

  // Legacy fallback (if called solely with advance & adjustment summary)
  builder.drawHeaderBanner({
    subtitle: 'SALARY ADVANCE & SETTLEMENT STATEMENT (অগ্রিম বেতন ও সমন্বয়)',
    subtitleColor: '#a7f3d0',
    accentColor: '#10b981',
    rightTitle: `Employee: ${employeeName}`,
    rightMeta: `${employeePhone ? employeePhone + ' · ' : ''}Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL ADVANCE RECEIVED', value: formatCurrency(options.totalAdvanceReceived), color: '#1e293b' },
    { label: 'TOTAL SALARY ADJUSTED', value: formatCurrency(options.totalSalaryAdjusted), color: '#059669' },
    {
      label: 'OUTSTANDING ADVANCE BALANCE',
      value: formatCurrency(options.outstandingAdvance),
      color: options.outstandingAdvance > 0 ? '#d97706' : '#059669',
    },
  ]);

  builder.drawSectionTitle('1. Itemized Salary Advances Received from Office (গৃহীত অগ্রিম বেতন)');
  const advancesRows = advances.map((adv, idx) => [
    (idx + 1).toString(),
    formatDate(adv.date),
    adv.purpose || 'Salary Advance',
    adv.received_from || 'Office Manager',
    adv.payment_method || 'Cash',
    formatCurrency(adv.amount),
  ]);
  if (advancesRows.length === 0) {
    advancesRows.push(['-', '-', 'No advances recorded', '-', '-', formatCurrency(0)]);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 8, align: 'center' },
      { header: 'Date', widthMm: 24 },
      { header: 'Purpose / Note', widthMm: 'auto' },
      { header: 'Received From', widthMm: 32 },
      { header: 'Method', widthMm: 24 },
      { header: 'Amount', widthMm: 28, align: 'right', bold: true },
    ],
    rows: advancesRows,
    footerRow: ['', '', 'Total Advance Received', '', '', formatCurrency(options.totalAdvanceReceived)],
    headerBg: '#1e293b',
  });

  builder.drawSectionTitle('2. Monthly Salary Deductions & Payroll Adjustments (বেতন থেকে সমন্বয়)');
  const adjRows = adjustments.map((adj, idx) => [
    (idx + 1).toString(),
    formatDate(adj.adjustment_date),
    adj.salary_month || '-',
    adj.notes || 'Monthly salary adjustment',
    formatCurrency(adj.amount),
  ]);
  if (adjRows.length === 0) {
    adjRows.push(['-', '-', 'No monthly deductions recorded yet', '-', formatCurrency(0)]);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 8, align: 'center' },
      { header: 'Date', widthMm: 26 },
      { header: 'Salary Month', widthMm: 34 },
      { header: 'Notes / Voucher Ref', widthMm: 'auto' },
      { header: 'Deducted', widthMm: 32, align: 'right', bold: true },
    ],
    rows: adjRows,
    footerRow: ['', '', 'Total Salary Adjusted', '', formatCurrency(options.totalSalaryAdjusted)],
    headerBg: '#059669',
    footerTextColor: '#059669',
  });

  const statusNote =
    options.outstandingAdvance > 0
      ? `NET REMAINING ADVANCE OWED TO COMPANY: ${formatCurrency(options.outstandingAdvance)} (Payable from subsequent salary)`
      : 'ALL ADVANCES FULLY SETTLED & RECONCILED. NO OUTSTANDING BALANCE.';

  builder.drawCalloutBox({
    text: statusNote,
    bgColor: options.outstandingAdvance > 0 ? '#fef3c7' : '#ecfdf5',
    borderColor: options.outstandingAdvance > 0 ? '#f59e0b' : '#10b981',
    textColor: '#0f172a',
  });

  builder.drawSignatures({
    leftTitle: 'Employee Signature',
    leftSub: employeeName,
    rightTitle: 'Authorized Office Accounts / HR',
    rightSub: 'Signature & Date',
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  const cleanName = employeeName.replace(/[^a-zA-Z0-9]/g, '_') || 'Employee';
  builder.save(
    `Salary_Advance_Statement_${cleanName}_${dateStr}.pdf`,
    'Official Salary & Advance Statement · Confidential'
  );
}

// ============================================================================
// 3. MONEY LENT REPORT PDF (ধার দেওয়া হিসাব)
// ============================================================================

export interface MoneyLentPDFOptions {
  periodTitle?: string;
  totalLent: number;
  totalCollected: number;
  remainingReceivable: number;
}

export async function exportMoneyLentReportToPDF(
  records: Lending[],
  collections: LendingCollection[],
  options: MoneyLentPDFOptions
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  builder.drawHeaderBanner({
    subtitle: 'MONEY LENT REPORT & RECEIVABLES STATEMENT (ধার দেওয়া হিসাব)',
    subtitleColor: '#bfdbfe',
    accentColor: '#2563eb',
    rightTitle: `Account Holder: ${profile.name || 'Owner'}`,
    rightMeta: `${profile.phone ? profile.phone + ' · ' : ''}Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL MONEY LENT', value: formatCurrency(options.totalLent), color: '#2563eb' },
    { label: 'TOTAL COLLECTED BACK', value: formatCurrency(options.totalCollected), color: '#059669' },
    { label: 'REMAINING RECEIVABLE', value: formatCurrency(options.remainingReceivable), color: '#d97706' },
    { label: 'FILTERED PERIOD', value: options.periodTitle || 'All Records', color: '#1e293b' },
  ]);

  builder.drawSectionTitle('1. Itemized Money Lent Records (যে টাকা অন্যকে ধার দেওয়া হয়েছে)');
  const rows = records.map((l, idx) => {
    const remaining = Math.max(0, l.amount - (l.collected_amount || 0));
    return [
      (idx + 1).toString(),
      formatDate(l.lending_date),
      l.person_name,
      l.payment_method || 'Cash',
      l.purpose || '-',
      formatCurrency(l.amount),
      formatCurrency(l.collected_amount || 0),
      formatCurrency(remaining),
      l.status,
    ];
  });
  if (rows.length === 0) {
    rows.push(['-', '-', 'No money lent records found', '-', '-', formatCurrency(0), formatCurrency(0), formatCurrency(0), '-']);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 7, align: 'center' },
      { header: 'Date', widthMm: 20 },
      { header: "Borrower's Name", widthMm: 28, bold: true },
      { header: 'Method', widthMm: 16 },
      { header: 'Purpose / Notes', widthMm: 'auto' },
      { header: 'Lent', widthMm: 21, align: 'right', bold: true },
      { header: 'Collected', widthMm: 21, align: 'right' },
      { header: 'Remaining', widthMm: 21, align: 'right', bold: true, color: '#d97706' },
      { header: 'Status', widthMm: 22, align: 'center' },
    ],
    rows,
    footerRow: [
      '',
      '',
      'Total',
      '',
      '',
      formatCurrency(options.totalLent),
      formatCurrency(options.totalCollected),
      formatCurrency(options.remainingReceivable),
      '',
    ],
    headerBg: '#1e3a8a',
    footerTextColor: '#1e3a8a',
    fontSizePt: 7.4,
  });

  if (collections.length > 0) {
    builder.drawSectionTitle('2. Installment Collection Receipts (আদায়কৃত কিস্তির বিবরণ)');
    const colRows = collections.map((c, idx) => {
      const parentLending = records.find((l) => l.id === c.lending_id);
      return [
        (idx + 1).toString(),
        formatDate(c.collection_date),
        parentLending ? parentLending.person_name : 'Lent Loan',
        c.payment_method || 'Cash',
        c.notes || 'Collection receipt',
        formatCurrency(c.amount),
      ];
    });

    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Collection Date', widthMm: 24 },
        { header: 'Collected From', widthMm: 34, bold: true },
        { header: 'Method', widthMm: 22 },
        { header: 'Notes / Ref', widthMm: 'auto' },
        { header: 'Amount', widthMm: 26, align: 'right', bold: true, color: '#059669' },
      ],
      rows: colRows,
      headerBg: '#059669',
    });
  }

  builder.drawSignatures({
    leftTitle: 'Lender Signature',
    leftSub: profile.name || 'Account Holder',
    rightTitle: 'Borrower / Witness Acknowledgment',
    rightSub: 'Signature & Date',
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  builder.save(
    `Money_Lent_Report_${dateStr}.pdf`,
    'Official Money Lent Statement · My Finance Manager'
  );
}

// ============================================================================
// 4. MONEY BORROWED & REPAID REPORT PDF (ধার নেওয়া ও পরিশোধের হিসাব)
// ============================================================================

export interface MoneyBorrowedPDFOptions {
  periodTitle?: string;
  totalBorrowed: number;
  totalRepaid: number;
  remainingDebt: number;
}

export async function exportBorrowedAndRepaidReportToPDF(
  borrowings: Borrowing[],
  repayments: BorrowingRepayment[],
  options: MoneyBorrowedPDFOptions
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  builder.drawHeaderBanner({
    subtitle: 'MONEY BORROWED & REPAID STATEMENT (ধার নেওয়া ও পরিশোধের বিবরণী)',
    subtitleColor: '#fed7aa',
    accentColor: '#ea580c',
    rightTitle: `Borrower: ${profile.name || 'Owner'}`,
    rightMeta: `${profile.phone ? profile.phone + ' · ' : ''}Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL BORROWED (GROSS)', value: formatCurrency(options.totalBorrowed), color: '#ea580c' },
    { label: 'TOTAL REPAID TO DATE', value: formatCurrency(options.totalRepaid), color: '#059669' },
    { label: 'REMAINING DEBT (LIABILITY)', value: formatCurrency(options.remainingDebt), color: '#dc2626' },
    { label: 'FILTERED PERIOD', value: options.periodTitle || 'All Records', color: '#1e293b' },
  ]);

  builder.drawSectionTitle('1. Itemized Borrowed Money Records (যে টাকা ধার নেওয়া হয়েছে)');
  const rows = borrowings.map((b, idx) => {
    const remaining = Math.max(0, b.amount - (b.repaid_amount || 0));
    return [
      (idx + 1).toString(),
      formatDate(b.borrowed_date),
      b.person_name,
      b.payment_method || 'Cash',
      b.purpose || '-',
      formatCurrency(b.amount),
      formatCurrency(b.repaid_amount || 0),
      formatCurrency(remaining),
      b.status,
    ];
  });
  if (rows.length === 0) {
    rows.push(['-', '-', 'No borrowing records found', '-', '-', formatCurrency(0), formatCurrency(0), formatCurrency(0), '-']);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 7, align: 'center' },
      { header: 'Date', widthMm: 20 },
      { header: "Lender's Name", widthMm: 28, bold: true },
      { header: 'Method', widthMm: 16 },
      { header: 'Purpose / Notes', widthMm: 'auto' },
      { header: 'Borrowed', widthMm: 21, align: 'right', bold: true },
      { header: 'Repaid', widthMm: 21, align: 'right' },
      { header: 'Remaining', widthMm: 21, align: 'right', bold: true, color: '#dc2626' },
      { header: 'Status', widthMm: 22, align: 'center' },
    ],
    rows,
    footerRow: [
      '',
      '',
      'Total',
      '',
      '',
      formatCurrency(options.totalBorrowed),
      formatCurrency(options.totalRepaid),
      formatCurrency(options.remainingDebt),
      '',
    ],
    headerBg: '#9a3412',
    footerTextColor: '#9a3412',
    fontSizePt: 7.4,
  });

  if (repayments.length > 0) {
    builder.drawSectionTitle('2. Installment Repayment Vouchers (ঋণ পরিশোধের ভাউচারসমূহ)');
    const repRows = repayments.map((r, idx) => {
      const parentBorrowing = borrowings.find((b) => b.id === r.borrowing_id);
      return [
        (idx + 1).toString(),
        formatDate(r.payment_date),
        parentBorrowing ? parentBorrowing.person_name : 'Debt Loan',
        'পরিশোধ (Repaid)',
        r.payment_method || 'Cash',
        r.notes || 'Installment repayment',
        formatCurrency(r.amount),
      ];
    });

    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Repayment Date', widthMm: 22 },
        { header: 'Repaid To', widthMm: 30, bold: true },
        { header: 'Type', widthMm: 24 },
        { header: 'Method', widthMm: 18 },
        { header: 'Notes / Ref', widthMm: 'auto' },
        { header: 'Amount', widthMm: 25, align: 'right', bold: true, color: '#059669' },
      ],
      rows: repRows,
      headerBg: '#059669',
    });
  }

  builder.drawSignatures({
    leftTitle: 'Borrower Signature',
    leftSub: profile.name || 'Account Holder',
    rightTitle: 'Lender / Accounts Acknowledgment',
    rightSub: 'Signature & Date',
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  builder.save(
    `Money_Borrowed_And_Repaid_Report_${dateStr}.pdf`,
    'Official Money Borrowed Statement · My Finance Manager'
  );
}

// ============================================================================
// 5. PERSONAL EXPENSES REPORT PDF (ব্যক্তিগত খরচের হিসাব)
// ============================================================================

export interface PersonalExpensesPDFOptions {
  periodTitle?: string;
  topCategory?: string;
}

export async function exportPersonalExpensesToPDF(
  expenses: Transaction[],
  options: PersonalExpensesPDFOptions = {}
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  const totalAmount = expenses.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  const catTotals: Record<string, number> = {};
  expenses.forEach((tx) => {
    catTotals[tx.category] = (catTotals[tx.category] || 0) + Number(tx.amount || 0);
  });
  const computedTopCat = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

  builder.drawHeaderBanner({
    subtitle: 'PERSONAL EXPENSES REPORT (ব্যক্তিগত খরচের বিবরণী)',
    subtitleColor: '#fecdd3',
    accentColor: '#e11d48',
    rightTitle: profile.name ? `Account: ${profile.name}` : undefined,
    rightMeta: `Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL PERSONAL EXPENSE', value: formatCurrency(totalAmount), color: '#e11d48' },
    { label: 'TOTAL ENTRIES', value: `${expenses.length} items`, color: '#1e293b' },
    { label: 'TOP CATEGORY', value: options.topCategory || computedTopCat, color: '#0f172a' },
    { label: 'REPORT PERIOD', value: options.periodTitle || 'All Time', color: '#334155' },
  ]);

  const rows = expenses.map((tx, idx) => [
    (idx + 1).toString(),
    formatDate(tx.date),
    tx.description || '-',
    tx.category || 'Personal',
    tx.payment_method || tx.account_name || 'Cash',
    tx.notes || '-',
    formatCurrency(tx.amount),
  ]);

  if (rows.length === 0) {
    rows.push(['-', '-', 'No personal expenses found', '-', '-', '-', formatCurrency(0)]);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 8, align: 'center' },
      { header: 'Date', widthMm: 22 },
      { header: 'Description', widthMm: 'auto' },
      { header: 'Category', widthMm: 28 },
      { header: 'Paid Via', widthMm: 22 },
      { header: 'Notes', widthMm: 32 },
      { header: 'Amount', widthMm: 26, align: 'right', bold: true, color: '#e11d48' },
    ],
    rows,
    footerRow: ['', '', 'Total Personal Expense', '', '', '', formatCurrency(totalAmount)],
    headerBg: '#be123c',
    footerTextColor: '#be123c',
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  builder.save(
    `Personal_Expenses_Report_${dateStr}.pdf`,
    'Personal Expenses Statement · My Finance Manager'
  );
}

// ============================================================================
// 6. INCOME & REVENUE REPORT PDF (আয় ও রাজস্ব বিবরণী)
// ============================================================================

export interface IncomePDFOptions {
  periodTitle?: string;
}

export async function exportIncomeToPDF(
  incomes: Transaction[],
  options: IncomePDFOptions = {}
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  const totalIncome = incomes.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  const catTotals: Record<string, number> = {};
  incomes.forEach((tx) => {
    catTotals[tx.category] = (catTotals[tx.category] || 0) + Number(tx.amount || 0);
  });
  const topSource = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

  builder.drawHeaderBanner({
    subtitle: 'INCOME & REVENUE REPORT (আয় ও রাজস্ব বিবরণী)',
    subtitleColor: '#a7f3d0',
    accentColor: '#059669',
    rightTitle: profile.name ? `Account: ${profile.name}` : undefined,
    rightMeta: `Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL INCOME', value: formatCurrency(totalIncome), color: '#059669' },
    { label: 'INCOME ENTRIES', value: `${incomes.length} records`, color: '#1e293b' },
    { label: 'PRIMARY SOURCE', value: topSource, color: '#0f172a' },
    { label: 'REPORT PERIOD', value: options.periodTitle || 'All Time', color: '#334155' },
  ]);

  const rows = incomes.map((tx, idx) => [
    (idx + 1).toString(),
    formatDate(tx.date),
    tx.description || '-',
    tx.category || 'Income',
    tx.account_name || tx.payment_method || 'Cash',
    tx.notes || '-',
    formatCurrency(tx.amount),
  ]);

  if (rows.length === 0) {
    rows.push(['-', '-', 'No income records found', '-', '-', '-', formatCurrency(0)]);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 8, align: 'center' },
      { header: 'Date', widthMm: 22 },
      { header: 'Source / Description', widthMm: 'auto' },
      { header: 'Category', widthMm: 28 },
      { header: 'Account / Method', widthMm: 24 },
      { header: 'Notes', widthMm: 30 },
      { header: 'Amount', widthMm: 26, align: 'right', bold: true, color: '#059669' },
    ],
    rows,
    footerRow: ['', '', 'Total Income', '', '', '', formatCurrency(totalIncome)],
    headerBg: '#047857',
    footerTextColor: '#047857',
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  builder.save(
    `Income_Report_${dateStr}.pdf`,
    'Income & Revenue Statement · My Finance Manager'
  );
}

// ============================================================================
// 7. UNIVERSAL TRANSACTIONS LEDGER PDF (সার্বজনীন লেনদেন লেজার)
// ============================================================================

export async function exportTransactionsToPDF(
  transactions: Transaction[],
  periodTitle = 'All Transactions'
) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  let totalIncome = 0;
  let totalPersonal = 0;
  let totalOffice = 0;
  transactions.forEach((tx) => {
    if (tx.type === 'income') totalIncome += Number(tx.amount || 0);
    else if (tx.type === 'personal_expense') totalPersonal += Number(tx.amount || 0);
    else if (tx.type === 'office_expense') totalOffice += Number(tx.amount || 0);
  });

  const netCashflow = totalIncome - (totalPersonal + totalOffice);

  builder.drawHeaderBanner({
    subtitle: 'UNIVERSAL TRANSACTION LEDGER (সার্বজনীন লেনদেন বিবরণী)',
    subtitleColor: '#cbd5e1',
    accentColor: '#10b981',
    rightTitle: profile.name ? `Account: ${profile.name}` : undefined,
    rightMeta: `Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL INCOME', value: formatCurrency(totalIncome), color: '#059669' },
    { label: 'PERSONAL + OFFICE', value: formatCurrency(totalPersonal + totalOffice), color: '#e11d48' },
    {
      label: 'NET CASHFLOW',
      value: formatCurrency(netCashflow),
      color: netCashflow >= 0 ? '#059669' : '#dc2626',
    },
    { label: 'SCOPE / ENTRIES', value: `${transactions.length} (${periodTitle})`, color: '#1e293b' },
  ]);

  const rows = transactions.map((tx, idx) => {
    const typeLabel =
      tx.type === 'income'
        ? 'Income (আয়)'
        : tx.type === 'office_expense'
        ? 'Office (অফিস)'
        : 'Personal (ব্যক্তিগত)';
    const sign = tx.type === 'income' ? '+' : '-';
    return [
      (idx + 1).toString(),
      formatDate(tx.date),
      typeLabel,
      tx.category || '-',
      tx.description || '-',
      tx.payment_method || tx.account_name || '-',
      `${sign} ${formatCurrency(tx.amount)}`,
    ];
  });

  if (rows.length === 0) {
    rows.push(['-', '-', '-', '-', 'No transactions found', '-', formatCurrency(0)]);
  }

  builder.drawTable({
    columns: [
      { header: '#', widthMm: 8, align: 'center' },
      { header: 'Date', widthMm: 21 },
      { header: 'Type', widthMm: 28 },
      { header: 'Category', widthMm: 26 },
      { header: 'Description', widthMm: 'auto' },
      { header: 'Paid Via', widthMm: 22 },
      { header: 'Amount', widthMm: 26, align: 'right', bold: true },
    ],
    rows,
    headerBg: '#0f172a',
    fontSizePt: 7.4,
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  builder.save(
    `Transactions_Ledger_${dateStr}.pdf`,
    'Universal Transaction Ledger · My Finance Manager'
  );
}

// ============================================================================
// 8. UNIVERSAL COMPLETE FINANCIAL ARCHIVE PDF (সম্পূর্ণ আর্থিক রিপোর্ট)
// ============================================================================

export async function exportUniversalFinancialArchiveToPDF(data: {
  accounts: Account[];
  transactions: Transaction[];
  borrowings: Borrowing[];
  lendings: Lending[];
  salaryAdvances?: SalaryAdvance[];
}) {
  await ensureFontsLoaded();
  const profile = getSavedUserProfile();
  const generatedAt = getDhakaTimestamp();
  const builder = await createPDFBuilder(profile.avatar);

  const totalBalance = data.accounts.reduce((s, a) => s + Number(a.balance || 0), 0);
  const totalIncome = data.transactions
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalExpenses = data.transactions
    .filter((t) => t.type !== 'income')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const netDebt = data.borrowings.reduce(
    (s, b) => s + Math.max(0, Number(b.amount) - Number(b.repaid_amount || 0)),
    0
  );

  builder.drawHeaderBanner({
    subtitle: 'COMPLETE FINANCIAL ARCHIVE & AUDIT STATEMENT (পূর্ণাঙ্গ আর্থিক প্রতিবেদন)',
    subtitleColor: '#a7f3d0',
    accentColor: '#059669',
    rightTitle: `Account Holder: ${profile.name || 'Owner'}`,
    rightMeta: `${profile.phone ? profile.phone + ' · ' : ''}Generated: ${generatedAt} (BST)`,
  });

  builder.drawKPICards([
    { label: 'TOTAL BALANCE', value: formatCurrency(totalBalance), color: '#059669' },
    { label: 'TOTAL INCOME', value: formatCurrency(totalIncome), color: '#2563eb' },
    { label: 'TOTAL EXPENSES', value: formatCurrency(totalExpenses), color: '#e11d48' },
    { label: 'REMAINING DEBT', value: formatCurrency(netDebt), color: '#d97706' },
  ]);

  // Section 1: Accounts
  if (data.accounts.length > 0) {
    builder.drawSectionTitle('1. Wallets & Accounts Summary (অ্যাকাউন্ট ও ওয়ালেটসমূহ)');
    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Account Name', widthMm: 'auto', bold: true },
        { header: 'Type', widthMm: 36 },
        { header: 'Account Number', widthMm: 38 },
        { header: 'Current Balance', widthMm: 34, align: 'right', bold: true, color: '#059669' },
      ],
      rows: data.accounts.map((acc, idx) => [
        (idx + 1).toString(),
        acc.name,
        acc.type,
        acc.account_number || '-',
        formatCurrency(acc.balance),
      ]),
      footerRow: ['', 'Total Balance', '', '', formatCurrency(totalBalance)],
      headerBg: '#1e293b',
    });
  }

  // Section 2: Transactions
  builder.drawSectionTitle(
    `2. Transactions Ledger (${data.transactions.length}টি লেনদেন)`
  );
  const txRows = data.transactions.map((tx, idx) => {
    const typeLabel =
      tx.type === 'income'
        ? 'Income (আয়)'
        : tx.type === 'office_expense'
        ? 'Office (অফিস)'
        : 'Personal (ব্যক্তিগত)';
    return [
      (idx + 1).toString(),
      formatDate(tx.date),
      typeLabel,
      tx.category || '-',
      tx.description || '-',
      tx.payment_method || '-',
      formatCurrency(tx.amount),
    ];
  });
  if (txRows.length === 0) {
    txRows.push(['-', '-', '-', '-', 'No transactions recorded', '-', formatCurrency(0)]);
  }
  builder.drawTable({
    columns: [
      { header: '#', widthMm: 8, align: 'center' },
      { header: 'Date', widthMm: 21 },
      { header: 'Type', widthMm: 26 },
      { header: 'Category', widthMm: 25 },
      { header: 'Description', widthMm: 'auto' },
      { header: 'Method', widthMm: 20 },
      { header: 'Amount', widthMm: 25, align: 'right', bold: true },
    ],
    rows: txRows,
    headerBg: '#0f172a',
    fontSizePt: 7.3,
  });

  // Section 3: Borrowings
  if (data.borrowings.length > 0) {
    builder.drawSectionTitle('3. Borrowed Debt Records (ধার নেওয়া ও ঋণের হিসাব)');
    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Date', widthMm: 22 },
        { header: 'Lender', widthMm: 34, bold: true },
        { header: 'Purpose', widthMm: 'auto' },
        { header: 'Borrowed', widthMm: 24, align: 'right' },
        { header: 'Repaid', widthMm: 24, align: 'right' },
        { header: 'Remaining', widthMm: 24, align: 'right', bold: true, color: '#dc2626' },
      ],
      rows: data.borrowings.map((b, idx) => [
        (idx + 1).toString(),
        formatDate(b.borrowed_date),
        b.person_name,
        b.purpose || '-',
        formatCurrency(b.amount),
        formatCurrency(b.repaid_amount || 0),
        formatCurrency(Math.max(0, b.amount - (b.repaid_amount || 0))),
      ]),
      headerBg: '#9a3412',
    });
  }

  // Section 4: Lendings
  if (data.lendings.length > 0) {
    builder.drawSectionTitle('4. Money Lent Receivables (অন্যকে ধার দেওয়া হিসাব)');
    builder.drawTable({
      columns: [
        { header: '#', widthMm: 8, align: 'center' },
        { header: 'Date', widthMm: 22 },
        { header: 'Borrower', widthMm: 34, bold: true },
        { header: 'Purpose', widthMm: 'auto' },
        { header: 'Lent', widthMm: 24, align: 'right' },
        { header: 'Collected', widthMm: 24, align: 'right' },
        { header: 'Pending', widthMm: 24, align: 'right', bold: true, color: '#2563eb' },
      ],
      rows: data.lendings.map((l, idx) => [
        (idx + 1).toString(),
        formatDate(l.lending_date),
        l.person_name,
        l.purpose || '-',
        formatCurrency(l.amount),
        formatCurrency(l.collected_amount || 0),
        formatCurrency(Math.max(0, l.amount - (l.collected_amount || 0))),
      ]),
      headerBg: '#1e3a8a',
    });
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  builder.save(
    `My_Finance_Complete_Report_${dateStr}.pdf`,
    'Complete Financial Statement Archive · My Finance Manager'
  );
}
