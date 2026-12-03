// The record viewer's page: the list of opened files, the open file in the
// middle and a message's attachments on the right. Every file is read here,
// in the browser, by record-reader.js. What the page shows in its frame or
// opens in a new tab is built from the file and given a blob: address, which
// lives only in this tab.

// The reader's address carries the stamp of its own last change, so a new
// reader is never mixed with an old cached one.
const readerUrl = document.querySelector('script[data-reader]').dataset.reader;
const { readFile, rewriteInlineImages, composeView, textPage, imagePage, csvPage, decodeText, imageType, isTable } =
  await import(readerUrl);

const $ = id => document.getElementById(id);

const session = [];   // {name, data, error, urls}
let current = -1;
let busy = false;
let preferText = false;
let headersOpen = false;
let inlineOpen = false;
let fit = false;
const zoomedRoots = new WeakSet();

const ICONS = {
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
  envelope: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>'
};

function icon(name, size, strokeWidth = 1.75) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': strokeWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true'
  })) {
    svg.setAttribute(k, v);
  }
  svg.innerHTML = ICONS[name];
  return svg;
}

// Builds an element. Text always goes in as text, never as markup.
function h(tag, props, children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const child of [].concat(children == null ? [] : children)) {
    if (child != null) el.append(child);
  }
  return el;
}

/* Addresses for what the page shows */

// One blob: address per thing shown, made the first time it is needed and
// kept until the files are replaced.
function url(entry, key, make) {
  if (!entry.urls.has(key)) entry.urls.set(key, URL.createObjectURL(make()));
  return entry.urls.get(key);
}

const htmlBlob = page => new Blob([page], { type: 'text/html;charset=utf-8' });

// An attachment's bytes, typed for one use. The type never comes from the
// message itself: a file that claims to be a PDF or a picture but holds a web
// page would otherwise run as a page of this site. A PDF is typed as a PDF,
// a picture as the picture its first bytes show, and anything else downloads.
function attachmentUrl(entry, a, use) {
  return url(entry, `${use}:${a.index}`, () => {
    let type = 'application/octet-stream';
    if (use === 'pdf') type = 'application/pdf';
    else if (use === 'image') type = imageType(a.data, true) || type;
    else if (use === 'inline') {
      // Inside the message, an SVG picture can't run anything, so it may show.
      type = imageType(a.data, true) || (/svg/i.test(`${a.mime} ${a.name}`) ? 'image/svg+xml' : type);
    }
    return new Blob([a.data], { type });
  });
}

/* Opening files */

function setBusy(b) {
  busy = b;
  for (const id of ['choose', 'open-files']) {
    const button = $(id);
    button.disabled = b;
    button.classList.toggle('busy', b);
    button.querySelector('.spinner').hidden = !b;
  }
}

// The files the viewer opens: Outlook messages, and text, CSV, PDF and image files on their own.
const OPENS = /\.(msg|txt|csv|tsv|pdf|png|jpe?g|webp)$/i;

async function pickAndLoad(fileList) {
  if (busy) return;
  const files = Array.from(fileList).filter(f => OPENS.test(f.name));
  if (!files.length) return;
  setBusy(true);
  try {
    await load(files);
  } finally {
    setBusy(false);
  }
}

// The new files replace the list. Each one shows as soon as it has been read.
async function load(files) {
  for (const old of session) {
    for (const address of old.urls.values()) URL.revokeObjectURL(address);
  }
  const entries = files.map(f => ({ name: f.name, data: null, error: null, urls: new Map() }));
  session.splice(0, session.length, ...entries);
  current = -1;
  $('start').hidden = true;
  $('viewer').hidden = false;
  select(0);
  for (let i = 0; i < files.length; i++) {
    const entry = entries[i];
    // Let the page draw before each file, so the list fills in as it goes.
    await new Promise(resolve => setTimeout(resolve, 0));
    try {
      entry.data = readFile(files[i].name, new Uint8Array(await files[i].arrayBuffer()));
    } catch (err) {
      entry.error = String((err && err.message) || err);
    }
    if (!session.includes(entry)) return;
    renderRail();
    if (session[current] === entry) renderCurrent();
  }
}

/* Moving between messages */

function select(i) {
  if (i < 0 || i >= session.length) return;
  if (i !== current) headersOpen = false;
  current = i;
  renderRail();
  renderCurrent();
  const list = $('msg-list');
  const row = list.children[current];
  if (row && getComputedStyle(list).overflowY === 'auto') row.scrollIntoView({ block: 'nearest' });
}

function step(delta) {
  select(current + delta);
}

