/* viewer.js — clinician view. Reads an exported file in the browser and renders it.
   Nothing is sent anywhere; nothing is stored unless the clinician opts in per patient. */
(function () {
  'use strict';

  var C = window.Calc;
  var KEEP_KEY = 'viewer:kept';
  var patients = [];   /* [{pid, name, kept, data:{settings,trays,sessions,overrides,notes}, source}] */
  var active = null;

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  var confirmAction = null;
  function askConfirm(title, body, fn) {
    $('confirmTitle').textContent = title;
    $('confirmBody').textContent = body;
    confirmAction = fn;
    var d = $('dlgConfirm');
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
  }

  /* ---------- parsing ---------- */

  function pidFor(data, fallback) {
    var user = String(data.settings && data.settings.username || '').trim().toLowerCase();
    if (user) return 'u:' + user;   /* same username = same patient, whatever the file is called */
    var nm = (data.settings && data.settings.patientName || '').trim();
    var start = data.settings && data.settings.startDate || '';
    return (nm || fallback) + '|' + start;
  }

  function parseJson(text, filename) {
    var raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object') throw new Error('not an object');
    if (!('sessions' in raw) && !('settings' in raw) && !('overrides' in raw)) {
      throw new Error('not an aligner export');
    }
    var data = {
      settings: Object.assign({ patientName: '', targetHours: 22, startDate: null, totalTrays: 0, daysPerTray: 14 }, raw.settings || {}),
      trays: Array.isArray(raw.trays) ? raw.trays : [],
      sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
      overrides: raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {},
      notes: Array.isArray(raw.notes) ? raw.notes : []
    };
    if (!data.settings.startDate) data.settings.startDate = earliestDate(data);
    return { data: data, source: 'JSON backup', exportedAt: raw.exportedAt || null, filename: filename };
  }

  /* CSV from this app: date,hours_worn,goal_hours,met_goal,source,removals,minutes_out,tray,notes
     Only daily hours survive a CSV round trip, so they are loaded as typed hours. */
  function parseCsv(text, filename) {
    var rows = csvRows(text);
    if (!rows.length) throw new Error('empty csv');
    var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var iDate = head.indexOf('date');
    var iHours = head.indexOf('hours_worn');
    if (iDate === -1 || iHours === -1) throw new Error('needs date and hours_worn columns');
    var iGoal = head.indexOf('goal_hours'), iTray = head.indexOf('tray'), iNotes = head.indexOf('notes');

    var overrides = {}, trays = [], notes = [], goal = 22, seenTray = {};
    rows.slice(1).forEach(function (r) {
      if (!r[iDate]) return;
      var key = r[iDate].trim();
      var h = r[iHours] === undefined ? '' : String(r[iHours]).trim();
      if (h !== '') overrides[key] = Math.max(0, Math.min(24, Number(h)));
      if (iGoal > -1 && r[iGoal]) goal = Number(r[iGoal]) || goal;
      if (iTray > -1 && r[iTray] && !seenTray[r[iTray]]) {
        seenTray[r[iTray]] = true;
        trays.push({ id: 'csv-' + r[iTray], n: Number(r[iTray]), startDate: key, plannedDays: 14, note: '' });
      }
      if (iNotes > -1 && r[iNotes] && r[iNotes].trim()) {
        notes.push({ id: 'csv-n-' + key, date: key, tags: [], text: r[iNotes].trim() });
      }
    });
    var keys = Object.keys(overrides).sort();
    var data = {
      settings: { patientName: '', targetHours: goal, startDate: keys[0] || null, totalTrays: 0, daysPerTray: 14 },
      trays: trays, sessions: [], overrides: overrides, notes: notes
    };
    return { data: data, source: 'CSV (daily hours only)', exportedAt: null, filename: filename };
  }

  function csvRows(text) {
    var rows = [], row = [], field = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else q = false;
        } else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch !== '\r') field += ch;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  function earliestDate(data) {
    var all = [];
    data.sessions.forEach(function (s) { if (s.outAt) all.push(C.dayKey(new Date(s.outAt))); });
    Object.keys(data.overrides).forEach(function (k) { all.push(k); });
    data.trays.forEach(function (t) { if (t.startDate) all.push(C.dayKey(new Date(t.startDate))); });
    all.sort();
    return all[0] || C.dayKey(new Date());
  }

  function lastDate(data) {
    var all = [];
    data.sessions.forEach(function (s) { all.push(C.dayKey(new Date(s.inAt || s.outAt))); });
    Object.keys(data.overrides).forEach(function (k) { all.push(k); });
    all.sort();
    var last = all[all.length - 1];
    var today = C.dayKey(new Date());
    return (!last || last > today) ? today : last;
  }

  /* ---------- loading ---------- */

  function loadFiles(files) {
    var queue = Array.prototype.slice.call(files);
    var count = { added: 0, updated: 0, older: 0 }, failed = [];
    var step = function () {
      if (!queue.length) {
        var bits = [];
        if (count.added) bits.push(count.added + (count.added === 1 ? ' patient loaded' : ' patients loaded'));
        if (count.updated) bits.push(count.updated + ' updated to a newer file');
        if (count.older) bits.push(count.older + ' skipped, a newer file is already open');
        if (failed.length) bits.push('could not read ' + failed.join(', '));
        if (bits.length) toast(bits.join(' · '));
        render();
        return;
      }
      var f = queue.shift();
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result);
        try {
          var parsed = /\.csv$/i.test(f.name) ? parseCsv(text, f.name) : parseJson(text, f.name);
          count[addPatient(parsed, f.name)]++;
        } catch (e) {
          failed.push(f.name);
        }
        step();
      };
      reader.onerror = function () { failed.push(f.name); step(); };
      reader.readAsText(f);
    };
    step();
  }

  function addPatient(parsed, filename) {
    var fallback = filename.replace(/\.(json|csv)$/i, '');
    var pid = pidFor(parsed.data, fallback);
    var name = (parsed.data.settings.patientName || '').trim() || fallback;
    var existing = patients.findIndex(function (p) { return p.pid === pid; });
    if (existing > -1 && parsed.exportedAt && patients[existing].exportedAt &&
        new Date(parsed.exportedAt) < new Date(patients[existing].exportedAt)) {
      active = pid;
      return 'older';
    }
    var rec = {
      pid: pid, name: name, username: String(parsed.data.settings.username || '').trim().toLowerCase(), kept: existing > -1 ? patients[existing].kept : false,
      data: parsed.data, source: parsed.source, exportedAt: parsed.exportedAt, filename: filename
    };
    if (existing > -1) patients[existing] = rec; else patients.push(rec);
    active = pid;
    if (rec.kept) persistKept();
    return existing > -1 ? 'updated' : 'added';
  }

  function closePatient(pid) {
    var i = patients.findIndex(function (p) { return p.pid === pid; });
    if (i === -1) return;
    var p = patients[i];
    patients.splice(i, 1);
    if (active === pid) active = patients.length ? patients[Math.min(i, patients.length - 1)].pid : null;
    toast(p.kept ? p.name + ' closed. Still kept on this device.' : p.name + ' closed');
    render();
  }

  /* ---------- opt-in keeping ---------- */

  function persistKept() {
    var keep = patients.filter(function (p) { return p.kept; })
      .map(function (p) { return { pid: p.pid, name: p.name, username: p.username || '', data: p.data, source: p.source, exportedAt: p.exportedAt, filename: p.filename }; });
    return window.Store.set(KEEP_KEY, keep).catch(function () { toast('Could not keep on this device'); });
  }

  function loadKept() {
    return window.Store.get(KEEP_KEY).then(function (keep) {
      (keep || []).forEach(function (p) {
        patients.push({ pid: p.pid, name: p.name, username: p.username || '', kept: true, data: p.data, source: p.source, exportedAt: p.exportedAt, filename: p.filename });
      });
      if (patients.length) active = patients[0].pid;
    }).catch(function () { /* nothing kept */ });
  }

  /* ---------- rendering ---------- */

  function current() {
    return patients.find(function (p) { return p.pid === active; }) || null;
  }

  function render() {
    var any = patients.length > 0;
    $('dropzone').classList.toggle('slim', any);
    $('patientBar').hidden = !any;
    $('report').hidden = !any;
    if (!any) { $('patientBar').innerHTML = ''; $('report').innerHTML = ''; return; }

    $('patientBar').innerHTML = patients.map(function (p) {
      return '<span class="ptabwrap"><button class="ptab" type="button" data-pid="' + esc(p.pid) + '" aria-pressed="' + (p.pid === active) + '">' +
        esc(p.name) + (p.username ? ' <span class="uname">@' + esc(p.username) + '</span>' : '') +
        (p.kept ? ' <span class="kept" title="kept on this device">&#9679;</span>' : '') + '</button>' +
        '<button class="ptab-x" type="button" data-close-pid="' + esc(p.pid) + '" aria-label="Close ' + esc(p.name) + '" title="Close this file">&times;</button></span>';
    }).join('') +
      '<button class="ptab" type="button" id="closeAll" style="margin-left:auto">Close all</button>';

    renderReport(current());
  }

  function renderReport(p) {
    if (!p) { $('report').innerHTML = ''; return; }
    var d = p.data;
    var t = Number(d.settings.targetHours) || 22;
    var startKey = C.dayKey(new Date(d.settings.startDate));
    var endKey = lastDate(d);
    if (C.keyToDate(startKey) > C.keyToDate(endKey)) startKey = endKey;

    var rows = C.series({
      from: C.keyToDate(startKey), to: C.keyToDate(endKey),
      sessions: d.sessions, overrides: d.overrides, startDate: d.settings.startDate, now: new Date()
    });
    var scored = rows.filter(function (r) { return !r.future && !r.unlogged && !r.partial; });
    var avgAll = C.average(rows);
    var atGoal = scored.filter(function (r) { return r.hours + 0.0001 >= t; }).length;
    var unlogged = rows.filter(function (r) { return r.unlogged; }).length;
    var worst = scored.slice().sort(function (a, b) { return a.hours - b.hours; }).slice(0, 5);
    var last14 = rows.slice(-14);
    var avg14 = C.average(last14);

    var html = '';
    html += '<div class="report-head"><div>' +
      '<h2>' + esc(p.name) + (p.username ? ' <span class="uname">@' + esc(p.username) + '</span>' : '') + '</h2>' +
      '<div class="meta">' + esc(fmtDay(startKey)) + ' to ' + esc(fmtDay(endKey)) +
      ' · ' + rows.length + ' days · goal ' + esc(t) + ' h' +
      ' · ' + esc(p.source) + (p.exportedAt ? ' exported ' + esc(new Date(p.exportedAt).toLocaleDateString()) : '') +
      '</div></div>' +
      '<div class="head-actions"><button class="iconbtn" id="printReport" type="button">Print</button>' +
      '<button class="iconbtn" type="button" data-close-pid="' + esc(p.pid) + '">Close</button></div></div>';

    /* opt-in keep */
    html += '<div class="keeprow"><div class="grow">' +
      'Nothing is stored unless you ask. Keeping this patient saves their log in this browser on this computer.' +
      '</div><label class="switch"><input type="checkbox" id="keepToggle"' + (p.kept ? ' checked' : '') + '> Keep on this device</label>' +
      (p.kept ? '<button class="linkbtn danger" id="forgetPatient" type="button">Remove</button>' : '') +
      '</div>';

    html += '<div class="summary wide">' +
      stat(avgAll === null ? '—' : C.fmtHours(avgAll), 'average hours/day', avgAll !== null && avgAll < t) +
      stat(avg14 === null ? '—' : C.fmtHours(avg14), 'last 14 days', avg14 !== null && avg14 < t) +
      stat(scored.length ? Math.round(atGoal / scored.length * 100) + '%' : '—', 'days at goal', scored.length ? (atGoal / scored.length) < 0.8 : false) +
      stat(String(unlogged), 'days not logged', unlogged > 0) +
      stat(String(d.trays.length), 'trays recorded', false) +
      '</div>';

    if (unlogged) {
      html += '<div class="notice" style="margin-top:1rem">' + unlogged + ' of ' + rows.length +
        ' days have nothing logged. Those days are excluded from every average here rather than counted as full wear.</div>';
    }

    /* per-tray table */
    html += '<h2 class="block-title">By tray</h2>';
    if (!d.trays.length) {
      html += '<p class="empty">No trays were recorded in this export.</p>';
    } else {
      var sortedTrays = d.trays.slice().sort(function (a, b) { return new Date(a.startDate) - new Date(b.startDate); });
      html += '<table class="data"><thead><tr><th>Tray</th><th>From</th><th>Days</th><th style="text-align:right">Average</th><th style="text-align:right">At goal</th><th>Note</th></tr></thead><tbody>';
      sortedTrays.forEach(function (tr, i) {
        var from = C.dayKey(new Date(tr.startDate));
        var to = sortedTrays[i + 1] ? C.dayKey(C.addDays(C.startOfDay(new Date(sortedTrays[i + 1].startDate)), -1)) : endKey;
        if (C.keyToDate(to) > C.keyToDate(endKey)) to = endKey;
        if (C.keyToDate(from) > C.keyToDate(to)) return;
        var tRows = rows.filter(function (r) { return r.key >= from && r.key <= to; });
        var tScored = tRows.filter(function (r) { return !r.future && !r.unlogged && !r.partial; });
        var tAvg = C.average(tRows);
        var tGoal = tScored.filter(function (r) { return r.hours + 0.0001 >= t; }).length;
        html += '<tr>' +
          '<td>Tray ' + esc(tr.n) + '</td>' +
          '<td>' + esc(fmtDay(from)) + '</td>' +
          '<td class="num">' + tRows.length + '</td>' +
          '<td class="num' + (tAvg !== null && tAvg < t ? ' warn' : '') + '">' + esc(tAvg === null ? '—' : C.fmtHours(tAvg)) + '</td>' +
          '<td class="num">' + (tScored.length ? tGoal + '/' + tScored.length : '—') + '</td>' +
          '<td>' + esc(tr.note || '') + '</td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }

    /* daily chart */
    html += '<h2 class="block-title">Every day</h2><div class="panel">' + barsHtml(rows, t) +
      '<p class="small muted" style="margin:0.7rem 0 0">Ochre bars fall short of the ' + esc(t) + ' hour goal. Pale bars are days with nothing logged.</p></div>';

    /* months */
    html += '<h2 class="block-title">Month by month</h2><div class="monthgrid">' + monthsHtml(rows, t) + '</div>';

    /* lowest days */
    if (worst.length) {
      html += '<h2 class="block-title">Lowest days</h2><table class="data"><thead><tr><th>Date</th><th style="text-align:right">Hours</th><th>Source</th></tr></thead><tbody>' +
        worst.map(function (r) {
          return '<tr><td>' + esc(fmtDay(r.key)) + '</td><td class="num warn">' + esc(C.fmtHours(r.hours)) +
            '</td><td>' + (r.manual ? 'typed in by patient' : 'logged removals') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }

    /* notes */
    html += '<h2 class="block-title">Patient notes</h2>';
    if (!d.notes.length) {
      html += '<p class="empty">No notes in this export.</p>';
    } else {
      html += '<table class="data"><thead><tr><th>Date</th><th>Tags</th><th>Note</th></tr></thead><tbody>' +
        d.notes.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).map(function (nt) {
          return '<tr><td class="nowrap">' + esc(fmtDay(nt.date)) + '</td><td>' + esc((nt.tags || []).join(', ')) +
            '</td><td>' + esc(nt.text || '') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }

    /* typed-hours disclosure */
    var typed = rows.filter(function (r) { return r.manual; }).length;
    if (typed) {
      html += '<p class="small muted" style="margin-top:1.2rem">' + typed + ' day' + (typed === 1 ? ' was' : 's were') +
        ' entered by hand rather than measured from removals' +
        (p.source.indexOf('CSV') === 0 ? ', which is all a CSV export carries.' : '.') + '</p>';
    }

    $('report').innerHTML = html;
  }

  function stat(value, label, warn) {
    return '<div class="cellstat"><span class="n' + (warn ? ' warn' : '') + '">' + esc(value) + '</span><span class="l">' + esc(label) + '</span></div>';
  }

  function fmtDay(key) {
    return C.keyToDate(key).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function barsHtml(rows, t) {
    if (!rows.length) return '<p class="empty">No days in this export.</p>';
    return '<div class="bars">' + rows.map(function (r) {
      var h = Math.max(0, Math.min(24, r.hours));
      var cls = (r.unlogged || r.future) ? 'bar none' : (h + 0.0001 < t ? 'bar under' : 'bar');
      var pct = (r.unlogged || r.future) ? 6 : Math.max(2, (h / 24) * 100);
      var op = (r.unlogged || r.future) ? ' opacity:0.6;' : '';
      return '<div class="' + cls + '" style="height:' + pct.toFixed(1) + '%;' + op + '" title="' +
        esc(fmtDay(r.key) + ' — ' + (r.unlogged ? 'nothing logged' : C.fmtHours(h) + ' h')) + '"></div>';
    }).join('') + '</div>' +
      '<div class="bars-axis"><span>' + esc(fmtDay(rows[0].key)) + '</span><span>' + esc(fmtDay(rows[rows.length - 1].key)) + '</span></div>';
  }

  function monthsHtml(rows, t) {
    var byMonth = {};
    rows.forEach(function (r) {
      var m = r.key.slice(0, 7);
      (byMonth[m] = byMonth[m] || []).push(r);
    });
    return Object.keys(byMonth).sort().map(function (m) {
      var parts = m.split('-');
      var y = +parts[0], mo = +parts[1] - 1;
      var first = new Date(y, mo, 1), last = new Date(y, mo + 1, 0);
      var map = {};
      byMonth[m].forEach(function (r) { map[r.key] = r; });
      var mAvg = C.average(byMonth[m]);

      var cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) {
        return '<div class="dow">' + d[0] + '</div>';
      }).join('');
      var lead = (first.getDay() + 6) % 7;
      for (var i = 0; i < lead; i++) cells += '<div class="cell blank"></div>';
      for (var d = 1; d <= last.getDate(); d++) {
        var key = C.dayKey(new Date(y, mo, d));
        var r = map[key];
        var cls = ['cell'], fill = 0, label = '';
        if (!r || r.future) { cls.push('future'); }
        else if (r.unlogged) { cls.push('unlogged'); label = '–'; }
        else {
          fill = Math.max(4, Math.min(100, ((r.hours - 12) / 12) * 100));
          if (!r.partial && r.hours + 0.0001 < t) cls.push('under');
          label = C.fmtHours(r.hours);
          if (r.manual) cls.push('manual');
        }
        cells += '<div class="' + cls.join(' ') + '" title="' + esc(fmtDay(key) + (label ? ' — ' + label + ' h' : '')) + '">' +
          '<span class="fill" style="height:' + fill.toFixed(1) + '%"></span>' +
          '<span class="num">' + d + '</span><span class="hrs">' + esc(label) + '</span></div>';
      }
      return '<div class="monthblock"><h3 class="mb-title">' +
        esc(first.toLocaleDateString([], { month: 'long', year: 'numeric' })) +
        (mAvg === null ? '' : ' <span class="small muted">· ' + C.fmtHours(mAvg) + ' h average</span>') +
        '</h3><div class="cal">' + cells + '</div></div>';
    }).join('');
  }

  /* ---------- wiring ---------- */

  function wire() {
    var dz = $('dropzone');
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('hot'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('hot'); });
    });
    dz.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files.length) loadFiles(e.dataTransfer.files);
    });
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) { e.preventDefault(); });

    $('pickFiles').addEventListener('click', function () { $('fileInput').click(); });
    $('addFiles').addEventListener('click', function () { $('fileInput').click(); });
    dz.addEventListener('click', function (e) {
      if (dz.classList.contains('slim') && e.target === dz) $('fileInput').click();
    });
    $('fileInput').addEventListener('change', function (e) {
      if (e.target.files && e.target.files.length) loadFiles(e.target.files);
      e.target.value = '';
    });

    document.addEventListener('click', function (e) {
      var tab = e.target.closest('.ptab[data-pid]');
      if (tab) { active = tab.dataset.pid; render(); return; }
      var x = e.target.closest('[data-close-pid]');
      if (x) { closePatient(x.dataset.closePid); return; }
      if (e.target.id === 'closeAll') {
        var kept = patients.filter(function (p) { return p.kept; }).length;
        askConfirm('Close all patients?',
          kept ? kept + ' kept patient(s) stay on this device and will reappear next time. The rest are simply closed.'
               : 'Nothing was stored, so they will be gone until the files are opened again.',
          function () {
            patients = patients.filter(function (p) { return p.kept; });
            active = patients.length ? patients[0].pid : null;
            render();
          });
        return;
      }
      if (e.target.id === 'printReport') { window.print(); return; }
      if (e.target.id === 'forgetPatient') {
        var p = current();
        askConfirm('Remove ' + p.name + ' from this device?',
          'Their log will be deleted from this browser. The patient\'s own copy is untouched.',
          function () {
            p.kept = false;
            patients = patients.filter(function (x) { return x.pid !== p.pid; });
            active = patients.length ? patients[0].pid : null;
            persistKept().then(function () { toast('Removed from this device'); render(); });
          });
      }
    });

    document.addEventListener('change', function (e) {
      if (e.target.id !== 'keepToggle') return;
      var p = current();
      if (!p) return;
      p.kept = e.target.checked;
      persistKept().then(function () {
        toast(p.kept ? 'Kept on this device' : 'No longer stored');
        render();
      });
    });

    $('confirmGo').addEventListener('click', function () {
      $('dlgConfirm').close();
      if (confirmAction) { var f = confirmAction; confirmAction = null; f(); }
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
      b.addEventListener('click', function () { b.closest('dialog').close(); });
    });
  }

  loadKept().then(function () {
    wire();
    render();
  });
})();
