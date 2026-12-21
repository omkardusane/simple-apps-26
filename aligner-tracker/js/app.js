/* app.js — screens, interaction, rendering. */
(function () {
  'use strict';

  var C = window.Calc;
  var APP_VERSION = '1.3.0';
  var DEFAULTS = {
    patientName: '',
    username: '',
    targetHours: 22,
    startDate: C.dayKey(new Date()),
    totalTrays: 0,
    daysPerTray: 14
  };

  var S = { settings: {}, trays: [], sessions: [], overrides: {}, notes: [] };
  var view = 'today';
  var calMonth = new Date();
  var histRange = '30';
  var ticker = null;
  var pendingNoteTags = [];
  var editing = { session: null, tray: null, note: null, dayKey: null };

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ---------- storage ---------- */

  function load() {
    return Promise.all(window.Store.KEYS.map(function (k) { return window.Store.get(k); }))
      .then(function (vals) {
        S.settings = Object.assign({}, DEFAULTS, vals[0] || {});
        S.trays = vals[1] || [];
        S.sessions = vals[2] || [];
        S.overrides = vals[3] || {};
        S.notes = vals[4] || [];
      });
  }

  function save(key) {
    return window.Store.set(key, S[key]).catch(function () {
      toast('Could not save to this device');
    });
  }

  /* ---------- derived ---------- */

  function now() { return new Date(); }
  function todayKey() { return C.dayKey(now()); }
  function target() { return Number(S.settings.targetHours) || 22; }

  function openSession() {
    for (var i = S.sessions.length - 1; i >= 0; i--) {
      if (!S.sessions[i].inAt) return S.sessions[i];
    }
    return null;
  }

  function outByDay() { return C.outMinutesByDay(S.sessions, now()); }

  function seriesFor(fromKey, toKey) {
    return C.series({
      from: C.keyToDate(fromKey), to: C.keyToDate(toKey),
      sessions: S.sessions, overrides: S.overrides,
      startDate: S.settings.startDate, now: now()
    });
  }

  function sessionsOnDay(key) {
    return S.sessions.filter(function (s) {
      var per = C.sessionMinutesByDay(s, now());
      return Object.prototype.hasOwnProperty.call(per, key);
    }).sort(function (a, b) { return new Date(a.outAt) - new Date(b.outAt); });
  }

  function currentTray() {
    return C.trayProgress(S.trays, now(), S.settings.daysPerTray);
  }

  function fmtTime(d) {
    return new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  function fmtDay(key) {
    return C.keyToDate(key).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  }

  /* ---------- toast ---------- */

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------- the 24-hour dial ---------- */

  function polar(cx, cy, r, deg) {
    var rad = (deg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function arcPath(cx, cy, r, fromDeg, toDeg) {
    if (toDeg - fromDeg >= 359.999) toDeg = fromDeg + 359.999;
    var a = polar(cx, cy, r, fromDeg), b = polar(cx, cy, r, toDeg);
    var large = (toDeg - fromDeg) > 180 ? 1 : 0;
    return 'M' + a.x.toFixed(2) + ' ' + a.y.toFixed(2) +
           ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + b.x.toFixed(2) + ' ' + b.y.toFixed(2);
  }

  function minutesToDeg(m) { return (m / 1440) * 360; }

  function renderDial() {
    var svg = $('dial');
    var cx = 120, cy = 120, r = 96, w = 15;
    var key = todayKey();
    var n = now();
    var elapsedFrom = 0;
    var startTs = new Date(S.settings.startDate).getTime();
    if (isFinite(startTs) && C.dayKey(startTs) === key) {
      elapsedFrom = (startTs - C.startOfDay(n).getTime()) / 60000;
    }
    var elapsedTo = (n - C.startOfDay(n)) / 60000;
    var manual = Object.prototype.hasOwnProperty.call(S.overrides, key);
    var worn = C.wornHours(key, { overrides: S.overrides, outByDay: outByDay(), startDate: S.settings.startDate, now: n });

    var parts = [];
    parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--mist)" stroke-width="' + w + '" opacity="0.45"/>');

    if (manual) {
      var frac = Math.max(0, Math.min(24, worn)) / 24;
      if (frac > 0) {
        parts.push('<path d="' + arcPath(cx, cy, r, 0, frac * 360) + '" fill="none" stroke="var(--worn)" stroke-width="' + w + '" stroke-linecap="butt"/>');
      }
    } else {
      if (elapsedTo > elapsedFrom) {
        parts.push('<path d="' + arcPath(cx, cy, r, minutesToDeg(elapsedFrom), minutesToDeg(elapsedTo)) + '" fill="none" stroke="var(--worn)" stroke-width="' + w + '"/>');
      }
      sessionsOnDay(key).forEach(function (s) {
        var from = new Date(s.outAt).getTime();
        var to = s.inAt ? new Date(s.inAt).getTime() : n.getTime();
        var dayStart = C.startOfDay(n).getTime();
        var a = Math.max(0, (from - dayStart) / 60000);
        var b = Math.min(1440, (to - dayStart) / 60000);
        if (b > a) {
          parts.push('<path d="' + arcPath(cx, cy, r, minutesToDeg(a), minutesToDeg(b)) + '" fill="none" stroke="var(--out)" stroke-width="' + w + '"/>');
        }
      });
    }

    /* midnight mark and the current hour */
    var tick = polar(cx, cy, r, minutesToDeg(elapsedTo));
    var tickIn = polar(cx, cy, r - w / 2 - 5, minutesToDeg(elapsedTo));
    parts.push('<line x1="' + tickIn.x.toFixed(2) + '" y1="' + tickIn.y.toFixed(2) + '" x2="' + tick.x.toFixed(2) + '" y2="' + tick.y.toFixed(2) + '" stroke="var(--ink)" stroke-width="2" opacity="0.5"/>');

    parts.push('<text class="dial-centre" x="120" y="118" text-anchor="middle" font-size="46">' + C.fmtHours(worn) + '</text>');
    parts.push('<text class="dial-sub" x="120" y="140" text-anchor="middle" font-size="13">hours worn · goal ' + esc(target()) + '</text>');
    if (manual) {
      parts.push('<text class="dial-sub" x="120" y="158" text-anchor="middle" font-size="11">entered by hand</text>');
    }

    svg.innerHTML = '<title id="dialLabel">' + C.fmtHours(worn) + ' hours worn today of a ' + esc(target()) + ' hour goal</title>' + parts.join('');
  }

  /* ---------- today ---------- */

  function renderToday() {
    var key = todayKey();
    var n = now();
    var open = openSession();
    var obd = outByDay();
    var outMin = obd[key] || 0;
    var rows = sessionsOnDay(key);

    renderDial();

    $('outToday').textContent = outMin ? C.fmtDuration(outMin) : '0m';
    $('removalCount').textContent = String(rows.length);

    var tp = currentTray();
    $('trayShort').textContent = tp ? ('#' + tp.tray.n) : '—';

    /* notice: overdue tray change, or no tray set up yet */
    var notice = '';
    if (!S.trays.length) {
      notice = '<div class="notice">No trays yet. Open <strong>Trays</strong> to record which one you are wearing, so wear time can be tied to a stage.</div>';
    } else if (tp && tp.overdue) {
      notice = '<div class="notice">Tray ' + esc(tp.tray.n) + ' is on day ' + esc(tp.dayOf) + ' of ' + esc(tp.plannedDays) +
        '. It was due to change on ' + esc(fmtDay(tp.changeDue)) + '.</div>';
    }
    $('todayNotice').innerHTML = notice;

    /* removals list */
    if (!rows.length) {
      $('todayRows').innerHTML = '<p class="empty">Nothing logged today. Tap the button below each time the trays come out.</p>';
    } else {
      $('todayRows').innerHTML = '<div class="rows">' + rows.map(function (s) {
        var mins = (s.inAt ? new Date(s.inAt) : n) - new Date(s.outAt);
        mins = mins / 60000;
        return '<div class="row">' +
          '<div class="grow"><span class="when">' + esc(fmtTime(s.outAt)) + '</span>' +
          (s.inAt ? ' <span class="muted">to</span> <span class="when">' + esc(fmtTime(s.inAt)) + '</span>' : ' <span class="muted">— still out</span>') +
          (s.reason ? '<div class="sub">' + esc(s.reason) + '</div>' : '') +
          '</div>' +
          '<div class="nowrap small muted">' + esc(C.fmtDuration(mins)) + '</div>' +
          '<button class="linkbtn" type="button" data-edit-session="' + esc(s.id) + '">Edit</button>' +
          '<button class="linkbtn danger" type="button" data-del-session="' + esc(s.id) + '">Delete</button>' +
          '</div>';
      }).join('') + '</div>';
    }

    /* action button */
    var btn = $('toggleWear');
    if (open) {
      var outFor = (n - new Date(open.outAt)) / 60000;
      btn.className = 'action loud';
      btn.innerHTML = 'Put trays back in <span class="ticker">' + esc(C.fmtDuration(outFor)) + '</span>';
    } else {
      btn.className = 'action';
      btn.innerHTML = 'Take trays out';
    }

    /* 14-day sparkline */
    var from = C.dayKey(C.addDays(C.startOfDay(n), -13));
    $('sparkWrap').innerHTML = barsHtml(seriesFor(from, key), { labels: 'ends' });
  }

  function barsHtml(rows, opts) {
    opts = opts || {};
    if (!rows.length) return '<p class="empty">No days to show yet.</p>';
    var t = target();
    var bars = rows.map(function (r) {
      var h = Math.max(0, Math.min(24, r.hours));
      var cls = r.unlogged || r.future ? 'bar none' : (h + 0.0001 < t ? 'bar under' : 'bar');
      /* A day with nothing logged gets a stub, never a full bar that reads as 24 h. */
      var pct = (r.future || r.unlogged) ? 6 : Math.max(2, (h / 24) * 100);
      var titleTxt = fmtDay(r.key) + ' — ' + (r.future ? 'upcoming' : (r.unlogged ? 'nothing logged' : C.fmtHours(h) + ' h'));
      return '<div class="' + cls + '" style="height:' + pct.toFixed(1) + '%" title="' + esc(titleTxt) + '"></div>';
    }).join('');
    var axis = '';
    if (opts.labels === 'ends') {
      axis = '<div class="bars-axis"><span>' + esc(fmtDay(rows[0].key)) + '</span><span>' +
        esc(rows.length > 1 ? fmtDay(rows[rows.length - 1].key) : '') + '</span></div>';
    }
    return '<div class="bars">' + bars + '</div>' + axis;
  }

  /* ---------- history ---------- */

  function renderHistory() {
    var key = todayKey();
    var n = now();
    var t = target();

    function avgOver(days) {
      var rows = seriesFor(C.dayKey(C.addDays(C.startOfDay(n), -(days - 1))), key);
      return C.average(rows);
    }

    var a7 = avgOver(7), a30 = avgOver(30);
    var last30 = seriesFor(C.dayKey(C.addDays(C.startOfDay(n), -29)), key);
    var scored = last30.filter(function (r) { return !r.future && !r.unlogged && !r.partial; });
    var atGoal = scored.filter(function (r) { return r.hours + 0.0001 >= t; }).length;
    var missing = last30.filter(function (r) { return r.unlogged; }).length;

    $('summaryGrid').innerHTML =
      stat(a7 === null ? '—' : C.fmtHours(a7), '7-day average', a7 !== null && a7 < t) +
      stat(a30 === null ? '—' : C.fmtHours(a30), '30-day average', a30 !== null && a30 < t) +
      stat(scored.length ? atGoal + '/' + scored.length : '—', 'days at goal', false);

    renderCalendar();

    var fromKey;
    if (histRange === 'all') {
      fromKey = C.dayKey(new Date(S.settings.startDate));
      if (C.keyToDate(fromKey) > C.keyToDate(key)) fromKey = key;
    } else {
      fromKey = C.dayKey(C.addDays(C.startOfDay(n), -(Number(histRange) - 1)));
    }
    var rows = seriesFor(fromKey, key);
    var avg = C.average(rows);
    $('historyBars').innerHTML = barsHtml(rows, { labels: 'ends' }) +
      '<p class="small muted" style="margin:0.7rem 0 0">' +
      (avg === null ? 'Not enough logged days to average yet.' :
        'Average ' + C.fmtHours(avg) + ' h across ' + rows.filter(function (r) { return !r.future && !r.unlogged && !r.partial; }).length + ' complete logged days.') +
      (missing ? ' ' + missing + ' of the last 30 days have nothing logged.' : '') +
      '</p>';
  }

  function stat(value, label, warn) {
    return '<div class="cellstat"><span class="n' + (warn ? ' warn' : '') + '">' + esc(value) + '</span><span class="l">' + esc(label) + '</span></div>';
  }

  function renderCalendar() {
    var y = calMonth.getFullYear(), m = calMonth.getMonth();
    var first = new Date(y, m, 1);
    var last = new Date(y, m + 1, 0);
    $('monthLabel').textContent = first.toLocaleDateString([], { month: 'long', year: 'numeric' });

    var rows = seriesFor(C.dayKey(first), C.dayKey(last));
    var byKey = {};
    rows.forEach(function (r) { byKey[r.key] = r; });

    var dows = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var html = dows.map(function (d) { return '<div class="dow">' + d + '</div>'; }).join('');
    var lead = (first.getDay() + 6) % 7; /* weeks start Monday */
    for (var i = 0; i < lead; i++) html += '<div class="cell blank"></div>';

    var t = target();
    for (var d = 1; d <= last.getDate(); d++) {
      var key = C.dayKey(new Date(y, m, d));
      var r = byKey[key];
      var cls = ['cell'];
      var fillPct = 0;
      var label = '—';
      if (r) {
        if (r.future) { cls.push('future'); label = ''; }
        else if (r.unlogged) { cls.push('unlogged'); label = '–'; }
        else {
          /* Days cluster between 18 and 24 hours, so a 0-24 scale flattens them.
             Measuring from 12 h up makes a two-hour difference visible. */
          fillPct = Math.max(0, Math.min(100, ((r.hours - 12) / 12) * 100));
          if (r.hours > 0) fillPct = Math.max(fillPct, 4);
          /* A day still in progress has not missed the goal yet. */
          if (!r.partial && r.hours + 0.0001 < t) cls.push('under');
          if (r.partial) cls.push('partial');
          label = C.fmtHours(r.hours);
        }
        if (r.manual) cls.push('manual');
      }
      if (key === todayKey()) cls.push('today');
      html += '<button class="' + cls.join(' ') + '" type="button" data-day="' + key + '" aria-label="' + esc(fmtDay(key) + ' ' + label) + '">' +
        '<span class="fill" style="height:' + fillPct.toFixed(1) + '%"></span>' +
        '<span class="num">' + d + '</span>' +
        '<span class="hrs">' + esc(label) + '</span>' +
        '</button>';
    }
    $('calGrid').innerHTML = html;
  }

  /* ---------- trays ---------- */

  function trayAverage(tray) {
    var startKey = C.dayKey(new Date(tray.startDate));
    var sorted = S.trays.slice().sort(function (a, b) { return new Date(a.startDate) - new Date(b.startDate); });
    var idx = sorted.findIndex(function (x) { return x.id === tray.id; });
    var endKey = todayKey();
    if (idx > -1 && sorted[idx + 1]) {
      endKey = C.dayKey(C.addDays(C.startOfDay(new Date(sorted[idx + 1].startDate)), -1));
    }
    if (C.keyToDate(endKey) > C.keyToDate(todayKey())) endKey = todayKey();
    if (C.keyToDate(startKey) > C.keyToDate(endKey)) return null;
    return C.average(seriesFor(startKey, endKey));
  }

  function renderTrays() {
    var tp = currentTray();
    var total = Number(S.settings.totalTrays) || 0;

    if (!tp) {
      $('currentTray').innerHTML = '<h2>No tray recorded</h2>' +
        '<p class="small muted" style="margin:0">Add the tray you are wearing now and the date you started it. Wear time is tracked either way — this just ties it to a stage.</p>';
      $('advanceTray').textContent = 'Add the tray I am wearing';
    } else {
      var avg = trayAverage(tp.tray);
      $('currentTray').innerHTML =
        '<h2>Tray ' + esc(tp.tray.n) + (total ? ' of ' + esc(total) : '') + '</h2>' +
        '<div class="statusline' + (tp.tray.note ? '' : ' last') + '" style="margin-top:0.5rem">' +
          '<div><div class="k">Day</div><div class="v">' + esc(tp.dayOf) + ' of ' + esc(tp.plannedDays) + '</div></div>' +
          '<div><div class="k">Change due</div><div class="v' + (tp.overdue ? ' warn' : '') + '">' + esc(fmtDay(tp.changeDue)) + '</div></div>' +
          '<div><div class="k">Average wear</div><div class="v">' + esc(avg === null ? '—' : C.fmtHours(avg) + ' h') + '</div></div>' +
        '</div>' +
        (tp.tray.note ? '<p class="small muted" style="margin:0">' + esc(tp.tray.note) + '</p>' : '') +
        (total && tp.tray.n >= total ? '<p class="small muted" style="margin:0.5rem 0 0">This is the last tray in the plan.</p>' : '');
      $('advanceTray').textContent = 'Start tray ' + (Number(tp.tray.n) + 1);
    }

    var sorted = S.trays.slice().sort(function (a, b) { return new Date(b.startDate) - new Date(a.startDate); });
    if (!sorted.length) {
      $('trayRows').innerHTML = '<p class="empty">No trays recorded yet.</p>';
      return;
    }
    $('trayRows').innerHTML = '<div class="rows">' + sorted.map(function (tr) {
      var avg = trayAverage(tr);
      return '<div class="row">' +
        '<div class="grow"><span class="when">Tray ' + esc(tr.n) + '</span>' +
        '<div class="sub">from ' + esc(fmtDay(C.dayKey(new Date(tr.startDate)))) +
        (avg === null ? '' : ' · ' + esc(C.fmtHours(avg)) + ' h average') +
        (tr.note ? ' · ' + esc(tr.note) : '') + '</div></div>' +
        '<button class="linkbtn" type="button" data-edit-tray="' + esc(tr.id) + '">Edit</button>' +
        '<button class="linkbtn danger" type="button" data-del-tray="' + esc(tr.id) + '">Delete</button>' +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---------- notes ---------- */

  function renderNotes() {
    var sorted = S.notes.slice().sort(function (a, b) { return b.date.localeCompare(a.date) || b.id.localeCompare(a.id); });
    if (!sorted.length) {
      $('noteRows').innerHTML = '<p class="empty">No notes yet. Record how the trays feel, so the next appointment is not from memory.</p>';
      return;
    }
    $('noteRows').innerHTML = '<div class="rows">' + sorted.map(function (nt) {
      return '<div class="row">' +
        '<div class="grow"><span class="when">' + esc(fmtDay(nt.date)) + '</span>' +
        (nt.tags && nt.tags.length ? '<div class="sub">' + esc(nt.tags.join(' · ')) + '</div>' : '') +
        (nt.text ? '<div class="sub" style="color:var(--ink)">' + esc(nt.text) + '</div>' : '') +
        '</div>' +
        '<button class="linkbtn" type="button" data-edit-note="' + esc(nt.id) + '">Edit</button>' +
        '<button class="linkbtn danger" type="button" data-del-note="' + esc(nt.id) + '">Delete</button>' +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---------- render all ---------- */

  function render() {
    var nm = (S.settings.patientName || '').trim();
    var tp = currentTray();
    $('whoLine').textContent = [nm, tp ? 'tray ' + tp.tray.n : null].filter(Boolean).join(' · ') ||
      'Set up in Settings';

    ['today', 'history', 'trays', 'notes'].forEach(function (v) {
      $('view-' + v).hidden = (v !== view);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.setAttribute('aria-selected', String(b.dataset.view === view));
    });
    $('actionBar').hidden = (view !== 'today');

    if (view === 'today') renderToday();
    if (view === 'history') renderHistory();
    if (view === 'trays') renderTrays();
    if (view === 'notes') renderNotes();

    manageTicker();
  }

  function manageTicker() {
    var needed = !!openSession() && view === 'today' && !document.hidden;
    if (needed && !ticker) {
      ticker = setInterval(function () {
        if (view === 'today') renderToday();
      }, 1000);
    } else if (!needed && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  }

  /* ---------- actions ---------- */

  function toggleWear() {
    var open = openSession();
    if (open) {
      open.inAt = new Date().toISOString();
      save('sessions').then(function () {
        var mins = (new Date(open.inAt) - new Date(open.outAt)) / 60000;
        toast('Back in after ' + C.fmtDuration(mins));
        render();
      });
    } else {
      S.sessions.push({ id: uid(), outAt: new Date().toISOString(), inAt: null, reason: '' });
      save('sessions').then(function () {
        toast('Trays out — the clock is running');
        render();
      });
    }
  }

  /* ---------- quick recall: answer from memory instead of typing hours ---------- */

  var RECALL = [
    { id: 'woke', q: 'Woke up', opts: [['in', 'With them in', 0], ['out', 'Without them', 7]] },
    { id: 'bfast', q: 'Breakfast', opts: [['in', 'Kept in', 0], ['short', 'Breakfast', 1], ['long', 'Brunch', 4]] },
    { id: 'noon', q: 'Noon', opts: [['in', 'Kept in', 0], ['short', 'Short break', 1], ['long', 'Long break', 3]] },
    { id: 'dinner', q: 'Dinner', opts: [['in', 'Kept in', 0], ['short', 'Quick dinner', 1], ['long', 'Dinner out', 4]] },
    { id: 'bed', q: 'Going to sleep', opts: [['in', 'Put them in', 0], ['forgot', 'Forgot', 1]] }
  ];
  var RECALL_DEFAULT = { woke: 'in', bfast: 'short', noon: 'short', dinner: 'short', bed: 'in' };
  var recallState = { answers: {}, exact: false };

  function recallStore() {
    if (!S.settings.recall || typeof S.settings.recall !== 'object') S.settings.recall = {};
    return S.settings.recall;
  }

  function recallHoursOut(answers) {
    return RECALL.reduce(function (sum, item) {
      var hit = item.opts.filter(function (o) { return o[0] === answers[item.id]; })[0];
      return sum + (hit ? hit[2] : 0);
    }, 0);
  }

  /* Start from the last day answered (habits repeat), and from last night's bedtime. */
  function recallGuess(key) {
    var store = recallStore();
    var earlier = Object.keys(store).filter(function (k) { return k < key; }).sort();
    var a = Object.assign({}, RECALL_DEFAULT, earlier.length ? store[earlier[earlier.length - 1]] : {});
    var d = C.keyToDate(key);
    d.setDate(d.getDate() - 1);
    var prev = store[C.dayKey(d)];
    a.woke = prev && prev.bed === 'forgot' ? 'out' : 'in';
    a.bed = 'in';
    return a;
  }

  function renderRecall() {
    var a = recallState.answers;
    $('recall').className = recallState.exact ? 'dim' : '';
    $('recall').innerHTML = RECALL.map(function (item) {
      return '<div class="recall-q"><div class="q">' + esc(item.q) + '</div><div class="opts" role="group" aria-label="' + esc(item.q) + '">' +
        item.opts.map(function (o) {
          var on = !recallState.exact && a[item.id] === o[0];
          return '<button class="chip" type="button" data-recall="' + item.id + '" data-v="' + o[0] + '" aria-pressed="' + on + '">' +
            esc(o[1]) + '<small>' + (o[2] ? '−' + o[2] + ' h' : 'worn') + '</small></button>';
        }).join('') + '</div></div>';
    }).join('');

    var key = editing.dayKey;
    var typed = $('formDay').hours.value;
    var worn = recallState.exact ? Math.max(0, Math.min(24, Number(typed) || 0)) : Math.max(0, 24 - recallHoursOut(a));
    var html = recallState.exact
      ? 'Using the hours you typed: <b>' + C.fmtHours(worn) + ' h</b>'
      : 'About <b class="' + (worn < target() ? 'low' : '') + '">' + C.fmtHours(worn) + ' h</b> worn · goal ' + esc(target());
    var notes = [];
    var logged = sessionsOnDay(key).length;
    if (logged) notes.push('Saving replaces the total from the ' + logged + ' removal' + (logged === 1 ? '' : 's') + ' timed on this day.');
    if (key === todayKey()) notes.push('Today is still running, so this is a guess for the whole day.');
    if (!recallState.exact && a.bed === 'forgot') notes.push('The night itself counts on the next day, under “Woke up”.');
    $('recallTotal').innerHTML = html + (notes.length ? '<span class="small">' + esc(notes.join(' ')) + '</span>' : '');
  }

  /* ---------- dialogs ---------- */

  function openDialog(el) {
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
  }

  function wireCloseButtons() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
      b.addEventListener('click', function () { b.closest('dialog').close(); });
    });
  }

  var confirmAction = null;
  function askConfirm(title, body, fn) {
    $('confirmTitle').textContent = title;
    $('confirmBody').textContent = body;
    confirmAction = fn;
    openDialog($('dlgConfirm'));
  }

  function openSettings() {
    var f = $('formSettings');
    f.patientName.value = S.settings.patientName || '';
    f.username.value = S.settings.username || '';
    f.targetHours.value = S.settings.targetHours;
    f.startDate.value = C.dayKey(new Date(S.settings.startDate));
    f.totalTrays.value = S.settings.totalTrays || 0;
    f.daysPerTray.value = S.settings.daysPerTray || 14;
    openDialog($('dlgSettings'));
  }

  function openDay(key) {
    editing.dayKey = key;
    var n = now();
    var worn = C.wornHours(key, { overrides: S.overrides, outByDay: outByDay(), startDate: S.settings.startDate, now: n });
    var manual = Object.prototype.hasOwnProperty.call(S.overrides, key);
    $('dayTitle').textContent = fmtDay(key);
    var saved = recallStore()[key];
    $('daySub').textContent = manual
      ? 'Saved: ' + C.fmtHours(worn) + ' h worn. Tap to change.'
      : (sessionsOnDay(key).length
        ? C.fmtHours(worn) + ' h worn, from ' + sessionsOnDay(key).length + ' timed removals.'
        : 'Tap what you remember. No need for exact times.');
    recallState.exact = manual && !saved;
    recallState.answers = saved ? Object.assign({}, RECALL_DEFAULT, saved) : recallGuess(key);
    $('formDay').hours.value = recallState.exact ? S.overrides[key] : '';
    $('exactBox').open = recallState.exact;
    $('clearOverride').hidden = !manual;
    renderRecall();
    var rows = sessionsOnDay(key);
    $('daySessions').innerHTML = rows.length
      ? '<h2 style="margin-top:1.2rem;font-size:1rem">Removals</h2><div class="rows">' + rows.map(function (s) {
          var mins = ((s.inAt ? new Date(s.inAt) : n) - new Date(s.outAt)) / 60000;
          return '<div class="row"><div class="grow"><span class="when">' + esc(fmtTime(s.outAt)) + '</span>' +
            (s.inAt ? ' – <span class="when">' + esc(fmtTime(s.inAt)) + '</span>' : ' <span class="muted">still out</span>') +
            '</div><div class="small muted nowrap">' + esc(C.fmtDuration(mins)) + '</div>' +
            '<button class="linkbtn danger" type="button" data-del-session="' + esc(s.id) + '">Delete</button></div>';
        }).join('') + '</div>'
      : '<p class="empty">No removals logged on this day.</p>';
    openDialog($('dlgDay'));
  }

  function openSessionDialog(id, presetKey) {
    editing.session = id || null;
    var f = $('formSession');
    var s = id ? S.sessions.find(function (x) { return x.id === id; }) : null;
    $('sessionTitle').textContent = s ? 'Edit removal' : 'Add a removal';
    if (s) {
      var o = new Date(s.outAt);
      f.date.value = C.dayKey(o);
      f.outAt.value = String(o.getHours()).padStart(2, '0') + ':' + String(o.getMinutes()).padStart(2, '0');
      if (s.inAt) {
        var i = new Date(s.inAt);
        f.inAt.value = String(i.getHours()).padStart(2, '0') + ':' + String(i.getMinutes()).padStart(2, '0');
      } else f.inAt.value = '';
      f.reason.value = s.reason || '';
    } else {
      f.date.value = presetKey || todayKey();
      f.outAt.value = '';
      f.inAt.value = '';
      f.reason.value = '';
    }
    openDialog($('dlgSession'));
  }

  function openTrayDialog(id) {
    editing.tray = id || null;
    var f = $('formTray');
    var tr = id ? S.trays.find(function (x) { return x.id === id; }) : null;
    $('trayTitle').textContent = tr ? 'Edit tray' : 'New tray';
    if (tr) {
      f.n.value = tr.n;
      f.startDate.value = C.dayKey(new Date(tr.startDate));
      f.plannedDays.value = tr.plannedDays || S.settings.daysPerTray;
      f.note.value = tr.note || '';
    } else {
      var tp = currentTray();
      f.n.value = tp ? Number(tp.tray.n) + 1 : 1;
      f.startDate.value = todayKey();
      f.plannedDays.value = S.settings.daysPerTray || 14;
      f.note.value = '';
    }
    openDialog($('dlgTray'));
  }

  function openNoteDialog(id) {
    editing.note = id || null;
    var f = $('formNote');
    var nt = id ? S.notes.find(function (x) { return x.id === id; }) : null;
    $('noteTitle').textContent = nt ? 'Edit note' : 'New note';
    f.date.value = nt ? nt.date : todayKey();
    f.text.value = nt ? (nt.text || '') : '';
    pendingNoteTags = nt && nt.tags ? nt.tags.slice() : [];
    Array.prototype.forEach.call($('noteTags').querySelectorAll('.chip'), function (ch) {
      ch.setAttribute('aria-pressed', String(pendingNoteTags.indexOf(ch.dataset.tag) > -1));
    });
    openDialog($('dlgNote'));
  }

  /* ---------- export / import ---------- */

  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportCsv() {
    var startKey = C.dayKey(new Date(S.settings.startDate));
    var endKey = todayKey();
    if (C.keyToDate(startKey) > C.keyToDate(endKey)) startKey = endKey;
    var rows = seriesFor(startKey, endKey);
    var obd = outByDay();
    var head = ['date', 'hours_worn', 'goal_hours', 'met_goal', 'source', 'removals', 'minutes_out', 'tray', 'notes'];
    var t = target();
    var lines = [head.join(',')];
    rows.forEach(function (r) {
      if (r.future) return;
      var tp = C.trayProgress(S.trays, C.keyToDate(r.key), S.settings.daysPerTray);
      var dayNotes = S.notes.filter(function (nt) { return nt.date === r.key; })
        .map(function (nt) { return [(nt.tags || []).join(' '), nt.text].filter(Boolean).join(': '); }).join(' | ');
      var source = r.manual ? 'entered' : (r.unlogged ? 'not logged' : 'sessions');
      var cells = [
        r.key,
        r.unlogged ? '' : C.fmtHours(r.hours),
        t,
        r.unlogged ? '' : (r.hours + 0.0001 >= t ? 'yes' : 'no'),
        source,
        sessionsOnDay(r.key).length,
        Math.round(obd[r.key] || 0),
        tp ? tp.tray.n : '',
        dayNotes
      ];
      lines.push(cells.map(function (c) {
        c = String(c === null || c === undefined ? '' : c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(','));
    });
    var who = (S.settings.patientName || 'patient').replace(/[^\w.-]+/g, '-').toLowerCase();
    download('aligner-wear-' + who + '-' + endKey + '.csv', lines.join('\n'), 'text/csv');
    toast('CSV saved');
  }

  function exportJson() {
    var payload = {
      app: 'aligner-tracker', version: APP_VERSION, exportedAt: new Date().toISOString(),
      settings: S.settings, trays: S.trays, sessions: S.sessions, overrides: S.overrides, notes: S.notes
    };
    download('aligner-backup-' + (S.settings.username ? S.settings.username + '-' : '') + todayKey() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('Backup saved');
  }

  function importJson(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(String(reader.result)); }
      catch (e) { toast('That file is not valid JSON'); return; }
      if (!data || typeof data !== 'object' || !('sessions' in data || 'settings' in data)) {
        toast('That file is not an aligner backup');
        return;
      }
      askConfirm('Replace everything on this device?',
        'Restoring overwrites the wear log, trays and notes already here. This cannot be undone.',
        function () {
          S.settings = Object.assign({}, DEFAULTS, data.settings || {});
          S.trays = Array.isArray(data.trays) ? data.trays : [];
          S.sessions = Array.isArray(data.sessions) ? data.sessions : [];
          S.overrides = data.overrides && typeof data.overrides === 'object' ? data.overrides : {};
          S.notes = Array.isArray(data.notes) ? data.notes : [];
          Promise.all(window.Store.KEYS.map(save)).then(function () {
            toast('Backup restored');
            render();
          });
        });
    };
    reader.readAsText(file);
  }

  /* ---------- wiring ---------- */

  function wire() {
    wireCloseButtons();

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () { view = b.dataset.view; render(); });
    });

    $('toggleWear').addEventListener('click', toggleWear);
    $('openSettings').addEventListener('click', openSettings);
    $('addPastSession').addEventListener('click', function () { openSessionDialog(null, todayKey()); });
    $('setTodayHours').addEventListener('click', function () { openDay(todayKey()); });
    $('addNote').addEventListener('click', function () { openNoteDialog(null); });
    $('advanceTray').addEventListener('click', function () { openTrayDialog(null); });

    $('prevMonth').addEventListener('click', function () {
      calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar();
    });
    $('nextMonth').addEventListener('click', function () {
      calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar();
    });

    $('rangeChips').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      histRange = b.dataset.range;
      Array.prototype.forEach.call($('rangeChips').querySelectorAll('.chip'), function (c) {
        c.setAttribute('aria-pressed', String(c === b));
      });
      renderHistory();
    });

    $('noteTags').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      var on = b.getAttribute('aria-pressed') === 'true';
      b.setAttribute('aria-pressed', String(!on));
      var tag = b.dataset.tag;
      var i = pendingNoteTags.indexOf(tag);
      if (on && i > -1) pendingNoteTags.splice(i, 1);
      if (!on && i === -1) pendingNoteTags.push(tag);
    });

    /* delegated row actions */
    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-edit-session],[data-del-session],[data-edit-tray],[data-del-tray],[data-edit-note],[data-del-note],[data-day]');
      if (!el) return;
      var d = el.dataset;
      if (d.day) { openDay(d.day); return; }
      if (d.editSession) { openSessionDialog(d.editSession); return; }
      if (d.delSession) {
        askConfirm('Delete this removal?', 'The hours for that day will be recalculated.', function () {
          S.sessions = S.sessions.filter(function (s) { return s.id !== d.delSession; });
          save('sessions').then(function () { toast('Removal deleted'); render(); });
          var dayDlg = $('dlgDay');
          if (dayDlg.open) dayDlg.close();
        });
        return;
      }
      if (d.editTray) { openTrayDialog(d.editTray); return; }
      if (d.delTray) {
        askConfirm('Delete this tray?', 'Wear time stays; it just will not be tied to this stage.', function () {
          S.trays = S.trays.filter(function (x) { return x.id !== d.delTray; });
          save('trays').then(function () { toast('Tray deleted'); render(); });
        });
        return;
      }
      if (d.editNote) { openNoteDialog(d.editNote); return; }
      if (d.delNote) {
        askConfirm('Delete this note?', 'It will be gone from the export too.', function () {
          S.notes = S.notes.filter(function (x) { return x.id !== d.delNote; });
          save('notes').then(function () { toast('Note deleted'); render(); });
        });
      }
    });

    $('confirmGo').addEventListener('click', function () {
      $('dlgConfirm').close();
      if (confirmAction) { var f = confirmAction; confirmAction = null; f(); }
    });

    /* forms */
    $('formSettings').addEventListener('submit', function (e) {
      var f = e.target;
      S.settings.patientName = f.patientName.value.trim();
      S.settings.username = f.username.value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
      S.settings.targetHours = Math.max(1, Math.min(24, Number(f.targetHours.value) || 22));
      S.settings.startDate = f.startDate.value || todayKey();
      S.settings.totalTrays = Math.max(0, Number(f.totalTrays.value) || 0);
      S.settings.daysPerTray = Math.max(1, Number(f.daysPerTray.value) || 14);
      save('settings').then(function () { toast('Settings saved'); render(); });
    });

    $('formDay').addEventListener('submit', function (e) {
      var v = e.target.hours.value;
      var key = editing.dayKey;
      var store = recallStore();
      if (recallState.exact && v !== '') {
        S.overrides[key] = Math.max(0, Math.min(24, Number(v)));
        delete store[key];
      } else {
        S.overrides[key] = Math.max(0, 24 - recallHoursOut(recallState.answers));
        store[key] = Object.assign({}, recallState.answers);
      }
      Promise.all([save('overrides'), save('settings')]).then(function () {
        toast(fmtDay(key) + ' saved: ' + C.fmtHours(S.overrides[key]) + ' h');
        render();
      });
    });

    $('recall').addEventListener('click', function (e) {
      var b = e.target.closest('[data-recall]');
      if (!b) return;
      recallState.exact = false;
      $('formDay').hours.value = '';
      recallState.answers[b.dataset.recall] = b.dataset.v;
      renderRecall();
    });

    $('formDay').hours.addEventListener('input', function (e) {
      recallState.exact = e.target.value !== '';
      renderRecall();
    });

    $('clearOverride').addEventListener('click', function () {
      delete S.overrides[editing.dayKey];
      delete recallStore()[editing.dayKey];
      Promise.all([save('overrides'), save('settings')]).then(function () {
        toast('Entry cleared');
        $('dlgDay').close();
        render();
      });
    });

    $('formSession').addEventListener('submit', function (e) {
      var f = e.target;
      var day = f.date.value;
      if (!day || !f.outAt.value) return;
      var outAt = new Date(day + 'T' + f.outAt.value);
      var inAt = f.inAt.value ? new Date(day + 'T' + f.inAt.value) : null;
      /* a removal that ends before it starts crossed midnight */
      if (inAt && inAt <= outAt) inAt = new Date(inAt.getTime() + 86400000);
      var rec = editing.session ? S.sessions.find(function (x) { return x.id === editing.session; }) : null;
      if (rec) {
        rec.outAt = outAt.toISOString();
        rec.inAt = inAt ? inAt.toISOString() : null;
        rec.reason = f.reason.value.trim();
      } else {
        S.sessions.push({ id: uid(), outAt: outAt.toISOString(), inAt: inAt ? inAt.toISOString() : null, reason: f.reason.value.trim() });
      }
      save('sessions').then(function () { toast('Removal saved'); render(); });
    });

    $('formTray').addEventListener('submit', function (e) {
      var f = e.target;
      var rec = editing.tray ? S.trays.find(function (x) { return x.id === editing.tray; }) : null;
      var data = {
        n: Math.max(1, Number(f.n.value) || 1),
        startDate: f.startDate.value || todayKey(),
        plannedDays: Math.max(1, Number(f.plannedDays.value) || Number(S.settings.daysPerTray) || 14),
        note: f.note.value.trim()
      };
      if (rec) Object.assign(rec, data);
      else S.trays.push(Object.assign({ id: uid() }, data));
      save('trays').then(function () { toast('Tray ' + data.n + ' saved'); render(); });
    });

    $('formNote').addEventListener('submit', function (e) {
      var f = e.target;
      var text = f.text.value.trim();
      if (!text && !pendingNoteTags.length) { toast('Add a note or pick a tag'); return; }
      var rec = editing.note ? S.notes.find(function (x) { return x.id === editing.note; }) : null;
      var data = { date: f.date.value || todayKey(), text: text, tags: pendingNoteTags.slice() };
      if (rec) Object.assign(rec, data);
      else S.notes.push(Object.assign({ id: uid() }, data));
      save('notes').then(function () { toast('Note saved'); render(); });
    });

    /* data buttons */
    $('exportCsv').addEventListener('click', exportCsv);
    $('exportJson').addEventListener('click', exportJson);
    $('importJson').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) importJson(e.target.files[0]);
      e.target.value = '';
    });
    $('wipeData').addEventListener('click', function () {
      askConfirm('Erase everything?', 'The wear log, trays, notes and settings on this device will be deleted. Export a backup first if you want to keep it.', function () {
        S.settings = Object.assign({}, DEFAULTS);
        S.trays = []; S.sessions = []; S.overrides = {}; S.notes = [];
        Promise.all(window.Store.KEYS.map(save)).then(function () {
          toast('Everything erased');
          $('dlgSettings').close();
          render();
        });
      });
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && view === 'today') renderToday();
      manageTicker();
    });

    /* a day can roll over while the app sits open */
    setInterval(function () {
      if (!document.hidden) render();
    }, 60000);
  }

  /* ---------- boot ---------- */

  load().then(function () {
    $('appVersion').textContent = 'Aligner wear tracker ' + APP_VERSION + ' · works offline · data stays on this device';
    wire();
    render();
    if (!S.settings.patientName && !S.sessions.length && !S.trays.length) openSettings();
  }).catch(function (err) {
    document.body.innerHTML = '<div class="shell"><h1>Could not start</h1><p>' + esc(err && err.message) + '</p></div>';
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline install is optional */ });
    });
  }
})();