/* The message list */

function renderRail() {
  const list = $('msg-list');
  const focused = Array.prototype.indexOf.call(list.querySelectorAll('.row'), document.activeElement);
  list.replaceChildren(...session.map(railRow));
  if (focused >= 0 && list.children[focused]) list.children[focused].firstChild.focus();
  $('msg-count').textContent = session.length;
  // A list of messages says "message". A list with other files in it says "file".
  const noun = session.every(e => /\.msg$/i.test(e.name)) ? 'message' : 'file';
  $('list-label').textContent = noun === 'message' ? 'Messages' : 'Files';
  $('prev').disabled = current <= 0;
  $('next').disabled = current >= session.length - 1;
  $('prev').setAttribute('aria-label', `Previous ${noun}`);
  $('prev').title = `Previous ${noun} (left arrow)`;
  $('next').setAttribute('aria-label', `Next ${noun}`);
  $('next').title = `Next ${noun} (right arrow)`;
  $('pos').replaceChildren(noun === 'message' ? 'Message ' : 'File ', h('strong', { text: String(current + 1) }), ` of ${session.length}`);
}

// A file opened on its own rather than a message: a text file, a table, an image or a PDF.
function isFile(data) {
  return !!data && !!data.kind && data.kind !== 'message';
}

const FILE_LABELS = {
  'image/png': 'PNG image', 'image/jpeg': 'JPEG image', 'image/webp': 'WebP image', 'application/pdf': 'PDF',
  'text/csv': 'CSV file', 'text/tab-separated-values': 'TSV file'
};

// "PDF · 1.2 MB", for the list and above the title.
function fileLine(data) {
  const label = FILE_LABELS[data.mime] || (data.kind === 'text' ? 'Text file' : 'File');
  return `${label} · ${fmtSize(+data.size || 0)}`;
}

function railRow(entry, i) {
  const on = i === current;
  const failed = !!entry.error;
  const msg = entry.data;
  const meta = failed ? 'Couldn’t read this file' : isFile(msg) ? fileLine(msg) : msg ? senderLine(msg) : 'Opening…';
  return h('li', null, h('button', {
    type: 'button',
    class: 'row' + (on ? ' on' : '') + (failed ? ' failed' : ''),
    title: entry.name,
    'aria-current': on ? 'true' : null,
    onclick: () => select(i)
  }, [
    h('span', { class: 'slot', 'aria-hidden': 'true' }, failed ? icon('alert', 14, 2) : h('span', { class: 'dot' })),
    h('span', { class: 'row-text' }, [
      h('span', { class: 'row-title', text: (msg && msg.subject) || entry.name }),
      h('span', { class: 'row-meta', text: meta })
    ])
  ]));
}

function senderLine(msg) {
  const who = msg.fromName || msg.fromEmail || 'Unknown sender';
  const date = parseDate(msg.date);
  return date ? `${who} · ${shortDate(date)}` : who;
}

/* The open message */

function renderCurrent() {
  const entry = session[current];
  if (!entry) return;
  const file = isFile(entry.data);
  const msg = file ? null : entry.data;
  const failed = !!entry.error;
  const view = msg ? pickView(msg) : null;

  // A message shows its file name above the subject. A file shows its kind and size above its name.
  $('file-name').textContent = file ? fileLine(entry.data) : entry.name;
  $('file-name').title = entry.name;
  const subject = failed ? 'This file couldn’t be read' : (msg && msg.subject) || entry.name;
  $('subject').textContent = subject;
  $('subject').title = subject;

  $('seg').hidden = !msg;
  if (msg) {
    setViewButton($('view-html'), msg.html !== null, view === 'html', 'This message has no HTML version.');
    setViewButton($('view-text'), msg.text !== null, view === 'text', 'This message has no plain-text version.');
  }

  renderSender(msg);
  renderBody(entry, view);
  renderAttachments(entry);
}

function pickView(msg) {
  if (msg.html !== null && !(preferText && msg.text !== null)) return 'html';
  if (msg.text !== null) return 'text';
  return null;
}

function setViewButton(button, available, pressed, missing) {
  button.disabled = !available;
  button.setAttribute('aria-pressed', String(pressed));
  if (available) button.removeAttribute('title');
  else button.title = missing;
}

