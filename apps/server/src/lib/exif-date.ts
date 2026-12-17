/**
 * The day a photo was taken, from its EXIF (DateTimeOriginal, else DateTime): so a thing's life (lib/life.ts) shows an
 * old photo added today at the day it was taken. Read from the original as uploaded — the browser's smaller copies carry
 * no metadata. JPEG (APP1), HEIC/HEIF (its Exif item), WebP (EXIF chunk) and PNG (eXIf chunk) all hold the same TIFF
 * block; it's found by its header, not by walking each container. Camera time has no zone: its calendar day is used as
 * it is. Anything odd → null (the photo is then dated by when it was added).
 */

const EXIF_IFD = 0x8769;
const DATE_TIME_ORIGINAL = 0x9003;
const DATE_TIME = 0x0132;

function indexOf(bytes: Uint8Array, pattern: number[], from = 0, until = bytes.length) {
  const end = Math.min(until, bytes.length) - pattern.length;
  outer: for (let i = from; i <= end; i++) {
    for (let j = 0; j < pattern.length; j++) if (bytes[i + j] !== pattern[j]) continue outer;
    return i;
  }
  return -1;
}

const isTiff = (b: Uint8Array, at: number) =>
  (b[at] === 0x49 && b[at + 1] === 0x49 && b[at + 2] === 0x2a && b[at + 3] === 0x00) ||
  (b[at] === 0x4d && b[at + 1] === 0x4d && b[at + 2] === 0x00 && b[at + 3] === 0x2a);

/** Where the TIFF block starts, or -1. */
function tiffStart(bytes: Uint8Array) {
  // "Exif\0\0" then the TIFF header: JPEG's APP1, Apple's HEIC, many WebPs.
  for (let at = indexOf(bytes, [0x45, 0x78, 0x69, 0x66, 0, 0]); at >= 0; at = indexOf(bytes, [0x45, 0x78, 0x69, 0x66, 0, 0], at + 1)) {
    if (isTiff(bytes, at + 6)) return at + 6;
  }
  // A chunk holding the TIFF block itself: WebP's "EXIF", PNG's "eXIf" (4 bytes of size, then the data).
  for (const tag of [[0x45, 0x58, 0x49, 0x46], [0x65, 0x58, 0x49, 0x66]]) {
    const at = indexOf(bytes, tag);
    if (at >= 0 && isTiff(bytes, at + 8)) return at + 8;
    if (at >= 0 && isTiff(bytes, at + 4)) return at + 4;
  }
  return -1;
}

function readTiffDate(bytes: Uint8Array, base: number): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = bytes[base] === 0x49;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  const inside = (at: number, n: number) => at >= 0 && at + n <= bytes.length;
  /** An IFD's entries: tag → the offset of its value field. */
  const ifd = (offset: number) => {
    const at = base + offset;
    const out = new Map<number, number>();
    if (!inside(at, 2)) return out;
    const count = u16(at);
    if (count > 1000 || !inside(at + 2, count * 12)) return out;
    for (let i = 0; i < count; i++) out.set(u16(at + 2 + i * 12), at + 2 + i * 12);
    return out;
  };
  /** An ASCII value ("2019:03:14 09:26:53"): 20 bytes, so it's at the offset in its value field. */
  const ascii = (entry: number | undefined) => {
    if (entry == null) return null;
    const n = u32(entry + 4);
    if (n < 10 || n > 64) return null;
    const at = base + u32(entry + 8);
    if (!inside(at, n)) return null;
    return String.fromCharCode(...bytes.subarray(at, at + n)).replace(/\0.*$/, "");
  };
  const first = ifd(u32(base + 4));
  const exifAt = first.get(EXIF_IFD);
  const exif = exifAt != null ? ifd(u32(exifAt + 8)) : new Map<number, number>();
  return ascii(exif.get(DATE_TIME_ORIGINAL)) ?? ascii(first.get(DATE_TIME));
}

/** The day it was taken (yyyy-mm-dd), or null. `today` (yyyy-mm-dd): a date after it (a wrong camera clock) is ignored. */
export function photoTakenOn(bytes: Uint8Array, today: string): string | null {
  try {
    const base = tiffStart(bytes);
    if (base < 0 || !bytes.length) return null;
    const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(readTiffDate(bytes, base) ?? "");
    if (!m) return null;
    const day = `${m[1]}-${m[2]}-${m[3]}`;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 1990 || mo < 1 || mo > 12 || d < 1 || d > 31 || day > today) return null;
    return day;
  } catch {
    return null;
  }
}
