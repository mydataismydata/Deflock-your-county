<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/config.php';

/*
 * The record viewer. It reads .msg, text, CSV, PDF and image files in the
 * visitor's browser, with assets/js/record-reader.js. No file is uploaded:
 * the page has no form, and connect-src 'none' stops it sending anything.
 *
 * This page sends its own policy in place of the site's. A message body is
 * shown in a sandboxed frame from a blob: address, and that frame inherits
 * this policy. Mail is styled inline, so styles may be inline here. Pictures
 * may come from blob: and data: addresses, which hold the message's own
 * attachments. Nothing is fetched from the web, so a message's tracking
 * pixels and remote pictures stay blank.
 */
header("Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; "
    . "frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    . "img-src 'self' data: blob:; frame-src blob:; connect-src 'none'", true);
?>
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Record Viewer | <?= e(SITE_NAME) ?></title>
<meta name="description" content="View the emails, text files, PDFs, CSV files and images from a public records request in your browser. Nothing is uploaded.">
<link rel="stylesheet" href="<?= e(asset('/assets/css/record-viewer.css')) ?>">
<link rel="icon" href="<?= e(asset('/assets/img/favicon-32.png')) ?>" type="image/png" sizes="32x32">
<link rel="icon" href="<?= e(asset('/assets/img/favicon.svg')) ?>" type="image/svg+xml">
<link rel="apple-touch-icon" href="<?= e(asset('/assets/img/favicon-180.png')) ?>">
<script type="module" src="<?= e(asset('/assets/js/record-viewer.js')) ?>"
        data-reader="<?= e(asset('/assets/js/record-reader.js')) ?>"></script>
</head>
<body>

<input type="file" id="file" accept=".msg,.txt,.csv,.tsv,.pdf,.png,.jpg,.jpeg,.webp" multiple hidden>

<div id="start">
  <!-- The site's own link. A new tab keeps the files open here. -->
  <p class="provider"><a href="/resources" target="_blank" rel="noopener">Provided by <?= e(SITE_NAME) ?><span class="sr-only"> (opens in a new tab)</span></a></p>
  <div id="dropzone">
    <svg class="start-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
    <h1>Record Viewer</h1>
    <p>Pick Outlook .msg files, or drop them here.</p>
    <p class="hint">Text files, CSV files, PDFs and PNG, JPEG and WebP images open too.</p>
    <button type="button" id="choose" class="primary"><span class="spinner" hidden></span>Choose files</button>
    <p class="hint">Your browser reads the files. Nothing is uploaded or sent anywhere.</p>
  </div>
</div>

<div id="viewer" hidden>
  <nav id="rail" aria-label="Opened files">
    <div class="head rail-head">
      <div class="brand">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
        <span class="brand-name"><span>Record</span> <span>Viewer</span></span>
      </div>
      <button type="button" id="open-files" class="btn" title="Open files. They replace the files in this list.">
        <span class="spinner" hidden></span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5"/><path d="M9.5 13h5"/></svg>
        <span>Open files</span>
      </button>
    </div>
    <p class="provider rail-provider"><a href="/resources" target="_blank" rel="noopener">Provided by <?= e(SITE_NAME) ?><span class="sr-only"> (opens in a new tab)</span></a></p>
    <div class="rail-label">
      <h2 class="label" id="list-label">Messages</h2>
      <span class="pill" id="msg-count"></span>
    </div>
    <ul id="msg-list"></ul>
    <div class="pager">
      <button type="button" id="prev" class="btn icon" aria-label="Previous message" title="Previous message (left arrow)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
      </button>
      <span id="pos"></span>
      <button type="button" id="next" class="btn icon" aria-label="Next message" title="Next message (right arrow)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </button>
    </div>
  </nav>

  <main id="msg">
    <header class="head msg-head">
      <div class="titles">
        <span class="file-label">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>
          <span id="file-name"></span>
        </span>
        <h1 id="subject"></h1>
      </div>
      <div class="seg" id="seg" role="group" aria-label="Message format">
        <button type="button" id="view-html" aria-pressed="true"><span>HTML</span></button>
        <button type="button" id="view-text" aria-pressed="false"><span>Plain text</span></button>
      </div>
    </header>

    <section id="sender" aria-label="Sender and recipients">
      <span class="avatar" id="initials" aria-hidden="true"></span>
      <div class="who">
        <div class="from-line">
          <div class="from"><span id="from-name"></span><span id="from-email"></span></div>
          <span id="date"></span>
        </div>
        <dl id="recipients"></dl>
        <button type="button" id="headers-toggle" aria-expanded="false" aria-controls="headers">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
          <span>Internet headers</span>
        </button>
        <pre id="headers" hidden></pre>
      </div>
    </section>

    <div id="body-area">
      <div class="paper" id="paper" hidden>
        <!-- allow-same-origin lets this page measure and zoom the message. Scripts in the message still can't run.
             The popup flags let a link in a message open in a new tab, as an ordinary page. -->
        <iframe id="bodyframe" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" title="Message body"></iframe>
        <div class="paper-tools">
          <button type="button" id="fit-toggle" class="paper-btn fit-btn" aria-label="Fit content" aria-pressed="false" title="Fit content to the width (F)">
            <svg width="21" height="16" viewBox="0 0 32 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4v16"/><path d="M29 4v16"/><path d="M13 12H7"/><path d="m11 8-4 4 4 4"/><path d="M19 12h6"/><path d="m21 8 4 4-4 4"/></svg>
          </button>
          <button type="button" id="full-toggle" class="paper-btn" aria-label="View full screen" title="View full screen">
            <svg class="icon-expand" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V3h5"/><path d="M16 3h5v5"/><path d="M21 16v5h-5"/><path d="M8 21H3v-5"/></svg>
            <svg class="icon-close" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
      </div>
      <p id="body-note" hidden></p>
      <section id="failure" aria-label="Why this file could not be shown" hidden>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4"/><path d="M12 17h.01"/></svg>
        <div class="failure-text">
          <p>The file may be damaged, or it may not be an Outlook .msg file. The other files in the list are not affected.</p>
          <span class="label">Technical detail</span>
          <code id="error-detail"></code>
        </div>
      </section>
    </div>
  </main>

  <aside id="atts" aria-label="Attachments">
    <div class="head atts-head">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20.5 11.5-8.3 8.3a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>
      <h2>Attachments</h2>
      <span class="pill" id="att-count"></span>
    </div>
    <div class="atts-body">
      <p class="note" id="att-empty" hidden></p>
      <section class="group" id="grp-files" hidden>
        <h3 class="label">Files <span class="count" id="files-count"></span></h3>
        <ul class="cards" id="files-list"></ul>
      </section>
      <section class="group" id="grp-emails" hidden>
        <h3 class="label">Emails <span class="count" id="emails-count"></span></h3>
        <ul class="cards" id="emails-list"></ul>
      </section>
      <section class="group" id="grp-inline" hidden>
        <button type="button" id="inline-toggle" aria-expanded="false" aria-controls="inline-list">
          <span class="label">Inline images <span class="count" id="inline-count"></span></span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <p class="note">Already shown in the message body.</p>
        <ul class="cards" id="inline-list" hidden></ul>
      </section>
    </div>
  </aside>
</div>

</body>
</html>
