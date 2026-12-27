import QRCode from 'qrcode';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { TOTAL } from './wire.mjs';

const color = (hex) => rgb(...hex.match(/../g).map((s) => parseInt(s, 16) / 255));
const ink = color('132C36'),
  sub = color('44616A'),
  teal = color('006B5B'),
  pale = color('DDF5EB');
const line = color('B9CDD0'),
  black = color('000000');
const w = 595.28,
  h = 841.89;
const fmt = (i) => String(i + 1).padStart(2, '0');
export function qrMatrix(packet) {
  const { modules: m } = QRCode.create([{ data: packet, mode: 'byte' }], {
    version: 16,
    errorCorrectionLevel: 'M',
  });
  if (m.size !== 81) throw Error('Wrong QR dimensions');
  return m;
}
function codesAsPath(packet) {
  const m = qrMatrix(packet);
  let path = '';
  for (let r = 0; r < m.size; r++) {
    let c = 0;
    while (c < m.size) {
      if (!m.get(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < m.size && m.get(r, c)) c++;
      path += 'M' + (start + 4) + ' ' + (r + 4) + 'h' + (c - start) + 'v1h-' + (c - start) + 'z';
    }
  }
  return path;
}

// Vector modules with a four-module quiet zone. Geometry in PDF points from the top left.
export const layout = { w, h, side: 170, x: 32.64, pitchX: 180, y: 86, pitchY: 176 };
export async function sheet(
  packets,
  pin,
  {
    title = 'Knolo field guide',
    line1 = 'Read one page offline with Leaf Relay.',
    absent = [],
    pageId,
  } = {}
) {
  if (packets.length !== TOTAL) throw Error('Need all 12 tiles to make the master');
  const pdf = await PDFDocument.create();
  const stableTime = new Date('2000-01-01T00:00:00Z');
  pdf.setTitle('Leaf Relay / ' + title);
  pdf.setCreator('Leaf Relay');
  pdf.setProducer('Leaf Relay using pdf-lib');
  pdf.setCreationDate(stableTime);
  pdf.setModificationDate(stableTime);
  const page = pdf.addPage([w, h]);
  const [normal, bold, mono] = await Promise.all(
    [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.CourierBold].map((s) =>
      pdf.embedFont(s)
    )
  );
  function rect(x, y, width, height, fill) {
    page.drawRectangle({ x, y: h - y - height, width, height, color: fill });
  }
  function text(str, x, y, size, font = normal, tint = ink, max = 535) {
    if (font.widthOfTextAtSize(str, size) > max)
      throw Error('Sheet label too wide: ' + str.slice(0, 20));
    page.drawText(str, { x, y: h - y, font, size, color: tint });
  }
  const { x, y, side, pitchX, pitchY } = layout;
  for (let i = 0; i < 12; i++)
    rect(
      x + (i % 3) * 4.55,
      16 + Math.floor(i / 3) * 3.35,
      3.6,
      2.6,
      i === 1 || i === 9 || i === 8 || i === 5 ? line : teal
    );
  text('LEAF RELAY', x + 20, 26.5, 10.5, bold, teal);
  text('KNOWLEDGE IMAGE    /    V5', x + 101, 26.5, 8.7, mono, sub);
  text(title, x, 51.5, 22, bold, ink, 383);
  text(line1, x, 68, 10.1, normal, sub, 380);
  rect(430, 17, 132, 50, pale);
  text('ANY 8 OF 12', 442, 38.5, 15, bold, teal, 115);
  text('One sheet   /   No link', 442, 55.5, 9.5, normal, teal, 113);
  rect(x, 76, w - 2 * x, 0.8, line);
  for (let i = 0; i < packets.length; i++) {
    const left = x + (i % 3) * pitchX,
      top = y + Math.floor(i / 3) * pitchY;
    page.drawRectangle({
      x: left - 0.5,
      y: h - top - side - 0.5,
      width: side + 1,
      height: side + 1,
      borderWidth: 0.55,
      borderColor: line,
    });
    // Numbering stays entirely outside the reader's quiet zone.
    text(fmt(i), left - 8.6, top + 6.8, 6.1, mono, sub, 8.5);
    if (!absent.includes(i))
      page.drawSvgPath(codesAsPath(packets[i]), {
        x: left,
        y: h - top,
        scale: side / 89,
        color: black,
      });
    else {
      rect(left + 4, top + 4, side - 8, side - 8, color('F0F5F5'));
      text('TILE ' + fmt(i) + '  /  COVERED', left + 33, top + 84, 9, mono, sub, 115);
    }
  }
  rect(x, 794, w - 2 * x, 0.8, line);
  text(
    'Capture from above in good light. Keep complete tiles in frame and avoid glare.',
    x,
    808,
    9.3,
    normal,
    ink,
    437
  );
  text('LFR1   /   A4', 493, 808, 8.8, mono, sub, 72);
  text(
    pageId
      ? 'EDITION   ' + pageId.slice(0, 12) + '    /    GUIDE   ' + pin.slice(0, 24)
      : 'GUIDE    ' + pin.slice(0, 24) + '    /    Compare the full pin before use.',
    x,
    823,
    8.9,
    mono,
    teal,
    530
  );
  return pdf.save({ useObjectStreams: false, addDefaultPage: false });
}
