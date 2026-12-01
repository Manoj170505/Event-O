import 'regenerator-runtime/runtime.js';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import qrcode from '../public/assets/vendor/qrcode-generator.mjs';
import { latinFontBase64, tamilFontBase64 } from './email-pass-fonts.js';
import { expoLogoPngBase64 } from './email-pass-logo.js';
import { getObject, s3Config } from './s3.js';

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
});
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Exact palette from src/visitor.css
const BG_OUTER = rgb(0.953, 0.965, 0.929);     // #f3f6ed
const PAPER = rgb(1, 1, 1);                     // #ffffff
const PANEL_TINT = rgb(0.969, 0.980, 0.953);    // #f7faf3
const BORDER = rgb(0.878, 0.910, 0.871);        // #e0e8de
const DASH_COLOR = rgb(0.776, 0.816, 0.773);    // #c6d0c5
const QR_SHADOW = rgb(0.933, 0.949, 0.925);     // subtle QR card edge
const INK = rgb(0.094, 0.192, 0.149);           // #183126
const MUTED = rgb(0.325, 0.392, 0.353);         // #53645a

export function passDates(event) {
  const starts = event.startsOn ? dateFormat.format(new Date(event.startsOn)) : '';
  const ends = event.endsOn && event.endsOn !== event.startsOn
    ? dateFormat.format(new Date(event.endsOn))
    : '';
  return [starts, ends].filter(Boolean).join(' – ');
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function accent(value) {
  if (!/^#[a-f0-9]{6}$/i.test(value)) return rgb(0.067, 0.329, 0.208); // #115435
  return rgb(...value.slice(1).match(/../g).map((component) => parseInt(component, 16) / 255));
}

function canEncodeWith(font, text) {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

function buildFontSets(regularStd, boldStd, unicodeFonts) {
  return {
    regular: [regularStd, ...unicodeFonts],
    bold: [boldStd, ...unicodeFonts],
  };
}

function fontRuns(value, fontList) {
  const runs = [];
  for (const { segment } of graphemes.segment(value)) {
    const chosen = fontList.find((entry) => entry.supports(segment));
    if (!chosen) return null;
    const last = runs.at(-1);
    if (last?.font === chosen.font) last.text += segment;
    else runs.push({ font: chosen.font, text: segment });
  }
  return runs;
}

function widthOf(runs, size, tracking = 0) {
  let width = 0;
  let charCount = 0;
  for (const run of runs) {
    width += run.font.widthOfTextAtSize(run.text, size);
    charCount += [...graphemes.segment(run.text)].length;
  }
  if (tracking && charCount > 1) width += tracking * (charCount - 1);
  return width;
}

function splitText(text, size, maxWidth, fontList, tracking = 0) {
  const lines = [];
  let line = '';
  for (const { segment } of graphemes.segment(text)) {
    const candidate = line + segment;
    const candidateRuns = fontRuns(candidate, fontList);
    if (line && candidateRuns && widthOf(candidateRuns, size, tracking) > maxWidth) {
      const space = line.lastIndexOf(' ');
      if (space > 0) {
        lines.push(line.slice(0, space));
        line = line.slice(space + 1) + segment;
      } else {
        lines.push(line);
        line = segment.trimStart();
      }
      continue;
    }
    line = candidate;
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

function drawLines(page, fontSets, value, {
  x,
  y,
  maxWidth,
  size = 12,
  lineHeight = 1.3,
  maximum = 2,
  color = INK,
  bold = false,
  align = 'left',
  tracking = 0,
  fallback = '',
}) {
  const clean = String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (!clean) return y;
  const fontList = bold ? fontSets.bold : fontSets.regular;
  const text = fontRuns(clean, fontList) ? clean : fallback;
  if (!text) return y;
  const lines = splitText(text, size, maxWidth, fontList, tracking);
  if (lines.length > maximum) {
    lines.length = maximum;
    let last = lines[maximum - 1];
    while (last.length > 3 && widthOf(fontRuns(last + '...', fontList), size, tracking) > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[maximum - 1] = last + '...';
  }
  for (const line of lines) {
    const runs = fontRuns(line, fontList);
    if (!runs) continue;
    const lineWidth = widthOf(runs, size, tracking);
    let cursorX = align === 'center' ? x - lineWidth / 2 : x;
    if (tracking) {
      for (const { font, text: run } of runs) {
        for (const { segment } of graphemes.segment(run)) {
          page.drawText(segment, { x: cursorX, y, size, color, font });
          cursorX += font.widthOfTextAtSize(segment, size) + tracking;
        }
      }
    } else {
      for (const { font, text: run } of runs) {
        page.drawText(run, { x: cursorX, y, size, color, font });
        cursorX += font.widthOfTextAtSize(run, size);
      }
    }
    y -= size * lineHeight;
  }
  return y;
}

// SVG path for rounded rectangle in SVG coordinates (y increases downward)
function roundedRectPath(w, h, rTL, rTR = rTL, rBR = rTL, rBL = rTL) {
  return [
    `M ${rTL} 0`,
    `L ${w - rTR} 0`,
    rTR ? `Q ${w} 0 ${w} ${rTR}` : '',
    `L ${w} ${h - rBR}`,
    rBR ? `Q ${w} ${h} ${w - rBR} ${h}` : '',
    `L ${rBL} ${h}`,
    rBL ? `Q 0 ${h} 0 ${h - rBL}` : '',
    `L 0 ${rTL}`,
    rTL ? `Q 0 0 ${rTL} 0` : '',
    'Z',
  ].filter(Boolean).join(' ');
}

function drawRoundedRect(page, { x, y, width, height, radius, radii, color, borderColor, borderWidth = 0 }) {
  const [tl, tr, br, bl] = radii || [radius, radius, radius, radius];
  page.drawSvgPath(roundedRectPath(width, height, tl, tr, br, bl), {
    x,
    y: y + height,
    color,
    borderColor,
    borderWidth,
  });
}

function drawPassCode(page, token, centerX, bottomY, boxSize) {
  const code = qrcode(0, 'M');
  code.addData(token, 'Byte');
  code.make();
  const count = code.getModuleCount();
  const quiet = 3;
  const step = boxSize / (count + quiet * 2);
  const framePad = 8;
  const frameSize = boxSize + framePad * 2;
  const frameX = centerX - frameSize / 2;
  const frameY = bottomY - framePad;

  // Rounded white QR card container matching website
  drawRoundedRect(page, {
    x: frameX,
    y: frameY,
    width: frameSize,
    height: frameSize,
    radius: 7,
    color: PAPER,
    borderColor: QR_SHADOW,
    borderWidth: 0.75,
  });

  const qrX = centerX - boxSize / 2;
  for (let row = 0; row < count; row += 1) {
    let start = 0;
    while (start < count) {
      if (!code.isDark(row, start)) {
        start += 1;
        continue;
      }
      let end = start + 1;
      while (end < count && code.isDark(row, end)) end += 1;
      page.drawRectangle({
        x: qrX + (start + quiet) * step,
        y: bottomY + (count + quiet - row - 1) * step,
        width: (end - start) * step,
        height: step,
        color: INK,
      });
      start = end;
    }
  }
}

async function embedLogoImage(document, event, env) {
  const logo = String(event?.logo || '').trim();
  if (!logo) return null;
  try {
    if (logo.endsWith('expo-logo.webp')) {
      return await document.embedPng(fromBase64(expoLogoPngBase64));
    }
    if (logo.startsWith('data:image/png;base64,')) {
      return await document.embedPng(fromBase64(logo.slice('data:image/png;base64,'.length)));
    }
    if (logo.startsWith('data:image/jpeg;base64,')) {
      return await document.embedJpg(fromBase64(logo.slice('data:image/jpeg;base64,'.length)));
    }
    if (logo.startsWith('data:image/jpg;base64,')) {
      return await document.embedJpg(fromBase64(logo.slice('data:image/jpg;base64,'.length)));
    }
    if (logo.startsWith('/api/media/')) {
      const cfg = s3Config(env);
      if (cfg) {
        const key = logo.slice('/api/media/'.length);
        const obj = await getObject(cfg, key);
        if (obj) {
          const bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
          if (obj.contentType === 'image/png' || /\.png$/i.test(key)) return await document.embedPng(bytes);
          if (obj.contentType === 'image/jpeg' || /\.jpe?g$/i.test(key)) return await document.embedJpg(bytes);
        }
      }
    }
  } catch {
    // Fall back to no logo if custom image cannot be decoded
  }
  return null;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

// Generates a crisp landscape-padded QR PNG (800x440) so WhatsApp's 1.91:1 image header never crops the QR code.
export async function createQrPngBytes(token, { width = 800, height = 440 } = {}) {
  const code = qrcode(0, 'M');
  code.addData(token, 'Byte');
  code.make();
  const count = code.getModuleCount();
  const quiet = 4;
  const totalModules = count + quiet * 2;
  const maxQrSide = Math.min(width, height) - 32;
  const scale = Math.max(4, Math.floor(maxQrSide / totalModules));
  const qrPixelSize = totalModules * scale;
  const offsetX = Math.floor((width - qrPixelSize) / 2);
  const offsetY = Math.floor((height - qrPixelSize) / 2);

  const stride = 1 + width * 3;
  const raw = new Uint8Array(stride * height);
  raw.fill(255);
  for (let y = 0; y < height; y += 1) raw[y * stride] = 0;

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!code.isDark(r, c)) continue;
      const y0 = offsetY + (r + quiet) * scale;
      const x0 = offsetX + (c + quiet) * scale;
      for (let dy = 0; dy < scale; dy += 1) {
        const rowStart = (y0 + dy) * stride + 1;
        for (let dx = 0; dx < scale; dx += 1) {
          const idx = rowStart + (x0 + dx) * 3;
          raw[idx] = 24;
          raw[idx + 1] = 49;
          raw[idx + 2] = 38;
        }
      }
    }
  }

  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', new Uint8Array(0))];
  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export async function createPassAttachment(registration, event, env = null) {
  const document = await PDFDocument.create({ updateMetadata: false });
  document.setTitle(`${event.name} visitor pass`);
  document.setCreator('EventFlow');
  document.setCreationDate(new Date(registration.created_at));

  const helvetica = await document.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await document.embedFont(StandardFonts.HelveticaBold);
  const regularStd = { font: helvetica, supports: (seg) => canEncodeWith(helvetica, seg) };
  const boldStd = { font: helveticaBold, supports: (seg) => canEncodeWith(helveticaBold, seg) };

  const venueText = event.venue || event.address || '';
  const hasCategory = Boolean(registration.category);
  const allText = [
    event.name,
    registration.name,
    registration.id,
    passDates(event),
    venueText,
    registration.category,
  ].filter(Boolean).join(' ');

  const unicodeFonts = [];
  if (!canEncodeWith(helvetica, allText)) {
    document.registerFontkit(fontkit);
    // Disable subsetting ({ subset: false }) to avoid pdf-lib/fontkit glyph-index corruption in viewers.
    const latin = await document.embedFont(fromBase64(latinFontBase64), { subset: false });
    const tamil = await document.embedFont(fromBase64(tamilFontBase64), { subset: false });
    for (const font of [latin, tamil]) {
      const chars = new Set(font.getCharacterSet());
      unicodeFonts.push({
        font,
        supports: (seg) => Array.from(seg, (c) => c.codePointAt(0)).every((cp) => chars.has(cp)),
      });
    }
  }

  const fontSets = buildFontSets(regularStd, boldStd, unicodeFonts);
  const brand = accent(event.color);
  const logoImg = await embedLogoImage(document, event, env);

  const PAGE_WIDTH = 760;
  const CARD_X = 24;
  const CARD_Y = 22;
  const CARD_W = PAGE_WIDTH - CARD_X * 2; // 712
  const CARD_H = hasCategory ? 336 : 298;
  const PAGE_HEIGHT = CARD_H + CARD_Y * 2;
  const CARD_RADIUS = 16;
  const DIVIDER_X = CARD_X + 462; // ~65% left, ~35% right (1fr : 0.55fr)
  const LEFT_X = CARD_X + 38;
  const LEFT_W = DIVIDER_X - LEFT_X - 36;
  const RIGHT_W = CARD_X + CARD_W - DIVIDER_X;
  const RIGHT_CENTER_X = DIVIDER_X + RIGHT_W / 2;

  const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  // Outer mist background (#f3f6ed)
  page.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT, color: BG_OUTER });

  // White rounded ticket card
  drawRoundedRect(page, {
    x: CARD_X,
    y: CARD_Y,
    width: CARD_W,
    height: CARD_H,
    radius: CARD_RADIUS,
    color: PAPER,
  });

  // Soft tinted right QR panel (#f7faf3) with rounded right corners
  drawRoundedRect(page, {
    x: DIVIDER_X,
    y: CARD_Y,
    width: RIGHT_W,
    height: CARD_H,
    radii: [0, CARD_RADIUS, CARD_RADIUS, 0],
    color: PANEL_TINT,
  });

  // Outer card border (1px #e0e8de)
  drawRoundedRect(page, {
    x: CARD_X,
    y: CARD_Y,
    width: CARD_W,
    height: CARD_H,
    radius: CARD_RADIUS,
    borderColor: BORDER,
    borderWidth: 0.9,
  });

  // Vertical dashed perforation line (#c6d0c5)
  page.drawLine({
    start: { x: DIVIDER_X, y: CARD_Y + 9 },
    end: { x: DIVIDER_X, y: CARD_Y + CARD_H - 9 },
    thickness: 0.9,
    color: DASH_COLOR,
    dashArray: [2.5, 2.5],
  });

  // Top & bottom semi-circular ticket notches matching .visitor-ticket-qr::before / ::after
  const notchR = 8.5;
  page.drawCircle({
    x: DIVIDER_X,
    y: CARD_Y + CARD_H,
    size: notchR,
    color: BG_OUTER,
    borderColor: BORDER,
    borderWidth: 0.8,
  });
  page.drawCircle({
    x: DIVIDER_X,
    y: CARD_Y,
    size: notchR,
    color: BG_OUTER,
    borderColor: BORDER,
    borderWidth: 0.8,
  });
  // Mask outer halves of notch borders so only the inner cutout edge shows
  page.drawRectangle({ x: DIVIDER_X - notchR - 2, y: CARD_Y + CARD_H + 0.5, width: notchR * 2 + 4, height: notchR + 3, color: BG_OUTER });
  page.drawRectangle({ x: DIVIDER_X - notchR - 2, y: CARD_Y - notchR - 3.5, width: notchR * 2 + 4, height: notchR + 3, color: BG_OUTER });

  // Left column: Logo + Event name
  let y = CARD_Y + CARD_H - 32;
  if (logoImg) {
    const targetH = 38;
    const scale = targetH / logoImg.height;
    const drawW = Math.min(140, logoImg.width * scale);
    const drawH = (drawW / logoImg.width) * logoImg.height;
    page.drawImage(logoImg, {
      x: LEFT_X,
      y: y - drawH,
      width: drawW,
      height: drawH,
    });
    y = y - drawH - 20;
  } else {
    y -= 10;
  }

  y = drawLines(page, fontSets, event.name, {
    x: LEFT_X,
    y,
    maxWidth: LEFT_W,
    size: 13.5,
    lineHeight: 1.25,
    maximum: 2,
    color: brand,
    bold: true,
    fallback: 'Event Visitor Pass',
  });

  // Subtle horizontal divider under header
  const ruleY = y + 3;
  page.drawLine({
    start: { x: LEFT_X, y: ruleY },
    end: { x: DIVIDER_X - 36, y: ruleY },
    thickness: 0.8,
    color: BORDER,
  });

  // Visitor label + Big bold Visitor Name + Brand Visitor ID
  y = drawLines(page, fontSets, 'Visitor', {
    x: LEFT_X,
    y: ruleY - 22,
    maxWidth: LEFT_W,
    size: 9.5,
    lineHeight: 1.2,
    color: MUTED,
    bold: true,
  });

  const nameLen = String(registration.name || '').trim().length;
  const nameSize = nameLen > 24 ? 21 : nameLen > 16 ? 25 : 29;
  y = drawLines(page, fontSets, registration.name, {
    x: LEFT_X,
    y: y - (nameSize - 10),
    maxWidth: LEFT_W,
    size: nameSize,
    lineHeight: 1.12,
    maximum: 2,
    color: INK,
    bold: true,
    fallback: 'Registered Visitor',
  });

  y = drawLines(page, fontSets, registration.id, {
    x: LEFT_X,
    y: y + 10,
    maxWidth: LEFT_W,
    size: 10.5,
    lineHeight: 1.25,
    maximum: 1,
    color: brand,
    bold: true,
    tracking: 0.75,
  });

  // 2-column metadata grid (Event dates | Venue)
  const metaY = y - 16;
  const colGap = 20;
  const colW = (LEFT_W - colGap) / 2;
  const datesStr = passDates(event);
  let rowBottom = metaY;

  if (datesStr) {
    let dy = drawLines(page, fontSets, 'Event dates', {
      x: LEFT_X,
      y: metaY,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 1.25,
      color: MUTED,
      bold: true,
    });
    dy = drawLines(page, fontSets, datesStr, {
      x: LEFT_X,
      y: dy - 4,
      maxWidth: colW,
      size: 11.2,
      lineHeight: 1.28,
      maximum: 2,
      color: INK,
      bold: true,
    });
    rowBottom = Math.min(rowBottom, dy);
  }

  if (venueText) {
    const vx = datesStr ? LEFT_X + colW + colGap : LEFT_X;
    const vw = datesStr ? colW : LEFT_W;
    let vy = drawLines(page, fontSets, 'Venue', {
      x: vx,
      y: metaY,
      maxWidth: vw,
      size: 9.5,
      lineHeight: 1.25,
      color: MUTED,
      bold: true,
    });
    vy = drawLines(page, fontSets, venueText, {
      x: vx,
      y: vy - 4,
      maxWidth: vw,
      size: 11.2,
      lineHeight: 1.28,
      maximum: 2,
      color: INK,
      bold: true,
    });
    rowBottom = Math.min(rowBottom, vy);
  }

  if (hasCategory) {
    const catY = Math.max(rowBottom - 10, CARD_Y + 42);
    const cy = drawLines(page, fontSets, 'Category', {
      x: LEFT_X,
      y: catY,
      maxWidth: LEFT_W,
      size: 9.5,
      lineHeight: 1.25,
      color: MUTED,
      bold: true,
    });
    drawLines(page, fontSets, registration.category, {
      x: LEFT_X,
      y: cy - 4,
      maxWidth: LEFT_W,
      size: 11.2,
      lineHeight: 1.28,
      maximum: 1,
      color: INK,
      bold: true,
    });
  }

  // Right column: QR code + Confirmed visitor + caption (vertically centered in panel)
  const qrBoxSize = 148;
  const qrBlockHeight = qrBoxSize + 16 + 44; // frame + gap + 2 lines of text
  const blockBottom = CARD_Y + (CARD_H - qrBlockHeight) / 2;
  const qrBottomY = blockBottom + 52;

  drawPassCode(page, registration.token, RIGHT_CENTER_X, qrBottomY, qrBoxSize);
  drawLines(page, fontSets, 'Confirmed visitor', {
    x: RIGHT_CENTER_X,
    y: qrBottomY - 27,
    maxWidth: RIGHT_W - 24,
    size: 12,
    color: brand,
    bold: true,
    align: 'center',
  });
  drawLines(page, fontSets, 'Scan at the registration desk', {
    x: RIGHT_CENTER_X,
    y: qrBottomY - 46,
    maxWidth: RIGHT_W - 24,
    size: 9.5,
    color: MUTED,
    align: 'center',
  });

  return {
    filename: `${registration.id}-visitor-pass.pdf`,
    content: await document.saveAsBase64({ useObjectStreams: false }),
  };
}
