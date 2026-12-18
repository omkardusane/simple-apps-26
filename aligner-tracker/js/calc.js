/* calc.js — pure wear-time math. No DOM, no storage. Testable in node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MS_MIN = 60000;
  var MIN_DAY = 1440;

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* Local calendar-day key, e.g. 2026-12-18 */
  function dayKey(d) {
    d = new Date(d);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function startOfDay(d) {
    d = new Date(d);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function keyToDate(key) {
    var p = String(key).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2], 0, 0, 0, 0);
  }

  function addDays(d, n) {
    var x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }

  function daysBetween(a, b) {
    return Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
  }

  /* Minutes of a removal session that fall inside each local day.
     An open session (no inAt) runs until `now`.
     Returns { 'YYYY-MM-DD': minutes }. */
  function sessionMinutesByDay(session, now) {
    var out = {};
    var from = new Date(session.outAt).getTime();
    var to = session.inAt ? new Date(session.inAt).getTime() : new Date(now).getTime();
    if (!isFinite(from) || !isFinite(to) || to <= from) return out;

    var cursor = from;
    while (cursor < to) {
      var dayEnd = addDays(startOfDay(cursor), 1).getTime();
      var sliceEnd = Math.min(dayEnd, to);
      var mins = (sliceEnd - cursor) / MS_MIN;
      var k = dayKey(cursor);
      out[k] = (out[k] || 0) + mins;
      cursor = sliceEnd;
    }
    return out;
  }

  /* Total out-minutes per day across all sessions. */
  function outMinutesByDay(sessions, now) {
    var totals = {};
    (sessions || []).forEach(function (s) {
      var per = sessionMinutesByDay(s, now);
      for (var k in per) totals[k] = (totals[k] || 0) + per[k];
    });
    return totals;
  }

  /* Minutes of a given day that have actually happened and count toward wear.
     Clipped by treatment start (first day is partial) and by `now` (today is partial). */
  function trackableMinutes(key, startDate, now) {
    var dayStart = keyToDate(key).getTime();
    var dayEnd = dayStart + MIN_DAY * MS_MIN;
    var from = dayStart;
    var to = dayEnd;

    if (startDate) {
      var s = new Date(startDate).getTime();
      if (isFinite(s) && s > from) from = Math.min(s, dayEnd);
    }
    var n = new Date(now).getTime();
    if (n < to) to = n;
    if (to <= from) return 0;
    return (to - from) / MS_MIN;
  }

  /* Hours worn on one day. A manual override wins outright. */
  function wornHours(key, opts) {
    var overrides = opts.overrides || {};
    if (Object.prototype.hasOwnProperty.call(overrides, key) && overrides[key] !== null && overrides[key] !== '') {
      return Math.max(0, Math.min(24, Number(overrides[key])));
    }
    var trackable = trackableMinutes(key, opts.startDate, opts.now);
    var out = (opts.outByDay || {})[key] || 0;
    return Math.max(0, (trackable - out)) / 60;
  }

  /* Inclusive list of day keys from a to b. */
  function dayRange(a, b) {
    var keys = [];
    var cur = startOfDay(a);
    var end = startOfDay(b);
    while (cur <= end) {
      keys.push(dayKey(cur));
      cur = addDays(cur, 1);
    }
    return keys;
  }

  /* Per-day series for a window, newest last. */
  function series(opts) {
    var keys = dayRange(opts.from, opts.to);
    var outByDay = opts.outByDay || outMinutesByDay(opts.sessions, opts.now);
    return keys.map(function (k) {
      var trackable = trackableMinutes(k, opts.startDate, opts.now);
      var manual = Object.prototype.hasOwnProperty.call(opts.overrides || {}, k);
      var logged = manual || (outByDay[k] !== undefined);
      return {
        key: k,
        hours: wornHours(k, {
          overrides: opts.overrides,
          outByDay: outByDay,
          startDate: opts.startDate,
          now: opts.now
        }),
        manual: manual,
        partial: trackable < MIN_DAY,
        /* Nothing recorded at all. Counting such a day as 24h worn would
           flatter the patient and mislead whoever reads the export. */
        unlogged: !logged && trackable > 0,
        future: trackable === 0
      };
    });
  }

  /* Average worn hours over complete days only — a part-finished today would
     otherwise drag the average down and misreport compliance. */
  function average(rows, opts) {
    opts = opts || {};
    var use = rows.filter(function (r) {
      if (r.future) return false;
      if (r.unlogged && !opts.includeUnlogged) return false;
      if (r.partial && !opts.includePartial) return false;
      return true;
    });
    if (!use.length) return null;
    var sum = use.reduce(function (a, r) { return a + r.hours; }, 0);
    return sum / use.length;
  }

  /* Which tray is active on a date, and how far through it. */
  function trayProgress(trays, onDate, daysPerTray) {
    if (!trays || !trays.length) return null;
    var sorted = trays.slice().sort(function (a, b) { return new Date(a.startDate) - new Date(b.startDate); });
    var active = null;
    for (var i = 0; i < sorted.length; i++) {
      if (startOfDay(sorted[i].startDate) <= startOfDay(onDate)) active = sorted[i];
    }
    if (!active) return null;
    var planned = Number(active.plannedDays || daysPerTray || 14);
    var dayOf = daysBetween(active.startDate, onDate) + 1;
    return {
      tray: active,
      dayOf: dayOf,
      plannedDays: planned,
      changeDue: dayKey(addDays(startOfDay(active.startDate), planned)),
      overdue: dayOf > planned
    };
  }

  function fmtHours(h) {
    if (h === null || h === undefined || isNaN(h)) return '—';
    return (Math.round(h * 10) / 10).toFixed(1);
  }

  function fmtDuration(mins) {
    mins = Math.max(0, Math.round(mins));
    var h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + 'h ' + m + 'm' : m + 'm';
  }

  return {
    dayKey: dayKey, keyToDate: keyToDate, startOfDay: startOfDay, addDays: addDays,
    daysBetween: daysBetween, dayRange: dayRange,
    sessionMinutesByDay: sessionMinutesByDay, outMinutesByDay: outMinutesByDay,
    trackableMinutes: trackableMinutes, wornHours: wornHours,
    series: series, average: average, trayProgress: trayProgress,
    fmtHours: fmtHours, fmtDuration: fmtDuration
  };
});
