const C = require(require('path').join(__dirname,'..','js','calc.js'));
let pass = 0, fail = 0;
function eq(label, got, want, tol) {
  const ok = tol === undefined ? JSON.stringify(got) === JSON.stringify(want) : Math.abs(got - want) <= tol;
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FAIL ' + label + '\n       got  ' + JSON.stringify(got) + '\n       want ' + JSON.stringify(want)); }
}
const iso = s => new Date(s).toISOString();

console.log('session splitting');
eq('40m lunch stays in one day',
  C.sessionMinutesByDay({ outAt: '2026-12-10T12:30:00', inAt: '2026-12-10T13:10:00' }, '2026-12-10T20:00:00'),
  { '2026-12-10': 40 });
eq('session crossing midnight splits',
  C.sessionMinutesByDay({ outAt: '2026-12-10T23:30:00', inAt: '2026-12-11T00:20:00' }, '2026-12-11T09:00:00'),
  { '2026-12-10': 30, '2026-12-11': 20 });
eq('session spanning a whole day splits three ways',
  C.sessionMinutesByDay({ outAt: '2026-12-10T22:00:00', inAt: '2026-12-12T01:00:00' }, '2026-12-12T09:00:00'),
  { '2026-12-10': 120, '2026-12-11': 1440, '2026-12-12': 60 });
eq('open session runs to now',
  C.sessionMinutesByDay({ outAt: '2026-12-10T12:00:00', inAt: null }, '2026-12-10T12:45:00'),
  { '2026-12-10': 45 });
eq('reversed times yield nothing',
  C.sessionMinutesByDay({ outAt: '2026-12-10T13:00:00', inAt: '2026-12-10T12:00:00' }, '2026-12-10T20:00:00'),
  {});

console.log('trackable minutes');
eq('complete past day is 1440', C.trackableMinutes('2026-12-10', '2026-12-01T00:00:00', '2026-12-15T10:00:00'), 1440);
eq('today is partial', C.trackableMinutes('2026-12-15', '2026-12-01T00:00:00', '2026-12-15T06:00:00'), 360);
eq('first day clipped by treatment start', C.trackableMinutes('2026-12-01', '2026-12-01T18:00:00', '2026-12-15T10:00:00'), 360);
eq('day before treatment is zero', C.trackableMinutes('2026-11-30', '2026-12-01T00:00:00', '2026-12-15T10:00:00'), 0);
eq('future day is zero', C.trackableMinutes('2026-12-20', '2026-12-01T00:00:00', '2026-12-15T10:00:00'), 0);

console.log('worn hours');
const sessions = [
  { outAt: '2026-12-10T08:00:00', inAt: '2026-12-10T08:30:00' },
  { outAt: '2026-12-10T12:30:00', inAt: '2026-12-10T13:15:00' },
  { outAt: '2026-12-10T19:00:00', inAt: '2026-12-10T19:45:00' }
];
const out = C.outMinutesByDay(sessions, '2026-12-15T10:00:00');
eq('out minutes summed', out['2026-12-10'], 120);
eq('worn = 24h minus out', C.wornHours('2026-12-10', { outByDay: out, overrides: {}, startDate: '2026-12-01', now: '2026-12-15T10:00:00' }), 22, 1e-9);
eq('manual override wins', C.wornHours('2026-12-10', { outByDay: out, overrides: { '2026-12-10': 18 }, startDate: '2026-12-01', now: '2026-12-15T10:00:00' }), 18);
eq('override clamped to 24', C.wornHours('2026-12-10', { outByDay: {}, overrides: { '2026-12-10': 99 }, startDate: '2026-12-01', now: '2026-12-15T10:00:00' }), 24);
eq('override of 0 respected', C.wornHours('2026-12-10', { outByDay: out, overrides: { '2026-12-10': 0 }, startDate: '2026-12-01', now: '2026-12-15T10:00:00' }), 0);
eq('never negative', C.wornHours('2026-12-10', { outByDay: { '2026-12-10': 5000 }, overrides: {}, startDate: '2026-12-01', now: '2026-12-15T10:00:00' }), 0);

console.log('series and average');
const rows = C.series({ from: '2026-12-08', to: '2026-12-10', sessions, overrides: {}, startDate: '2026-12-01', now: '2026-12-10T23:59:00' });
eq('three rows', rows.length, 3);
eq('row keys', rows.map(r => r.key), ['2026-12-08', '2026-12-09', '2026-12-10']);
eq('untouched day is 24h worn', rows[0].hours, 24, 1e-9);
eq('today flagged partial', rows[2].partial, true);
eq('average is null when every day is partial or unlogged', C.average(rows), null);
eq('average counts a logged complete day', C.average(C.series({ from: '2026-12-09', to: '2026-12-10', sessions: sessions.concat([{ outAt: '2026-12-09T12:00:00', inAt: '2026-12-09T14:00:00' }]), overrides: {}, startDate: '2026-12-01', now: '2026-12-10T23:59:00' })), 22, 1e-9);
eq('empty average is null', C.average([]), null);

console.log('tray progress');
const trays = [
  { n: 1, startDate: '2026-11-01', plannedDays: 14 },
  { n: 2, startDate: '2026-11-15', plannedDays: 14 },
  { n: 3, startDate: '2026-11-29', plannedDays: 10 }
];
let tp = C.trayProgress(trays, '2026-12-02', 14);
eq('active tray is 3', tp.tray.n, 3);
eq('day 4 of tray 3', tp.dayOf, 4);
eq('change due date', tp.changeDue, '2026-12-09');
eq('not overdue', tp.overdue, false);
tp = C.trayProgress(trays, '2026-12-12', 14);
eq('overdue flagged', tp.overdue, true);
eq('no trays yields null', C.trayProgress([], '2026-12-02', 14), null);
eq('date before first tray yields null', C.trayProgress(trays, '2026-10-01', 14), null);

console.log('formatting');
eq('hours rounded to one decimal', C.fmtHours(21.449), '21.4');
eq('null hours dash', C.fmtHours(null), '—');
eq('duration under an hour', C.fmtDuration(45), '45m');
eq('duration over an hour', C.fmtDuration(125), '2h 5m');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;

/* appended: unlogged-day handling */
console.log('\nunlogged days');
{
  let p2 = 0, f2 = 0;
  const rows2 = C.series({ from: '2026-12-08', to: '2026-12-10',
    sessions: [{ outAt: '2026-12-10T12:00:00', inAt: '2026-12-10T12:30:00' }],
    overrides: { '2026-12-09': 20 }, startDate: '2026-12-01', now: '2026-12-10T23:59:00' });
  const check = (l, g, w) => { if (JSON.stringify(g) === JSON.stringify(w)) { console.log('  ok  ' + l); } else { console.log('  FAIL ' + l + ' got ' + JSON.stringify(g)); process.exitCode = 1; } };
  check('day with no data is unlogged', rows2[0].unlogged, true);
  check('day with an override is not unlogged', rows2[1].unlogged, false);
  check('day with a session is not unlogged', rows2[2].unlogged, false);
  check('average ignores unlogged days', Math.round(C.average(rows2) * 100) / 100, 20);
  check('average can include them', Math.round(C.average(rows2, { includeUnlogged: true }) * 100) / 100, 22);
  const fut = C.series({ from: '2026-12-20', to: '2026-12-20', sessions: [], overrides: {}, startDate: '2026-12-01', now: '2026-12-10T10:00:00' });
  check('future day flagged, not unlogged', [fut[0].future, fut[0].unlogged], [true, false]);
  check('average of future-only is null', C.average(fut), null);
}
