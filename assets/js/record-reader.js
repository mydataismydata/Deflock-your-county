// Reads the files of a public records release in the browser: Outlook .msg
// messages, and text, CSV, PDF and image files on their own. Nothing in this
// file touches the network or the page. record-viewer.js does the showing.
//
// A .msg file is a Compound File: a small file system inside one file, with
// storages (folders) and streams (files). The message's fields are MAPI
// properties, kept in a table stream and in one stream per long value.

/* ---------- Compound File ---------- */

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const NO_SECTOR = 0xfffffffa;   // every value from here up ends or marks a chain
const NO_ENTRY = 0xffffffff;

class CompoundFile {
  constructor(bytes) {
    if (bytes.length < 512 || !SIGNATURE.every((b, i) => bytes[i] === b)) {
      throw new Error('This is not an Outlook .msg file.');
    }
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const shift = this.u16(0x1e);
    if (shift !== 9 && shift !== 12) throw new Error('The file uses a sector size Outlook never writes.');
    this.sectorSize = 1 << shift;
    this.miniSize = 1 << this.u16(0x20);
    this.miniCutoff = this.u32(0x38);

    // The FAT, the table that chains sectors together, is itself spread over
    // sectors. The header lists the first 109 of them and the DIFAT the rest.
    const fatCount = this.u32(0x2c);
    const fatSectors = [];
    for (let i = 0; i < 109 && fatSectors.length < fatCount; i++) {
      const sector = this.u32(0x4c + i * 4);
      if (sector < NO_SECTOR) fatSectors.push(sector);
    }
    const perDifat = this.sectorSize / 4 - 1;
    let difat = this.u32(0x44);
    for (let n = this.u32(0x48); n > 0 && difat < NO_SECTOR && fatSectors.length < fatCount; n--) {
      const base = this.offset(difat);
      for (let i = 0; i < perDifat && fatSectors.length < fatCount; i++) {
        const sector = this.u32(base + i * 4);
        if (sector < NO_SECTOR) fatSectors.push(sector);
      }
      difat = this.u32(base + perDifat * 4);
    }
    const perSector = this.sectorSize / 4;
    this.fat = new Uint32Array(fatSectors.length * perSector).fill(NO_ENTRY);
    fatSectors.forEach((sector, k) => {
      const base = this.offset(sector);
      for (let i = 0; i < perSector && base + i * 4 + 4 <= bytes.length; i++) {
        this.fat[k * perSector + i] = this.u32(base + i * 4);
      }
    });

    const miniFat = this.readChain(this.u32(0x3c), Infinity, false);
    this.miniFat = new Uint32Array(miniFat.length / 4);
    for (let i = 0; i < this.miniFat.length; i++) {
      this.miniFat[i] = miniFat[i * 4] | (miniFat[i * 4 + 1] << 8) | (miniFat[i * 4 + 2] << 16) | (miniFat[i * 4 + 3] << 24);
    }

    const dir = this.readChain(this.u32(0x30), Infinity, false);
    const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    this.entries = [];
    for (let off = 0; off + 128 <= dir.length; off += 128) {
      const nameLength = Math.min(dv.getUint16(off + 0x40, true), 64);
      let name = '';
      for (let i = 0; i + 1 < nameLength - 1; i += 2) name += String.fromCharCode(dv.getUint16(off + i, true));
      this.entries.push({
        name,
        type: dir[off + 0x42],   // 1 storage, 2 stream, 5 root
        left: dv.getUint32(off + 0x44, true),
        right: dv.getUint32(off + 0x48, true),
        child: dv.getUint32(off + 0x4c, true),
        start: dv.getUint32(off + 0x74, true),
        // Above 4 GB is not a .msg file. The high half is ignored.
        size: dv.getUint32(off + 0x78, true),
        children: null
      });
    }
    this.root = this.entries[0];
    if (!this.root || this.root.type !== 5) throw new Error('The file has no root storage.');
    this.miniStream = null;
  }

  u16(at) { return this.view.getUint16(at, true); }
  u32(at) { return this.view.getUint32(at, true); }
  offset(sector) { return (sector + 1) * this.sectorSize; }

