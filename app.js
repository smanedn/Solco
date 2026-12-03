(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  const ACTIVE_STATES = new Set(['resolving', 'queued', 'downloading', 'converting']);
  const LOSSLESS_FMTS = new Set(['flac', 'wav']);
  const FMT_NOTES = {
    mp3:  'Universal ID3 tags & embedded cover art',
    m4a:  'Native AAC container — avoids lossy re-encoding',
    opus: 'Best audio quality per kilobit — YouTube native',
    flac: 'Lossless archival container with embedded cover art',
    wav:  'Uncompressed PCM audio (tags only, no cover art)',
  };

  const state = {
    view: 'deck',
    fmt: loadPref('solco-studio-fmt', 'mp3'),
    quality: loadPref('solco-studio-q', '320'),
    layout: loadPref('solco-studio-layout', 'grid'),
    histFmt: 'all',
    jobs: [],
    history: [],
    histSig: '',
    previewSpin: false,
    serverOk: null,
    slots: 3,
  };

  function loadPref(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
  }
  function savePref(key, val) {
    try { localStorage.setItem(key, val); } catch {}
  }

  // ---------- Utilities ----------
  const isUrl = (s) => /^https?:\/\//i.test(s);
  const isPlaylist = (s) => /[?&]list=|\/playlist\b/i.test(s);
  const isSpotify = (s) => /spotify\.com/i.test(s) || /^spotify:/i.test(s);

  function extractYouTubeId(text) {
    if (!text) return null;
    const m = text.match(/(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  function resolveThumb(item) {
    if (item && item.thumb) return item.thumb;
    const ytId = extractYouTubeId(item && item.query);
    return ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '';
  }

  function formatRelativeDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const now = new Date();
    const yest = new Date(Date.now() - 86400000);
    if (d.toDateString() === now.toDateString()) {
      return 'Today, ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (d.toDateString() === yest.toDateString()) {
      return 'Yesterday';
    }
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  function dayHeading(d) {
    const now = new Date();
    const yest = new Date(Date.now() - 86400000);
    if (d.toDateString() === now.toDateString()) return 'Today';
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function createVinylFallbackSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('class', 'art-fallback');
    svg.innerHTML =
      '<circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".45"/>' +
      '<circle cx="18" cy="18" r="9.5" fill="none" stroke="currentColor" stroke-width="1" opacity=".3"/>' +
      '<circle cx="18" cy="18" r="4.5" fill="var(--accent)" opacity=".8"/>' +
      '<circle cx="18" cy="18" r="1.4" fill="var(--bg)"/>';
    return svg;
  }

  function attachCover(container, thumbUrl, altText) {
    container.replaceChildren();
    if (!thumbUrl) {
      container.append(createVinylFallbackSvg());
      return;
    }
    const img = document.createElement('img');
    img.src = thumbUrl;
    img.alt = altText || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = () => {
      container.replaceChildren(createVinylFallbackSvg());
    };
    container.append(img);
  }

  // ---------- Toasts ----------
  function toast(msg, type = 'info') {
    const stack = $('#toastStack');
    const el = document.createElement('div');
    el.className = `toast-item ${type}`;
    el.textContent = msg;
    stack.append(el);
    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 250);
    }, 3800);
  }

  // ---------- API Layer ----------
  async function api(path, body) {
    try {
      const opts = body !== undefined
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Solco': '1' },
            body: JSON.stringify(body),
          }
        : {};
      const res = await fetch('/api/' + path, opts);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || 'Request failed.', 'err');
        return null;
      }
      return data;
    } catch {
      updateEngineLed(false, false);
      return null;
    }
  }

  function updateEngineLed(online, hasFfmpeg) {
    const led = $('#engineLed');
    const txt = $('#engineText');
    if (!online) {
      led.className = 'led err';
      txt.textContent = 'Server Offline';
      if (state.serverOk !== false) {
        state.serverOk = false;
      }
      return;
    }
    state.serverOk = true;
    if (hasFfmpeg === false) {
      led.className = 'led warn';
      txt.textContent = 'FFmpeg Missing';
    } else {
      led.className = 'led ok';
      txt.textContent = 'FFmpeg Ready';
    }
  }

  // ---------- Theme Toggle ----------
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    savePref('solco-studio-theme', theme);
  }

  applyTheme(loadPref('solco-studio-theme', 'dark'));

  $('#themeToggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  // ---------- View Navigation ----------
  function switchView(view) {
    state.view = view;
    $$('#navTabs .nav-btn').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
    });
    $('#viewDeck').hidden = view !== 'deck';
    $('#viewCrate').hidden = view !== 'crate';
    if (view === 'crate') loadHistory();
  }

  $('#navTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (btn) switchView(btn.dataset.view);
  });

  // ---------- Codec & Bitrate Controls ----------
  function syncFormatUI() {
    $$('#fmts .codec-key').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.f === state.fmt));
    });
    $('#fmtNote').textContent = FMT_NOTES[state.fmt] || '';
    const lossless = LOSSLESS_FMTS.has(state.fmt);
    $('#qualityRail').classList.toggle('is-lossless', lossless);
    $('#qualityNote').textContent = lossless
      ? `${state.fmt.toUpperCase()} · LOSSLESS`
      : `${state.quality} KBPS`;
    $$('#qualityRail .rate-btn').forEach((btn) => {
      btn.disabled = lossless;
      btn.setAttribute('aria-pressed', String(btn.dataset.q === state.quality));
    });
  }

  $('#fmts').addEventListener('click', (e) => {
    const btn = e.target.closest('.codec-key');
    if (!btn) return;
    state.fmt = btn.dataset.f;
    savePref('solco-studio-fmt', state.fmt);
    syncFormatUI();
  });

  $('#qualityRail').addEventListener('click', (e) => {
    const btn = e.target.closest('.rate-btn');
    if (!btn || btn.disabled) return;
    state.quality = btn.dataset.q;
    savePref('solco-studio-q', state.quality);
    syncFormatUI();
  });

  syncFormatUI();

  // ---------- Composer, Live Diagnostics & Dropzone ----------
  function parsedLines() {
    return [...new Set(
      $('#items').value
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    )];
  }

  function refreshComposer() {
    const lines = parsedLines();
    const total = lines.length;
    const playlists = lines.filter(isPlaylist).length;
    const links = lines.filter((l) => isUrl(l) && !isPlaylist(l) && !isSpotify(l)).length;
    const spotify = lines.filter(isSpotify).length;
    const searches = total - playlists - links - spotify;

    $('#clearInputBtn').hidden = !$('#items').value.trim();
    $('#spotifyWarn').hidden = spotify === 0;

    const chips = $('#analyzerChips');
    chips.replaceChildren();

    if (!total) {
      const hint = document.createElement('span');
      hint.className = 'hint-text';
      hint.textContent = 'One track, video, or playlist per line · Drop a .txt file anytime';
      chips.append(hint);
    } else {
      const addChip = (text, cls = '') => {
        const s = document.createElement('span');
        s.className = `diag-chip ${cls}`.trim();
        s.textContent = text;
        chips.append(s);
      };
      if (searches) addChip(`${searches} search ${searches === 1 ? 'query' : 'queries'}`);
      if (links) addChip(`${links} direct ${links === 1 ? 'link' : 'links'}`);
      if (playlists) addChip(`${playlists} ${playlists === 1 ? 'playlist' : 'playlists'} (auto-expands)`, 'accent');
      if (spotify) addChip(`${spotify} unsupported Spotify ${spotify === 1 ? 'link' : 'links'}`, 'warn');
    }

    const goBtn = $('#goBtn');
    const goLabel = $('#goLabel');
    goBtn.disabled = total === 0 || spotify > 0;

    if (!total) {
      goLabel.textContent = 'Add Tracks to Press';
    } else if (spotify > 0) {
      goLabel.textContent = 'Remove Spotify Links to Continue';
    } else if (playlists > 0) {
      goLabel.textContent = total === 1
        ? 'Expand & Download Playlist'
        : `Download ${total} Items (incl. Playlist)`;
    } else {
      goLabel.textContent = total === 1 ? 'Download 1 Track' : `Download ${total} Tracks`;
    }
  }

  $('#items').addEventListener('input', refreshComposer);
  $('#items').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !$('#goBtn').disabled) {
      e.preventDefault();
      submitDownloads();
    }
  });

  $('#pasteBtn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast('Clipboard is empty.', 'info');
        return;
      }
      const box = $('#items');
      const prefix = box.value.trim() ? box.value.trimEnd() + '\n' : '';
      box.value = prefix + text.trim();
      box.focus();
      refreshComposer();
      toast('Pasted from clipboard.', 'ok');
    } catch {
      toast('Clipboard access blocked — press Ctrl+V inside the box.', 'info');
      $('#items').focus();
    }
  });

  $('#clearInputBtn').addEventListener('click', () => {
    $('#items').value = '';
    refreshComposer();
    $('#items').focus();
  });

  // Quick starter chips
  $$('.starter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const box = $('#items');
      const sample = chip.dataset.sample;
      const existing = parsedLines();
      if (!existing.includes(sample)) {
        box.value = (box.value.trim() ? box.value.trimEnd() + '\n' : '') + sample;
      }
      refreshComposer();
      box.focus();
    });
  });

  // Drag & Drop support (URLs, plain text, or .txt tracklist files)
  const dropzone = $('#dropzone');
  ['dragenter', 'dragover'].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });
  dropzone.addEventListener('drop', async (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    let incoming = '';
    if (dt.files && dt.files.length > 0) {
      const file = dt.files[0];
      if (file.type.startsWith('text') || /\.txt$/i.test(file.name)) {
        incoming = await file.text();
      } else {
        toast('Drop a .txt tracklist or a link.', 'info');
        return;
      }
    } else {
      incoming = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
    }
    incoming = incoming.trim();
    if (!incoming) return;
    const box = $('#items');
    box.value = (box.value.trim() ? box.value.trimEnd() + '\n' : '') + incoming;
    refreshComposer();
    toast('Added to source queue.', 'ok');
  });

  // Submit Downloads
  async function submitDownloads() {
    const items = parsedLines();
    if (!items.length) return;
    const dir = $('#dir').value.trim();
    if (dir) savePref('solco-dir', dir);

    $('#goBtn').disabled = true;
    const res = await api('add', {
      items,
      fmt: state.fmt,
      quality: state.quality,
      dir,
    });
    if (res) {
      $('#items').value = '';
      state.previewSpin = false;
      refreshComposer();
      toast(`Queued ${res.added} ${res.added === 1 ? 'item' : 'items'} (${state.fmt.toUpperCase()}).`, 'ok');
      pollJobs();
    } else {
      refreshComposer();
    }
  }

  $('#goBtn').addEventListener('click', submitDownloads);
  $('#openDirBtn').addEventListener('click', () => {
    const dir = $('#dir').value.trim();
    api('open', { dir });
  });

  // ---------- Interactive Turntable & Test Platter ----------
  $('#testSpinBtn').addEventListener('click', () => {
    const hasActive = state.jobs.some((j) => ACTIVE_STATES.has(j.status));
    if (hasActive) {
      toast('Platter is currently tracking live downloads.', 'info');
      return;
    }
    state.previewSpin = !state.previewSpin;
    updateTurntable(state.jobs);
  });

  function updateTurntable(jobs) {
    const deck = $('#deckPanel');
    const pivot = $('#tonearmPivot');
    const arc = $('#progressArc');
    const labelArt = $('#labelArt');
    const labelDefault = $('#labelDefault');

    const total = jobs.length;
    const activeJobs = jobs.filter((j) => ACTIVE_STATES.has(j.status));
    const activeCount = activeJobs.length;
    const doneCount = jobs.filter((j) => j.status === 'done').length;
    const isRunning = activeCount > 0;
    const isSpinning = isRunning || state.previewSpin;

    const sum = jobs.reduce((acc, j) => acc + (ACTIVE_STATES.has(j.status) ? (j.progress || 0) : 100), 0);
    const pct = total ? Math.round(sum / total) : 0;

    deck.classList.toggle('spinning', isSpinning);
    deck.classList.toggle('previewing', state.previewSpin && !isRunning);
    deck.classList.toggle('complete', total > 0 && !isRunning && doneCount > 0);

    // Progress arc
    arc.style.strokeDashoffset = total ? (100 - pct) : (state.previewSpin ? 68 : 100);

    // Tonearm mechanical kinematics: 0deg parked -> 15deg lead-in -> 18..37deg across vinyl grooves
    let armAngle = 0;
    if (isRunning) {
      const anyDownloading = activeJobs.some((j) => j.status === 'downloading' || j.status === 'converting');
      armAngle = anyDownloading ? (18 + (pct / 100) * 19) : 14;
    } else if (state.previewSpin) {
      armAngle = 24;
    }
    pivot.style.transform = `rotate(${armAngle.toFixed(1)}deg)`;

    // RPM & Test button copy
    $('#rpmReadout').textContent = isSpinning ? '33.3 RPM' : '00.0 RPM';
    $('#testSpinLabel').textContent = state.previewSpin && !isRunning ? 'Stop Platter' : 'Test Platter';

    // Center record label art (from active track or most recent done track)
    const featuredJob = activeJobs.find((j) => j.status === 'downloading' || j.status === 'converting')
      || activeJobs[0]
      || jobs.find((j) => j.status === 'done');
    const artUrl = featuredJob ? resolveThumb(featuredJob) : '';

    if (artUrl) {
      if (labelArt.dataset.src !== artUrl) {
        labelArt.dataset.src = artUrl;
        labelArt.src = artUrl;
        labelArt.onload = () => {
          labelArt.hidden = false;
          labelDefault.hidden = true;
        };
        labelArt.onerror = () => {
          labelArt.hidden = true;
          labelDefault.hidden = false;
        };
      }
    } else {
      labelArt.hidden = true;
      labelArt.removeAttribute('src');
      labelArt.dataset.src = '';
      labelDefault.hidden = false;
    }

    // OLED Telemetry Strip
    $('#pctReadout').textContent = total ? String(pct).padStart(2, '0') : (state.previewSpin ? '33' : '00');
    $('#pctUnit').textContent = total ? '%' : (state.previewSpin ? '⅓' : '%');
    $('#slotStat').textContent = `${Math.min(activeCount, state.slots)}/${state.slots}`;
    $('#countStat').textContent = `${doneCount}/${total}`;

    const speedJob = activeJobs.find((j) => j.speed);
    $('#speedStat').textContent = speedJob ? speedJob.speed : (isRunning ? 'Syncing' : '—');

    if (isRunning) {
      const lead = activeJobs[0];
      const phase = lead.status === 'resolving' ? 'RESOLVING LINK'
        : lead.status === 'converting' ? `MASTERING · ${lead.fmt.toUpperCase()}`
        : lead.status === 'downloading' ? 'CUTTING AUDIO GROOVE'
        : 'QUEUED IN CHANNELS';
      $('#deckState').textContent = phase;
      $('#deckNow').textContent = lead.title;
    } else if (state.previewSpin) {
      $('#deckState').textContent = 'PLATTER TEST · QUARTZ LOCKED';
      $('#deckNow').textContent = 'Direct-drive motor spinning at 33⅓ RPM';
    } else if (total > 0) {
      const failedCount = jobs.filter((j) => j.status === 'error').length;
      $('#deckState').textContent = failedCount && !doneCount ? 'SESSION FAILED' : 'SESSION COMPLETE';
      $('#deckNow').textContent = failedCount
        ? `${doneCount} saved · ${failedCount} failed`
        : `${doneCount} ${doneCount === 1 ? 'track' : 'tracks'} pressed to disk`;
    } else {
      $('#deckState').textContent = 'STANDBY · READY TO CUT';
      $('#deckNow').textContent = 'Drop songs or a playlist to begin';
    }
  }

  // ---------- Queue Rendering ----------
  function statusCopy(j) {
    switch (j.status) {
      case 'resolving': return 'Reading link & playlist metadata…';
      case 'queued': return 'Waiting for open channel…';
      case 'downloading':
        return `Downloading ${Math.round(j.progress || 0)}%` + (j.speed ? ` · ${j.speed}` : '');
      case 'converting': return `Mastering ${j.fmt.toUpperCase()} & embedding cover art…`;
      case 'done': return 'Saved with cover art & tags';
      case 'canceled': return 'Canceled';
      default: return 'Failed: ' + (j.error || 'Unknown error');
    }
  }

  function renderQueue(jobs) {
    state.jobs = jobs;
    const ul = $('#queueList');
    const existingIds = new Set(jobs.map((j) => j.id));

    [...ul.children].forEach((li) => {
      if (!existingIds.has(li.dataset.id)) li.remove();
    });

    jobs.forEach((j) => {
      let li = ul.querySelector(`li[data-id="${j.id}"]`);
      if (!li) {
        li = document.createElement('li');
        li.dataset.id = j.id;
        li.innerHTML =
          '<div class="job-art"></div>' +
          '<div class="job-body">' +
            '<div class="job-title-line"><span class="job-title"></span><span class="fmt-pill"></span></div>' +
            '<div class="job-bar"><i></i></div>' +
            '<div class="job-meta"><span class="job-status"></span><span class="job-artist"></span></div>' +
          '</div>' +
          '<div class="job-actions"></div>';
        ul.append(li);
      }

      li.className = `job-card ${j.status}`;
      const titleEl = li.querySelector('.job-title');
      titleEl.textContent = j.title;
      titleEl.title = j.title;

      const fmtPill = li.querySelector('.fmt-pill');
      fmtPill.textContent = LOSSLESS_FMTS.has(j.fmt)
        ? j.fmt.toUpperCase()
        : `${j.fmt.toUpperCase()} ${j.quality}k`;

      li.querySelector('.job-bar i').style.width = `${Math.max(0, Math.min(100, j.progress || 0))}%`;
      li.querySelector('.job-status').textContent = statusCopy(j);
      li.querySelector('.job-artist').textContent = j.artist || '';

      // Update artwork only when URL changes
      const thumb = resolveThumb(j);
      const artBox = li.querySelector('.job-art');
      if (artBox.dataset.thumb !== thumb) {
        artBox.dataset.thumb = thumb;
        attachCover(artBox, thumb, j.title);
      }

      // Action buttons by state
      const acts = li.querySelector('.job-actions');
      const actMode = ACTIVE_STATES.has(j.status) ? 'active' : j.status;
      if (acts.dataset.mode !== actMode) {
        acts.dataset.mode = actMode;
        acts.replaceChildren();
        if (ACTIVE_STATES.has(j.status)) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mini-ico-btn cancel';
          btn.title = 'Cancel track';
          btn.setAttribute('aria-label', 'Cancel track');
          btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
          btn.onclick = () => api('cancel', { id: j.id }).then(() => pollJobs());
          acts.append(btn);
        } else if (j.status === 'done') {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mini-ico-btn';
          btn.title = 'Open output folder';
          btn.setAttribute('aria-label', 'Open output folder');
          btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
          btn.onclick = () => api('open', { dir: j.dir });
          acts.append(btn);
        } else {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mini-ico-btn';
          btn.title = 'Retry download';
          btn.setAttribute('aria-label', 'Retry download');
          btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
          btn.onclick = async () => {
            if (await api('add', { items: [j.query], fmt: j.fmt, quality: j.quality, dir: j.dir })) {
              toast(`Re-queued “${j.title}”.`, 'ok');
              pollJobs();
            }
          };
          acts.append(btn);
        }
      }
    });

    const activeCount = jobs.filter((j) => ACTIVE_STATES.has(j.status)).length;
    const finishedCount = jobs.filter((j) => !ACTIVE_STATES.has(j.status)).length;
    const failedCount = jobs.filter((j) => j.status === 'error').length;

    $('#emptyRack').hidden = jobs.length > 0;
    $('#cancelAllBtn').hidden = activeCount === 0;
    $('#clearDoneBtn').hidden = finishedCount === 0;
    $('#retryFailedBtn').hidden = failedCount === 0;

    const badge = $('#navQueueCount');
    badge.hidden = activeCount === 0;
    badge.textContent = String(activeCount);

    updateTurntable(jobs);
  }

  $('#cancelAllBtn').addEventListener('click', async () => {
    if (await api('cancel-all', {})) {
      toast('Canceled active downloads.', 'info');
      pollJobs();
    }
  });

  $('#clearDoneBtn').addEventListener('click', async () => {
    if (await api('clear', {})) pollJobs();
  });

  $('#retryFailedBtn').addEventListener('click', async () => {
    const failed = state.jobs.filter((j) => j.status === 'error');
    if (!failed.length) return;
    let ok = 0;
    for (const j of failed) {
      if (await api('add', { items: [j.query], fmt: j.fmt, quality: j.quality, dir: j.dir })) ok++;
    }
    if (ok) {
      toast(`Re-queued ${ok} failed ${ok === 1 ? 'track' : 'tracks'}.`, 'ok');
      pollJobs();
    }
  });

  async function pollJobs() {
    const data = await api('jobs');
    if (!data) return;
    updateEngineLed(true, data.ffmpeg);
    if (typeof data.slots === 'number') state.slots = data.slots;
    if (!$('#dir').value) {
      $('#dir').value = loadPref('solco-dir', '') || data.dir || '';
    }
    renderQueue(data.jobs || []);
  }

  // ---------- Record Crate (History Archive) ----------
  function syncLayoutButtons() {
    $$('#layoutToggle button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.layout === state.layout));
    });
    $('#crateGrid').hidden = state.layout !== 'grid';
    $('#ledgerList').hidden = state.layout !== 'list';
  }
  syncLayoutButtons();

  $('#layoutToggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-layout]');
    if (!btn) return;
    state.layout = btn.dataset.layout;
    savePref('solco-studio-layout', state.layout);
    state.histSig = '';
    syncLayoutButtons();
    renderHistory(state.history);
  });

  $('#fmtFilters').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-fmt]');
    if (!btn) return;
    state.histFmt = btn.dataset.fmt;
    $$('#fmtFilters button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
    state.histSig = '';
    renderHistory(state.history);
  });

  $('#histSearch').addEventListener('input', () => {
    state.histSig = '';
    renderHistory(state.history);
  });

  function updateHistoryStats(hist) {
    const saved = hist.filter((x) => x.status === 'done');
    $('#statSaved').textContent = String(saved.length);

    if (hist.length) {
      const counts = {};
      hist.forEach((x) => {
        const f = (x.fmt || 'mp3').toUpperCase();
        counts[f] = (counts[f] || 0) + 1;
      });
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      $('#statCodec').textContent = top ? top[0] : '—';
      $('#statRate').textContent = `${Math.round((saved.length / hist.length) * 100)}%`;
      $('#statLatest').textContent = formatRelativeDate(hist[0].at);
    } else {
      $('#statCodec').textContent = '—';
      $('#statRate').textContent = '—';
      $('#statLatest').textContent = '—';
    }

    const badge = $('#navHistCount');
    badge.hidden = hist.length === 0;
    badge.textContent = String(hist.length);
  }

  async function requeueHistoryItem(x) {
    if (await api('add', { items: [x.query], fmt: x.fmt, quality: x.quality, dir: x.dir })) {
      toast(`Added “${x.title}” to the Cutting Deck.`, 'ok');
      pollJobs();
    }
  }

  async function deleteHistoryItem(x) {
    if (await api('history/delete', { id: x.id })) {
      state.histSig = '';
      toast('Removed from archive.', 'info');
      loadHistory();
    }
  }

  function renderHistory(hist) {
    updateHistoryStats(hist);

    const q = $('#histSearch').value.trim().toLowerCase();
    const rows = hist.filter((x) => {
      if (state.histFmt !== 'all' && (x.fmt || '').toLowerCase() !== state.histFmt) return false;
      if (!q) return true;
      return (x.title || '').toLowerCase().includes(q)
        || (x.artist || '').toLowerCase().includes(q)
        || (x.query || '').toLowerCase().includes(q)
        || (x.fmt || '').toLowerCase().includes(q);
    });

    const sig = `${state.layout}|${state.histFmt}|${q}|` + rows.map((r) => r.id).join(',');
    if (sig === state.histSig) return;
    state.histSig = sig;

    const empty = $('#emptyCrate');
    if (!rows.length) {
      $('#crateGrid').replaceChildren();
      $('#ledgerList').replaceChildren();
      empty.hidden = false;
      $('#emptyCrateTitle').textContent = hist.length ? 'No matching pressings found.' : 'Your record crate is empty.';
      $('#emptyCrateSub').textContent = hist.length
        ? 'Try clearing your search filter or switching codec filters.'
        : 'Finished pressings will be archived here with one-click re-download and folder access.';
      return;
    }
    empty.hidden = true;

    if (state.layout === 'grid') {
      const grid = $('#crateGrid');
      grid.replaceChildren();
      rows.forEach((x) => {
        const card = document.createElement('article');
        card.className = 'sleeve-card';

        const cover = document.createElement('div');
        cover.className = 'sleeve-cover';
        attachCover(cover, resolveThumb(x), x.title);

        const badges = document.createElement('div');
        badges.className = 'sleeve-badges';
        const fmtTag = document.createElement('span');
        fmtTag.className = 'sleeve-fmt';
        fmtTag.textContent = LOSSLESS_FMTS.has(x.fmt)
          ? (x.fmt || 'mp3').toUpperCase()
          : `${(x.fmt || 'mp3').toUpperCase()} · ${x.quality || '320'}k`;
        const dot = document.createElement('span');
        dot.className = 'sleeve-status-dot' + (x.status === 'done' ? '' : ' bad');
        dot.title = x.status === 'done' ? 'Saved' : 'Failed';
        badges.append(fmtTag, dot);
        cover.append(badges);

        const info = document.createElement('div');
        info.className = 'sleeve-info';
        const title = document.createElement('div');
        title.className = 'sleeve-title';
        title.textContent = x.title;
        title.title = x.title;
        const sub = document.createElement('div');
        sub.className = 'sleeve-sub';
        const dateSpan = document.createElement('span');
        dateSpan.textContent = formatRelativeDate(x.at);
        const artistSpan = document.createElement('span');
        artistSpan.textContent = x.artist || (x.status === 'done' ? 'Saved' : 'Failed');
        sub.append(artistSpan, dateSpan);
        info.append(title, sub);

        if (x.status !== 'done' && x.error) {
          const err = document.createElement('div');
          err.className = 'sleeve-err';
          err.textContent = x.error;
          err.title = x.error;
          info.append(err);
        }

        const foot = document.createElement('div');
        foot.className = 'sleeve-foot';

        const againBtn = document.createElement('button');
        againBtn.type = 'button';
        againBtn.className = 'text-act';
        againBtn.textContent = 'Queue again';
        againBtn.onclick = () => requeueHistoryItem(x);

        const rightBtns = document.createElement('div');
        rightBtns.style.display = 'flex';
        rightBtns.style.gap = '10px';

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'text-act';
        openBtn.textContent = 'Folder';
        openBtn.onclick = () => api('open', { dir: x.dir });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'text-act del';
        delBtn.title = 'Remove entry from history';
        delBtn.textContent = '×';
        delBtn.onclick = () => deleteHistoryItem(x);

        rightBtns.append(openBtn, delBtn);
        foot.append(againBtn, rightBtns);
        card.append(cover, info, foot);
        grid.append(card);
      });
    } else {
      const ul = $('#ledgerList');
      ul.replaceChildren();
      let currentDay = '';

      rows.forEach((x) => {
        const d = new Date(x.at);
        const heading = Number.isNaN(d.getTime()) ? 'Archive' : dayHeading(d);
        if (heading !== currentDay) {
          currentDay = heading;
          const sep = document.createElement('li');
          sep.className = 'ledger-day';
          sep.textContent = heading;
          ul.append(sep);
        }

        const li = document.createElement('li');
        li.className = 'ledger-row';

        const thumb = document.createElement('div');
        thumb.className = 'ledger-thumb';
        attachCover(thumb, resolveThumb(x), x.title);

        const main = document.createElement('div');
        main.className = 'ledger-main';
        const title = document.createElement('div');
        title.className = 'ledger-title';
        title.textContent = x.title;
        title.title = x.title;

        const meta = document.createElement('div');
        meta.className = 'ledger-meta';

        const fmt = document.createElement('span');
        fmt.className = 'fmt-pill';
        fmt.textContent = (x.fmt || 'mp3').toUpperCase();

        const st = document.createElement('span');
        st.className = x.status === 'done' ? 'ok' : 'bad';
        st.textContent = x.status === 'done' ? 'Saved' : ('Failed: ' + (x.error || 'Error'));

        const tm = document.createElement('span');
        tm.textContent = Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        meta.append(fmt, st, tm);
        main.append(title, meta);

        const acts = document.createElement('div');
        acts.className = 'ledger-acts';

        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'text-act';
        again.textContent = 'Queue again';
        again.onclick = () => requeueHistoryItem(x);

        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'text-act';
        open.textContent = 'Open folder';
        open.onclick = () => api('open', { dir: x.dir });

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'text-act del';
        del.textContent = 'Remove';
        del.onclick = () => deleteHistoryItem(x);

        acts.append(again, open, del);
        li.append(thumb, main, acts);
        ul.append(li);
      });
    }
  }

  async function loadHistory() {
    const data = await api('history');
    if (!data) return;
    state.history = data.history || [];
    renderHistory(state.history);
  }

  // ---------- Custom Confirmation Modal ----------
  const modal = $('#confirmModal');
  function openModal() { modal.hidden = false; $('#modalCancel').focus(); }
  function closeModal() { modal.hidden = true; }

  $('#clearHistBtn').addEventListener('click', () => {
    if (!state.history.length) {
      toast('History is already empty.', 'info');
      return;
    }
    openModal();
  });
  $('#modalCancel').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  $('#modalConfirm').addEventListener('click', async () => {
    closeModal();
    if (await api('history/clear', {})) {
      state.histSig = '';
      toast('Download archive cleared.', 'info');
      loadHistory();
    }
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) {
      closeModal();
    } else if (e.key === '/' && state.view === 'crate' && document.activeElement !== $('#histSearch')) {
      e.preventDefault();
      $('#histSearch').focus();
    }
  });

  // ---------- Boot & Polling ----------
  refreshComposer();
  pollJobs();
  loadHistory();

  setInterval(pollJobs, 900);
  setInterval(() => {
    if (state.view === 'crate') loadHistory();
  }, 2500);
})();