function renderSender(msg) {
  $('sender').hidden = !msg;
  if (!msg) return;
  const name = msg.fromName || msg.fromEmail || 'Unknown sender';
  const showEmail = !!msg.fromEmail && msg.fromEmail !== name;
  $('initials').textContent = initials(msg.fromName, msg.fromEmail);
  $('from-name').textContent = name;
  $('from-email').textContent = showEmail ? msg.fromEmail : '';
  $('from-email').hidden = !showEmail;
  const date = parseDate(msg.date);
  $('date').textContent = date ? longDate.format(date) : '';
  $('date').hidden = !date;

  const rows = [['To', msg.to], ['Cc', msg.cc], ['Bcc', msg.bcc]].filter(([, value]) => value && value.trim());
  $('recipients').replaceChildren(...rows.flatMap(([key, value]) => [h('dt', { text: key }), h('dd', { text: value })]));
  $('recipients').hidden = !rows.length;

  const headers = (msg.headers || '').trim() ? msg.headers : '';
  $('headers').textContent = headers;
  $('headers-toggle').hidden = !headers;
  renderHeaders();
}

function renderHeaders() {
  const open = headersOpen && !$('headers-toggle').hidden;
  $('headers-toggle').setAttribute('aria-expanded', String(open));
  $('headers').hidden = !open;
}

// The address of the page for the frame: a file on its own, or a message's body in one view.
function bodyUrl(entry, view) {
  const data = entry.data;
  switch (isFile(data) ? data.kind : 'message') {
    case 'pdf':
      // A PDF opens in the browser's own viewer.
      return url(entry, 'file', () => new Blob([data.bytes], { type: 'application/pdf' }));
    case 'image': {
      const picture = url(entry, 'picture', () => new Blob([data.bytes], { type: data.mime }));
      return url(entry, 'file', () => htmlBlob(imagePage(picture, entry.name)));
    }
    case 'text':
      return url(entry, 'file', () => htmlBlob(textPage(decodeText(data.bytes))));
    case 'table':
      // The visitor has the file already, so the table offers no download.
      return url(entry, 'file', () => htmlBlob(csvPage(entry.name, data.bytes, null)));
    default:
      if (view === 'text') return url(entry, 'text', () => htmlBlob(textPage(data.text)));
      return url(entry, 'html', () => htmlBlob(composeView(
        rewriteInlineImages(data.html, data.attachments, a => attachmentUrl(entry, a, 'inline')))));
  }
}

function renderBody(entry, view) {
  const msg = entry.data;
  const file = isFile(msg);
  const pdf = file && msg.kind === 'pdf';
  const frame = $('bodyframe');
  let note = '';
  let src = null;
  if (entry.error) {
    $('error-detail').textContent = entry.error;
  } else if (!msg) {
    note = 'Opening…';
  } else if (!file && !view) {
    note = 'This message has no body.';
  } else {
    src = bodyUrl(entry, view);
  }
  $('failure').hidden = !entry.error;
  $('body-note').textContent = note;
  $('body-note').hidden = !note;
  if (!src && isFull()) closeFull();
  $('paper').hidden = !src;
  if (src) {
    $('paper').classList.toggle('text', file || view === 'text');
    $('paper').classList.toggle('pdf', pdf);
    // The browser's PDF viewer can't run in a sandboxed frame. Everything else stays sandboxed.
    // A new sandbox setting applies from the next page the frame loads, so it is set first.
    if (pdf) frame.removeAttribute('sandbox');
    else frame.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    if (frame.getAttribute('src') !== src) frame.setAttribute('src', src);
  }
}

// Links in a message open in a new tab, which knows nothing of this page.
// A link that would run script or open a page made in the browser does nothing.
function prepareLinks(doc) {
  for (const link of doc.querySelectorAll('a[href], area[href]')) {
    let safe = false;
    try {
      safe = /^(https?|mailto|tel):$/.test(new URL(link.getAttribute('href'), doc.baseURI).protocol);
    } catch (err) {
      // Not an address at all.
    }
    if (safe) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else {
      link.removeAttribute('href');
    }
  }
}

/* Full screen */

function isFull() {
  return $('paper').classList.contains('full');
}

// Real full screen where the browser allows it, so Esc works even when the
// message has the focus. Elsewhere the message fills the window instead.
async function openFull() {
  const paper = $('paper');
  if (paper.requestFullscreen && document.fullscreenEnabled) {
    try {
      await paper.requestFullscreen();
      return;
    } catch (err) {
      // Fill the window instead.
    }
  }
  paper.classList.add('full', 'overlay');
  syncFullButton();
}

function closeFull() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  $('paper').classList.remove('full', 'overlay');
  syncFullButton();
}

function syncFullButton() {
  const full = isFull();
  $('full-toggle').setAttribute('aria-label', full ? 'Close full screen' : 'View full screen');
  $('full-toggle').title = full ? 'Close full screen (Esc)' : 'View full screen';
}