  // The bytes of a chain of sectors, up to size bytes.
  readChain(start, size, mini) {
    const table = mini ? this.miniFat : this.fat;
    const unit = mini ? this.miniSize : this.sectorSize;
    const source = mini ? this.getMiniStream() : this.bytes;
    const parts = [];
    let total = 0;
    let sector = start;
    // A chain can't be longer than its table. A longer one is a loop.
    for (let steps = 0; sector < NO_SECTOR && total < size && steps <= table.length; steps++) {
      const at = mini ? sector * unit : this.offset(sector);
      const take = Math.min(unit, size - total);
      if (at >= source.length) break;
      parts.push(source.subarray(at, Math.min(at + take, source.length)));
      total += Math.min(take, source.length - at);
      sector = sector < table.length ? table[sector] : NO_ENTRY;
    }
    if (parts.length === 1) return parts[0];
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  getMiniStream() {
    if (!this.miniStream) {
      this.miniStream = new Uint8Array(0);   // a loop back into it reads nothing
      this.miniStream = this.readChain(this.root.start, this.root.size, false);
    }
    return this.miniStream;
  }

  read(entry) {
    if (entry.type !== 2 || entry.size === 0) return new Uint8Array(0);
    return this.readChain(entry.start, entry.size, entry.size < this.miniCutoff);
  }

  // A storage's children by name, upper-cased: names in a compound file ignore case.
  children(entry) {
    if (entry.children) return entry.children;
    const map = new Map();
    const seen = new Set();
    const stack = [entry.child];
    while (stack.length) {
      const id = stack.pop();
      if (id === NO_ENTRY || id >= this.entries.length || seen.has(id)) continue;
      seen.add(id);
      const child = this.entries[id];
      map.set(child.name.toUpperCase(), child);
      stack.push(child.left, child.right);
    }
    entry.children = map;
    return map;
  }
}

/* ---------- Text decoding ---------- */

// Windows code pages, by number, as the names a TextDecoder knows them by.
const CODE_PAGES = {
  874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5',
  1200: 'utf-16le', 1201: 'utf-16be', 10000: 'macintosh', 20127: 'us-ascii',
  20866: 'koi8-r', 21866: 'koi8-u', 50220: 'iso-2022-jp', 50221: 'iso-2022-jp',
  50222: 'iso-2022-jp', 51932: 'euc-jp', 52936: 'gbk', 54936: 'gb18030', 65001: 'utf-8'
};

function decoder(label) {
  try {
    return new TextDecoder(label);
  } catch (err) {
    return new TextDecoder('windows-1252');
  }
}

function decoderForCodePage(cp) {
  if (cp >= 1250 && cp <= 1258) return decoder(`windows-${cp}`);
  if (cp >= 28591 && cp <= 28606) return decoder(`iso-8859-${cp - 28590}`);
  return decoder(CODE_PAGES[cp] || 'windows-1252');
}

// Each byte as the character with that number. A TextDecoder can't do this:
// its "latin1" is Windows-1252, which moves the bytes 0x80 to 0x9F.
function bytesToBinaryString(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return s;
}

function startsWith(bytes, offset, ...prefix) {
  if (bytes.length < offset + prefix.length) return false;
  return prefix.every((b, i) => bytes[offset + i] === (typeof b === 'string' ? b.charCodeAt(0) : b));
}

/**
 * A text or CSV file's text. A byte order mark names the encoding. Without
 * one, the bytes are read as UTF-8 if they are valid UTF-8, else as
 * Windows-1252, which Excel on Windows writes.
 */
export function decodeText(bytes) {
  if (startsWith(bytes, 0, 0xef, 0xbb, 0xbf)) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (startsWith(bytes, 0, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (startsWith(bytes, 0, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (err) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/* ---------- Message properties ---------- */

const PT_SHORT = 0x0002, PT_LONG = 0x0003, PT_BOOLEAN = 0x000b, PT_OBJECT = 0x000d;
const PT_STRING8 = 0x001e, PT_UNICODE = 0x001f, PT_SYSTIME = 0x0040, PT_BINARY = 0x0102;

const PR = {
  SUBJECT: 0x0037, CLIENT_SUBMIT_TIME: 0x0039, SENT_REPRESENTING_NAME: 0x0042,
  SENT_REPRESENTING_EMAIL: 0x0065, TRANSPORT_HEADERS: 0x007d, RECIPIENT_TYPE: 0x0c15,
  SENDER_NAME: 0x0c1a, SENDER_EMAIL: 0x0c1f, DISPLAY_BCC: 0x0e02, DISPLAY_CC: 0x0e03,
  DISPLAY_TO: 0x0e04, DELIVERY_TIME: 0x0e06, BODY: 0x1000, RTF_COMPRESSED: 0x1009,
  HTML: 0x1013, DISPLAY_NAME: 0x3001, EMAIL_ADDRESS: 0x3003, ATTACH_DATA: 0x3701,
  ATTACH_FILENAME: 0x3704, ATTACH_LONG_FILENAME: 0x3707, ATTACH_MIME_TAG: 0x370e,
  ATTACH_CONTENT_ID: 0x3712, ATTACH_CONTENT_LOCATION: 0x3713, SMTP_ADDRESS: 0x39fe,
  INTERNET_CPID: 0x3fde, MESSAGE_CODEPAGE: 0x3ffd, SENDER_SMTP: 0x5d01,
  SENT_REPRESENTING_SMTP: 0x5d02
};

const hex4 = n => n.toString(16).toUpperCase().padStart(4, '0');

// One storage's properties: the fixed-size values from its property table, and
// the long ones from their own streams.
class Properties {
  constructor(cfb, storage, headerSize, codePage) {
    this.cfb = cfb;
    this.items = cfb.children(storage);
    this.codePage = codePage;
    this.fixed = new Map();
    const table = this.items.get('__PROPERTIES_VERSION1.0');
    const bytes = table ? cfb.read(table) : new Uint8Array(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let off = headerSize; off + 16 <= bytes.length; off += 16) {
      const type = view.getUint16(off, true);
      const id = view.getUint16(off + 2, true);
      this.fixed.set(id, { type, lo: view.getUint32(off + 8, true), hi: view.getUint32(off + 12, true) });
    }
  }

  stream(id, type) {
    const entry = this.items.get(`__SUBSTG1.0_${hex4(id)}${hex4(type)}`);
    return entry && entry.type === 2 ? this.cfb.read(entry) : null;
  }

  string(id) {
    const unicode = this.stream(id, PT_UNICODE);
    if (unicode) return new TextDecoder('utf-16le').decode(unicode).replace(/\0+$/, '');
    const ansi = this.stream(id, PT_STRING8);
    if (ansi) return decoderForCodePage(this.codePage).decode(ansi).replace(/\0+$/, '');
    return null;
  }

  binary(id) {
    return this.stream(id, PT_BINARY);
  }

  integer(id) {
    const p = this.fixed.get(id);
    if (!p) return null;
    if (p.type === PT_LONG) return p.lo | 0;
    if (p.type === PT_SHORT) return (p.lo << 16) >> 16;
    if (p.type === PT_BOOLEAN) return p.lo & 1;
    return null;
  }

  // A time in milliseconds since 1970, or null. Outlook stores 100-nanosecond
  // steps since 1601.
  time(id) {
    const p = this.fixed.get(id);
    if (!p || p.type !== PT_SYSTIME || (p.lo === 0 && p.hi === 0)) return null;
    const ms = Number(((BigInt(p.hi) << 32n) | BigInt(p.lo)) / 10000n) - 11644473600000;
    return Number.isFinite(ms) && Math.abs(ms) < 8.64e15 ? ms : null;
  }

  // The sub-storages whose names start with the prefix, in the order of their number.
  storages(prefix) {
    const found = [];
    for (const [name, entry] of this.items) {
      if (entry.type === 1 && name.startsWith(prefix)) {
        found.push([parseInt(name.slice(prefix.length), 16) || 0, entry]);
      }
    }
    return found.sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
  }
}

/* ---------- Compressed RTF ---------- */

// The dictionary every compressed RTF stream starts from, 207 bytes long.
const RTF_PREBUF = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman '
  + '\\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier'
  + '{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';

/** Unpacks PidTagRtfCompressed: a 16-byte header, then LZ77 runs against a 4 KB dictionary. */
export function decompressRtf(data) {
  if (data.length < 16) throw new Error('The RTF body is too short.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const compressedSize = view.getUint32(0, true);
  const rawSize = view.getUint32(4, true);
  const magic = view.getUint32(8, true);
  if (magic === 0x414c454d) return data.subarray(16, 16 + rawSize);   // "MELA": stored as it is
  if (magic !== 0x75465a4c) throw new Error('The RTF body is not compressed RTF.');   // "LZFu"
  const dict = new Uint8Array(4096);
  for (let i = 0; i < RTF_PREBUF.length; i++) dict[i] = RTF_PREBUF.charCodeAt(i);
  let write = RTF_PREBUF.length;
  let out = new Uint8Array(Math.max(rawSize, 1024));
  let o = 0;
  const put = b => {
    if (o === out.length) {
      const grown = new Uint8Array(out.length * 2);
      grown.set(out);
      out = grown;
    }
    out[o++] = b;
    dict[write] = b;
    write = (write + 1) & 0xfff;
  };
  const end = Math.min(data.length, compressedSize + 4);
  let p = 16;
  run: while (p < end) {
    const control = data[p++];
    for (let bit = 0; bit < 8; bit++) {
      if (p >= end) break run;
      if (control & (1 << bit)) {
        if (p + 1 >= end) break run;
        const ref = (data[p] << 8) | data[p + 1];
        p += 2;
        const from = ref >> 4;
        if (from === write) break run;   // the end marker
        const length = (ref & 0xf) + 2;
        for (let k = 0; k < length; k++) put(dict[(from + k) & 0xfff]);
      } else {
        put(data[p++]);
      }
    }
  }
  return out.subarray(0, o);
}

/* ---------- HTML inside RTF ---------- */

// Groups whose text is never part of the message.
const SKIPPED_GROUPS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer',
  'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'listtable',
  'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata',
  'colorschememapping', 'latentstyles', 'datastore', 'pntext', 'pntxta', 'pntxtb',
  'pn', 'fldinst', 'filetbl', 'revtbl', 'mmathPr', 'nonshppict', 'bkmkstart', 'bkmkend'
]);

// Control words that stand for a character.
const CHARACTER_WORDS = {
  par: '\n', line: '\n', tab: '\t', lquote: '‘', rquote: '’',
  ldblquote: '“', rdblquote: '”', bullet: '•', endash: '–',
  emdash: '—', enspace: ' ', emspace: ' '
};

/**
 * The HTML that Outlook keeps inside an RTF body marked \fromhtml1, put back
 * together. The HTML's tags sit in {\*\htmltag} groups. Its text sits between
 * them, and RTF that was added for RTF readers only sits between \htmlrtf and
 * \htmlrtf0, which is left out. Returns null for RTF that holds no HTML.
 */
export function rtfToHtml(rtf) {
  if (!rtf.includes('\\fromhtml1')) return null;
  const cp = /\\ansicpg(\d+)/.exec(rtf.slice(0, 4096));
  const dec = decoderForCodePage(cp ? +cp[1] : 1252);
  const parts = [];
  let bytes = [];
  const flush = () => {
    if (bytes.length) {
      parts.push(dec.decode(Uint8Array.from(bytes)));
      bytes = [];
    }
  };
  const text = s => {
    flush();
    parts.push(s);
  };

  let state = { skip: false, suppress: false, uc: 1 };
  const stack = [];
  let groupStart = false;   // the next token is the first in its group
  let star = false;         // the group started with \*
  let skipChars = 0;        // fallback characters still to drop after \u
  const shown = () => !state.skip && !state.suppress;

  const n = rtf.length;
  let i = 0;
  while (i < n) {
    const c = rtf[i];
    if (c === '{') {
      stack.push(state);
      state = { ...state };
      groupStart = true;
      star = false;
      skipChars = 0;
      i++;
      continue;
    }
    if (c === '}') {
      if (stack.length) state = stack.pop();
      groupStart = false;
      skipChars = 0;
      i++;
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    if (c !== '\\') {
      let j = i;
      while (j < n && rtf[j] !== '\\' && rtf[j] !== '{' && rtf[j] !== '}' && rtf[j] !== '\r' && rtf[j] !== '\n') j++;
      let run = rtf.slice(i, j);
      i = j;
      groupStart = false;
      if (skipChars > 0) {
        const drop = Math.min(skipChars, run.length);
        run = run.slice(drop);
        skipChars -= drop;
      }
      if (run && shown()) text(run);
      continue;
    }

    // A control symbol or a control word.
    const next = rtf[i + 1];
    if (next === undefined) break;
    if (next === '*') {
      star = groupStart;
      i += 2;
      continue;
    }
    if (next === '\'') {
      const value = parseInt(rtf.substr(i + 2, 2), 16);
      i += 4;
      groupStart = false;
      if (skipChars > 0) {
        skipChars--;
        continue;
      }
      if (shown() && !Number.isNaN(value)) bytes.push(value);
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      i += 2;
      groupStart = false;
      if (skipChars > 0) {
        skipChars--;
        continue;
      }
      if (!shown()) continue;
      if (next === '\\' || next === '{' || next === '}') text(next);
      else if (next === '~') text(' ');
      else if (next === '_') text('‑');
      else if (next === '\r' || next === '\n') text('\n');
      continue;
    }
    const word = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(rtf.slice(i + 1, i + 48));
    i += 1 + word[0].length;
    const name = word[1];
    const param = word[2] === undefined ? null : parseInt(word[2], 10);
    const first = groupStart;
    groupStart = false;

    if (first && (star || SKIPPED_GROUPS.has(name))) {
      if (name === 'htmltag') {
        // A tag of the original HTML. It shows even inside a stretch of \htmlrtf.
        state.skip = false;
        state.suppress = false;
      } else {
        state.skip = true;
      }
      star = false;
      continue;
    }
    star = false;
    if (name === 'htmlrtf') {
      state.suppress = param !== 0;
      continue;
    }
    if (name === 'uc') {
      state.uc = Math.max(param || 0, 0);
      continue;
    }
    if (name === 'u' && param !== null) {
      if (shown()) text(String.fromCharCode(param < 0 ? param + 65536 : param));
      skipChars = state.uc;
      continue;
    }
    if (skipChars > 0) {
      skipChars--;
      continue;
    }
    if (shown() && CHARACTER_WORDS[name] !== undefined) text(CHARACTER_WORDS[name]);
  }
  flush();
  const html = parts.join('');
  return html.trim() ? html : null;
}

/** The text of an RTF body with no plain-text version, with the formatting stripped out. */
export function stripRtf(rtf) {
  return rtf.replace(/\\\*?htmltag-?\d+ ?/g, '')
    .replace(/\\pard?/g, '\n')
    .replace(/\\[a-z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '');
}

/* ---------- Messages ---------- */

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// "Name" <address>, or whichever of the two exists.
function mailString(mail, name) {
  mail = (mail || '').trim();
  name = (name || '').trim();
  if (!mail && !name) return null;
  if (!name) return mail;
  if (!mail || mail.toLowerCase() === name.toLowerCase()) return mail || name;
  return `"${name}" <${mail}>`;
}

/** The time in the first Date header, in milliseconds, or null. */
function dateFromHeaders(headers) {
  if (!headers) return null;
  const line = headers.split('\n').find(l => l.toLowerCase().startsWith('date:'));
  if (!line) return null;
  const m = /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|UT|GMT|Z)?/
    .exec(line.slice(5).trim());
  if (!m) return null;
  const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    .indexOf(m[2].toLowerCase());
  if (month < 0) return null;
  let year = +m[3];
  if (year < 100) year += year < 50 ? 2000 : 1900;
  let ms = Date.UTC(year, month, +m[1], +m[4], +m[5], +(m[6] || 0));
  if (m[7] && /^[+-]/.test(m[7])) {
    const sign = m[7][0] === '-' ? -1 : 1;
    ms -= sign * (+m[7].slice(1, 3) * 60 + +m[7].slice(3, 5)) * 60000;
  }
  return Number.isFinite(ms) ? ms : null;
}

// The address on the From line of the headers, for a sender Outlook recorded
// by an Exchange name rather than an email address.
function fromHeaderAddress(headers) {
  if (!headers) return null;
  const m = /^from:([^\n]*(?:\n[ \t][^\n]*)*)/im.exec(headers);
  if (!m) return null;
  const address = /<([^<>\s]+@[^<>\s]+)>/.exec(m[1]) || /([^\s<>"]+@[^\s<>"]+)/.exec(m[1]);
  return address ? address[1] : null;
}

/** The charset that HTML names in its first 4 KB, as a TextDecoder, or null. */
function htmlDecoder(html) {
  const head = bytesToBinaryString(html.subarray(0, 4096));
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(head);
  if (!m) return null;
  try {
    return new TextDecoder(m[1]);
  } catch (err) {
    return null;
  }
}

function readMessage(cfb, storage, headerSize, codePage) {
  const props = new Properties(cfb, storage, headerSize, codePage);
  const cpid = props.integer(PR.INTERNET_CPID);
  const ownCodePage = props.integer(PR.MESSAGE_CODEPAGE) || cpid;
  if (ownCodePage && ownCodePage !== codePage) {
    props.codePage = ownCodePage;
  }
  const str = id => props.string(id);

  const headers = str(PR.TRANSPORT_HEADERS);
  // The sender, else the person the message was sent on behalf of.
  const fromName = (str(PR.SENDER_NAME) ?? str(PR.SENT_REPRESENTING_NAME) ?? '').trim();
  let fromEmail = (str(PR.SENDER_EMAIL) ?? str(PR.SENT_REPRESENTING_EMAIL) ?? '').trim();
  if (fromEmail && !EMAIL.test(fromEmail)) {
    fromEmail = (str(PR.SENDER_SMTP) || str(PR.SENT_REPRESENTING_SMTP) || fromHeaderAddress(headers) || fromEmail).trim();
  }

  const recipients = props.storages('__RECIP_VERSION1.0_#').map(entry => {
    const r = new Properties(cfb, entry, 8, props.codePage);
    const email = r.string(PR.EMAIL_ADDRESS);
    const mail = email && EMAIL.test(email.trim()) ? email : r.string(PR.SMTP_ADDRESS) || '';
    return { type: r.integer(PR.RECIPIENT_TYPE), text: mailString(mail, r.string(PR.DISPLAY_NAME)) };
  });
  const display = (id, type) => {
    const value = str(id);
    if (value !== null) return value;
    return recipients.filter(r => r.type === type && r.text).map(r => r.text).join('; ');
  };

  const attachments = props.storages('__ATTACH_VERSION1.0_#').map((entry, index) => {
    const a = new Properties(cfb, entry, 8, props.codePage);
    const inner = a.items.get('__SUBSTG1.0_3701000D');
    if (inner && inner.type === 1) {
      return { index, kind: 'message', name: 'embedded message', storage: inner };
    }
    const data = a.binary(PR.ATTACH_DATA) || new Uint8Array(0);
    const longFilename = a.string(PR.ATTACH_LONG_FILENAME);
    const filename = a.string(PR.ATTACH_FILENAME);
    return {
      index,
      kind: 'file',
      name: (longFilename && longFilename.trim()) || (filename && filename.trim()) || `attachment-${index}`,
      longFilename,
      filename,
      size: data.length,
      mime: a.string(PR.ATTACH_MIME_TAG),
      contentId: a.string(PR.ATTACH_CONTENT_ID),
      contentLocation: a.string(PR.ATTACH_CONTENT_LOCATION),
      data
    };
  });

  // The body. HTML comes from PidTagHtml, else from inside the RTF.
  let rtf;
  const getRtf = () => {
    if (rtf === undefined) {
      const packed = props.binary(PR.RTF_COMPRESSED);
      rtf = null;
      if (packed) {
        try {
          rtf = bytesToBinaryString(decompressRtf(packed));
        } catch (err) {
          rtf = new TextDecoder('utf-16le').decode(packed);
        }
      }
    }
    return rtf;
  };
  let html = null;
  const rawHtml = props.binary(PR.HTML);
  if (rawHtml && rawHtml.length) {
    html = (htmlDecoder(rawHtml) || (cpid ? decoderForCodePage(cpid) : decoder('windows-1252'))).decode(rawHtml);
  } else {
    const htmlString = str(PR.HTML);
    if (htmlString) html = htmlString;
    else if (getRtf()) html = rtfToHtml(getRtf());
  }
  let text = str(PR.BODY);
  text = text === null ? null : text.trim();
  if (!text) text = getRtf() !== null ? stripRtf(getRtf()) : null;

  const message = {
    kind: 'message',
    subject: (str(PR.SUBJECT) ?? '').trim(),
    fromName,
    fromEmail,
    to: display(PR.DISPLAY_TO, 1),
    cc: display(PR.DISPLAY_CC, 2),
    bcc: display(PR.DISPLAY_BCC, 3),
    // The Date header, else the time Outlook recorded it was sent or delivered.
    date: dateFromHeaders(headers) ?? props.time(PR.CLIENT_SUBMIT_TIME) ?? props.time(PR.DELIVERY_TIME),
    headers,
    html,
    text,
    attachments,
    embedded: []
  };
  message.embedded = embeddedIndexes(html, attachments);
  return message;
}

/* ---------- Pictures inside HTML mail ---------- */

const SRC = /(\bsrc\s*=\s*)(["']?)([^"'>\s]+)\2/gi;

// The attachment an HTML body refers to by content ID ("cid:image001.png@...")
// or by bare file name, as Word writes it. -1 when none matches.
function findAttachmentIndex(attachments, reference) {
  const value = reference.replace(/^cid:/i, '').replace(/[<>]/g, '').trim();
  const files = attachments.filter(a => a.kind === 'file');
  for (const a of files) {
    if (a.contentId && a.contentId.replace(/[<>]/g, '').trim().toLowerCase() === value.toLowerCase()) return a.index;
  }
  const base = value.slice(value.lastIndexOf('/') + 1).toLowerCase();
  const same = (x, y) => x != null && x.toLowerCase() === y;
  for (const a of files) {
    if (same(a.longFilename, base) || same(a.filename, base) || same(a.contentLocation, value.toLowerCase())) return a.index;
  }
  return -1;
}

/** The attachments the HTML body shows, such as pictures in a signature. */
function embeddedIndexes(html, attachments) {
  const found = [];
  if (!html) return found;
  for (const m of html.matchAll(SRC)) {
    const index = findAttachmentIndex(attachments, m[3]);
    if (index >= 0 && !found.includes(index)) found.push(index);
  }
  return found;
}

/** The HTML body with each picture it takes from an attachment pointed at urlFor(attachment). */
export function rewriteInlineImages(html, attachments, urlFor) {
  return html.replace(SRC, (all, prefix, quote, reference) => {
    const index = findAttachmentIndex(attachments, reference);
    return index < 0 ? all : prefix + quote + urlFor(attachments[index]) + quote;
  });
}

/* ---------- Opening a file ---------- */

/** The picture type that the file's first bytes name, or null. */
export function imageType(bytes, more = false) {
  if (startsWith(bytes, 0, 0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (startsWith(bytes, 0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(bytes, 0, 'R', 'I', 'F', 'F') && startsWith(bytes, 8, 'W', 'E', 'B', 'P')) return 'image/webp';
  if (more && startsWith(bytes, 0, 'G', 'I', 'F', '8')) return 'image/gif';
  if (more && startsWith(bytes, 0, 'B', 'M')) return 'image/bmp';
  return null;
}

/** A PDF starts with "%PDF-", though readers allow some bytes before it. */
export function isPdf(bytes) {
  return bytesToBinaryString(bytes.subarray(0, 1024)).includes('%PDF-');
}

/** CSV and TSV files are shown as a table, since browsers only download them. */
export function isTable(name, mime) {
  return /\.(csv|tsv|tab)$/i.test(name || '')
    || /^(text\/(csv|x-csv|comma-separated-values|tab-separated-values)|application\/csv)$/i.test(mime || '');
}

/**
 * Reads one file the visitor picked. A message comes back with its fields,
 * body and attachments. Any other file comes back as it is, once its content
 * matches its name. Throws an Error with a reason the viewer can show.
 */
export function readFile(name, bytes) {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const file = (kind, mime) => ({ kind, name, mime, size: bytes.length, bytes });
  switch (extension) {
    case 'msg': {
      const cfb = new CompoundFile(bytes);
      const root = cfb.children(cfb.root);
      if (!root.has('__PROPERTIES_VERSION1.0')) throw new Error('The file holds no Outlook message.');
      return readMessage(cfb, cfb.root, 32, 1252);
    }
    case 'txt':
      return file('text', 'text/plain');
    case 'csv':
      return file('table', 'text/csv');
    case 'tsv':
      return file('table', 'text/tab-separated-values');
    case 'pdf':
      if (!isPdf(bytes)) throw new Error('This file is not a PDF.');
      return file('pdf', 'application/pdf');
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp': {
      const mime = imageType(bytes);
      if (!mime) throw new Error('This file is not a PNG, JPEG or WebP image.');
      return file('image', mime);
    }
    default:
      throw new Error('The viewer opens .msg, .txt, .csv, .pdf, .png, .jpg and .webp files.');
  }
}

/* ---------- Pages for the viewer's frame and for new tabs ---------- */

export function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Every page made here forbids scripts and anything from the web, on top of the
// viewer's own policy, which a page made from a blob: address also inherits.
const PAGE_POLICY = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
  + 'img-src data: blob:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">';

/**
 * The message body alone, for the viewer's sandboxed frame. The viewer shows
 * the sender, the recipients and the headers itself. The page sets no
 * background of its own: the frame behind it is the paper. HTML mail is
 * always laid out for a light page, because senders design it for one.
 * Links open in a new tab.
 */
export function composeView(html) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' + PAGE_POLICY
    + '<meta name="color-scheme" content="light"><base target="_blank"><style>'
    + 'html{color:#1b2028;}'
    + "body{margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;}"
    + '.msgviewer-page{padding:30px 34px;}'
    + '</style></head><body><div class="msgviewer-page">' + html + '</div></body></html>';
}

/** Plain text on the viewer's paper, in the light or dark colors of the system. */
export function textPage(text) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' + PAGE_POLICY
    + '<meta name="color-scheme" content="light dark"><style>'
    + 'html{color:#2b333e;}'
    + '@media (prefers-color-scheme: dark){html{color:#c9d1dc;}}'
    + 'body{margin:0;}'
    + 'pre{margin:0;padding:26px 30px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;'
    + 'font-size:13px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere;}'
    + '</style></head><body><pre>' + esc(text) + '</pre></body></html>';
}

/**
 * A picture on the viewer's paper. It starts out fitted to the frame, and a
 * click switches it between that and full size. A checkbox does the
 * switching, because the frame runs no scripts.
 */
export function imagePage(src, name) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' + PAGE_POLICY
    + '<meta name="color-scheme" content="light dark"><style>'
    + 'html,body{margin:0;height:100%;}'
    + '#zoom{position:absolute;opacity:0;pointer-events:none;}'
    + 'label{position:absolute;inset:0;cursor:zoom-in;}'
    + 'img{position:absolute;inset:0;margin:auto;max-width:calc(100% - 32px);max-height:calc(100% - 32px);}'
    + '#zoom:checked+label{position:static;display:inline-block;padding:16px;cursor:zoom-out;}'
    + '#zoom:checked+label img{position:static;display:block;max-width:none;max-height:none;margin:0;}'
    + '#zoom:focus-visible+label{outline:2px solid #1a5fb4;outline-offset:-4px;}'
    + '</style></head><body><input type="checkbox" id="zoom" aria-label="Show at full size">'
    + '<label for="zoom" title="Click to switch between fitting the frame and full size">'
    + '<img src="' + esc(src) + '" alt="' + esc(name) + '"></label></body></html>';
}

/* ---------- CSV and TSV as a table ---------- */

/** Rows past this many are counted but not shown. */
const MAX_ROWS = 10000;
const SEPARATORS = [',', ';', '\t', '|'];
/** A cell that reads as a number, an amount or a percentage is right-aligned. */
const NUMBER = /^[-+(]?[$€£¥]?\d[\d.,]*%?\)?$/u;
/** Text longer than this wraps inside a column of limited width. */
const LONG_TEXT = 60;

const DOWNLOAD_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
  + ' stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>';

const TABLE_STYLE = ':root{color-scheme:light dark;--surface:#fff;--bar:#f8f9fb;--head:#f0f2f5;--num:#f8f9fb;'
  + '--line:#e3e7ec;--line-strong:#cfd6df;--text:#1b2028;--text-2:#434e5b;--muted:#5b6674;'
  + '--accent:#1a5fb4;--btn:#fff;--btn-line:#cfd6df;--row-hover:#f3f5f8}'
  + '@media (prefers-color-scheme:dark){:root{--surface:#151a22;--bar:#0f131a;--head:#0f131a;--num:#12171f;'
  + '--line:#222a35;--line-strong:#2a3340;--text:#e8ebf0;--text-2:#b6bfcb;--muted:#8e99a8;'
  + '--accent:#6ea8ff;--btn:#131821;--btn-line:#2a3340;--row-hover:#1a202a}}'
  + '*{box-sizing:border-box}'
  + 'html,body{margin:0;height:100%}'
  + 'body{display:flex;flex-direction:column;background:var(--surface);color:var(--text);'
  + 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.45}'
  + '.bar{flex:none;display:flex;align-items:center;gap:16px;padding:14px 20px;'
  + 'border-bottom:1px solid var(--line);background:var(--bar)}'
  + '.title{flex:1;min-width:0}'
  + 'h1{margin:0;font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.meta{margin:2px 0 0;color:var(--muted);font-size:13px}'
  + '.btn{height:36px;display:inline-flex;align-items:center;gap:8px;padding:0 14px;'
  + 'border:1px solid var(--btn-line);background:var(--btn);color:var(--text);font-size:13px;font-weight:500;'
  + 'text-decoration:none;white-space:nowrap}'
  + '.btn:hover{border-color:var(--accent)}'
  + '.btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}'
  + '.note{flex:none;margin:0;padding:10px 20px;border-bottom:1px solid var(--line);color:var(--text-2);font-size:13px}'
  + '.empty{margin:0;padding:24px 20px;color:var(--muted)}'
  + '.grid{flex:1;min-height:0;overflow:auto}'
  + 'table{border-collapse:separate;border-spacing:0;font-size:13px}'
  + 'th,td{padding:6px 10px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);'
  + 'text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:break-word}'
  + 'thead th{position:sticky;top:0;z-index:2;background:var(--head);font-weight:600;'
  + 'border-bottom-color:var(--line-strong)}'
  + '.num{position:sticky;left:0;z-index:1;min-width:3.5em;background:var(--num);color:var(--muted);'
  + 'font-weight:400;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}'
  + 'thead .num{z-index:3}'
  + 'td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}'
  + '.long{min-width:16em;max-width:32em}'
  + 'tbody tr:hover td{background:var(--row-hover)}'
  + '.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}';

/**
 * Splits the text into rows of fields and keeps the first maxRows of them.
 * A quoted field may hold separators, line breaks and doubled quotes. A line
 * break at the very end does not start another row.
 */
export function parseCsv(text, separator, maxRows) {
  const rows = [];
  let row = [];
  let field = '';
  let total = 0;
  let inQuotes = false;
  let rowStarted = false;
  const length = text.length;
  for (let i = 0; i < length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c !== '"') field += c;
      else if (i + 1 < length && text[i + 1] === '"') {
        field += '"';
        i++;
      } else inQuotes = false;
    } else if (c === '"' && field.length === 0) {
      inQuotes = true;
      rowStarted = true;
    } else if (c === separator) {
      row.push(field);
      field = '';
      rowStarted = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && i + 1 < length && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      total++;
      if (rows.length < maxRows) rows.push(row);
      row = [];
      rowStarted = false;
    } else {
      field += c;
      rowStarted = true;
    }
  }
  if (rowStarted) {
    row.push(field);
    total++;
    if (rows.length < maxRows) rows.push(row);
  }
  return { rows, total };
}

/**
 * Picks the separator that splits the first lines into the same number of
 * fields. Among those, the one that gives the most fields wins. Commas win a
 * tie, and they are used when no separator splits the first line.
 */
export function detectSeparator(text) {
  const sample = text.length > 65536 ? text.slice(0, 65536) : text;
  let best = ',';
  let bestSteady = 0;
  let bestFields = 0;
  for (const separator of SEPARATORS) {
    const lines = parseCsv(sample, separator, 10).rows;
    if (!lines.length || lines[0].length < 2) continue;
    const fields = lines[0].length;
    const steady = lines.filter(line => line.length === fields).length;
    if (steady > bestSteady || (steady === bestSteady && fields > bestFields)) {
      best = separator;
      bestSteady = steady;
      bestFields = fields;
    }
  }
  return best;
}

const number = n => n.toLocaleString('en-US');
const count = (n, noun) => `${number(n)} ${noun}${n === 1 ? '' : 's'}`;
const cell = value => (value.length > LONG_TEXT ? `<div class="long">${esc(value)}</div>` : esc(value));
const SEPARATOR_NAMES = { ';': 'semicolons', '\t': 'tabs', '|': 'vertical bars', ',': 'commas' };

/**
 * A CSV or TSV file as a page: the file name, the size of the table, a
 * download link when there is one to give, and the table itself. The first
 * line heads the columns. A file that holds too many rows shows the first
 * MAX_ROWS below its heading row.
 */
export function csvPage(fileName, bytes, downloadUrl) {
  const text = decodeText(bytes);
  const separator = /\.(tsv|tab)$/i.test(fileName) ? '\t' : detectSeparator(text);
  const read = parseCsv(text, separator, MAX_ROWS + 1);
  const rows = read.rows;
  const columns = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const dataRows = Math.max(read.total - 1, 0);
  const shownRows = Math.max(rows.length - 1, 0);

  let html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' + PAGE_POLICY
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="color-scheme" content="light dark">'
    + `<title>${esc(fileName)}</title>`
    + `<style>${TABLE_STYLE}</style></head><body>`
    + `<header class="bar"><div class="title"><h1>${esc(fileName)}</h1><p class="meta">`;
  html += read.total === 0
    ? 'Empty file'
    : `${count(dataRows, 'row')} · ${count(columns, 'column')} · separated by ${SEPARATOR_NAMES[separator]}`;
  html += '</p></div>';
  if (downloadUrl) {
    html += `<a class="btn" href="${esc(downloadUrl)}" download="${esc(fileName)}">${DOWNLOAD_ICON}Download</a>`;
  }
  html += '</header>';

  if (read.total === 0) return html + '<p class="empty">This file is empty.</p></body></html>';
  if (shownRows < dataRows) {
    html += `<p class="note">Showing the first ${number(shownRows)} of ${number(dataRows)} rows.`
      + (downloadUrl ? ' Download the file to see them all.' : '') + '</p>';
  }

  const out = [html, '<main class="grid"><table><thead><tr>',
    '<th class="num" scope="col"><span class="sr-only">Row</span></th>'];
  const heading = rows[0];
  for (let c = 0; c < columns; c++) out.push(`<th scope="col">${cell(c < heading.length ? heading[c] : '')}</th>`);
  out.push('</tr></thead><tbody>');
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    out.push(`<tr><th class="num" scope="row">${r}</th>`);
    for (let c = 0; c < columns; c++) {
      const value = c < row.length ? row[c] : '';
      out.push(NUMBER.test(value.trim()) ? '<td class="n">' : '<td>', cell(value), '</td>');
    }
    out.push('</tr>');
  }
  out.push('</tbody></table></main></body></html>');
  return out.join('');
}