/* Fit content: a message wider than its frame can be shrunk to fit, in the main view and in full screen.
   The button shows only while the message is wider than its frame.
   The setting stays on from message to message until it is turned off. */

function setFit(on) {
  fit = on;
  $('fit-toggle').setAttribute('aria-pressed', String(on));
  $('fit-toggle').title = on ? 'Show content at full size (F)' : 'Fit content to the width (F)';
  applyFit();
}

// Measures the message at full size. A message wider than its frame marks the paper "wide",
// which shows the Fit content button. While Fit content is on, a wide message is zoomed out
// until its widest part fits. A message is never zoomed in.
function applyFit() {
  const paper = $('paper');
  let root = null;
  try {
    root = $('bodyframe').contentDocument.documentElement;
  } catch (err) {
    // A PDF in the browser's own viewer can't be measured.
  }
  if (!root) {
    paper.classList.remove('wide');
    return;
  }
  if (zoomedRoots.has(root)) {
    root.style.zoom = '';
    zoomedRoots.delete(root);
  }
  const frameWidth = root.clientWidth;
  const contentWidth = root.scrollWidth;
  if (frameWidth < 100) return;   // the frame is hidden or still being laid out
  const wide = contentWidth > frameWidth;
  paper.classList.toggle('wide', wide);
  if (fit && wide) {
    // Two pixels to spare, so rounding can't bring back a sideways scroll bar.
    root.style.zoom = String((frameWidth - 2) / contentWidth);
    zoomedRoots.add(root);
  }
}

function isTyping(target) {
  return !!(target && target.closest && target.closest('input, textarea, select, [contenteditable]'));
}

// Esc and F. They work on this page and inside the message as well.
// Returns true when the key was used.
function messageKey(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key === 'Escape' && isFull()) {
    closeFull();
    return true;
  }
  const fitShown = !$('viewer').hidden && !$('paper').hidden && $('paper').classList.contains('wide');
  if ((e.key === 'f' || e.key === 'F') && !isTyping(e.target) && fitShown) {
    e.preventDefault();
    if (!e.repeat) setFit(!fit);   // holding F down doesn't flicker
    return true;
  }
  return false;
}

/* Attachments */

function renderAttachments(entry) {
  const file = isFile(entry.data);
  const msg = file ? null : entry.data;
  const embedded = new Set((msg && msg.embedded) || []);
  const files = [];
  const emails = [];
  const inline = [];
  for (const a of (msg && msg.attachments) || []) {
    if (a.kind === 'message') emails.push(a);
    else if (a.kind === 'file') (embedded.has(a.index) ? inline : files).push(a);
  }
  const total = files.length + emails.length + inline.length;
  const known = !!entry.data || !!entry.error;

  $('att-count').textContent = total;
  $('att-count').hidden = !known;
  $('att-empty').textContent = entry.error
    ? 'Nothing to show for a file that couldn’t be read.'
    : file ? 'Only .msg files have attachments.' : 'This message has no attachments.';
  $('att-empty').hidden = !known || total > 0;

  $('grp-files').hidden = !files.length;
  $('files-count').textContent = files.length;
  $('files-list').replaceChildren(...files.map(a => fileCard(entry, a)));

  $('grp-emails').hidden = !emails.length;
  $('emails-count').textContent = emails.length;
  $('emails-list').replaceChildren(...emails.map(() => h('li', null, h('div', { class: 'card pending' }, [
    h('span', { class: 'tile', 'aria-hidden': 'true' }, icon('envelope', 18)),
    h('span', { class: 'card-text' }, [
      h('span', { class: 'card-name', text: 'Attached email' }),
      h('span', { class: 'card-sub', text: 'Can’t be opened in the viewer yet' })
    ])
  ]))));

  $('grp-inline').hidden = !inline.length;
  $('inline-count').textContent = inline.length;
  $('inline-list').replaceChildren(...inline.map(a => imageCard(entry, a)));
  renderInlineList();
}

// PDFs open in a new tab, and so do CSV and TSV files as a table. Other files download.
function fileCard(entry, a) {
  const name = a.name || `attachment-${a.index}`;
  const table = isTable(name, a.mime);
  const pdf = !table && /\.pdf$/i.test(name);
  const opens = table || pdf;
  let href;
  if (table) {
    const download = attachmentUrl(entry, a, 'download');
    href = url(entry, `table:${a.index}`, () => htmlBlob(csvPage(name, a.data, download)));
  } else {
    href = attachmentUrl(entry, a, pdf ? 'pdf' : 'download');
  }
  return h('li', null, h('a', {
    class: 'card',
    href,
    target: opens ? '_blank' : null,
    rel: opens ? 'noopener' : null,
    download: opens ? null : name,
    title: table ? `Open ${name} as a table` : `${opens ? 'Open' : 'Download'} ${name}`
  }, [
    h('span', { class: 'tile', 'aria-hidden': 'true', text: extension(name) }),
    h('span', { class: 'card-text' }, [
      h('span', { class: 'card-name', text: name }),
      h('span', { class: 'card-sub', text: `${fmtSize(+a.size || 0)} · ${opens ? 'opens in a new tab' : 'downloads'}` })
    ]),
    icon(opens ? 'external' : 'download', 16)
  ]));
}

// A picture the message shows in its body. A picture opens in a new tab.
// Anything that isn't a picture the browser can show downloads instead.
function imageCard(entry, a) {
  const name = a.name || `attachment-${a.index}`;
  const opens = !!imageType(a.data, true);
  return h('li', null, h('a', {
    class: 'card',
    href: attachmentUrl(entry, a, opens ? 'image' : 'download'),
    target: opens ? '_blank' : null,
    rel: opens ? 'noopener' : null,
    download: opens ? null : name,
    title: `${opens ? 'Open' : 'Download'} ${name}${opens ? ' in a new tab' : ''}`
  }, [
    h('span', { class: 'tile', 'aria-hidden': 'true' }, icon('image', 18)),
    h('span', { class: 'card-text' }, [
      h('span', { class: 'card-name', text: name }),
      h('span', { class: 'card-sub', text: `${fmtSize(+a.size || 0)} · ${opens ? 'opens in a new tab' : 'downloads'}` })
    ]),
    icon(opens ? 'external' : 'download', 16)
  ]));
}

function renderInlineList() {
  $('inline-toggle').setAttribute('aria-expanded', String(inlineOpen));
  $('inline-list').hidden = !inlineOpen;
}

/* Formatting */

const longDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
});

function parseDate(value) {
  if (value == null) return null;
  const date = new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

function shortDate(date) {
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, thisYear
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
}

function initials(name, email) {
  const words = (name || '').split(/[\s,]+/).map(w => w.replace(/^[^\p{L}\p{N}]+/u, '')).filter(Boolean);
  if (words.length) return words.slice(0, 2).map(w => Array.from(w)[0].toUpperCase()).join('');
  const letter = (email || '').match(/[\p{L}\p{N}]/u);
  return letter ? letter[0].toUpperCase() : '?';
}

function extension(name) {
  const match = /\.([a-z0-9]{1,4})$/i.exec(name);
  return match ? match[1].toUpperCase() : 'FILE';
}

function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/* Events */

$('file').addEventListener('change', e => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  if (files.length) pickAndLoad(files);
});
$('choose').addEventListener('click', () => $('file').click());
$('open-files').addEventListener('click', () => $('file').click());

const dropzone = $('dropzone');
['dragenter', 'dragover'].forEach(ev =>
  dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.add('dragover'); }));
['dragleave', 'drop'].forEach(ev =>
  dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.remove('dragover'); }));
dropzone.addEventListener('drop', e => {
  if (e.dataTransfer.files.length) pickAndLoad(e.dataTransfer.files);
});

$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('view-html').addEventListener('click', () => { preferText = false; renderCurrent(); });
$('view-text').addEventListener('click', () => { preferText = true; renderCurrent(); });
$('headers-toggle').addEventListener('click', () => { headersOpen = !headersOpen; renderHeaders(); });
$('inline-toggle').addEventListener('click', () => { inlineOpen = !inlineOpen; renderInlineList(); });
$('full-toggle').addEventListener('click', () => (isFull() ? closeFull() : openFull()));
$('fit-toggle').addEventListener('click', () => setFit(!fit));
document.addEventListener('fullscreenchange', () => {
  $('paper').classList.toggle('full', document.fullscreenElement === $('paper'));
  syncFullButton();
});
$('bodyframe').addEventListener('load', () => {
  try {
    const doc = $('bodyframe').contentDocument;
    doc.addEventListener('keydown', messageKey);
    prepareLinks(doc);
  } catch (err) {
    // The browser's PDF viewer keeps its keys to itself.
  }
  applyFit();
});
// A new frame size can make a message start or stop fitting.
new ResizeObserver(() => applyFit()).observe($('paper'));

document.addEventListener('keydown', e => {
  if (messageKey(e) || isFull()) return;
  if ($('viewer').hidden || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
});
