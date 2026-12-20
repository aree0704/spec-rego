// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
//
// The text is read as Go's time.Parse reads the layout 2006-01-02T15:04:05Z07:00, one element after another over
// the text's UTF-8 bytes: a four-digit year, two-digit month, day, minute and second, an hour of one or two
// digits, a fraction after the second (`.` or `,` and digits, nine of them kept), and then `Z` or an offset
// `+hh:mm`. What does not fit an element is reported with what was left of the text there; a number out of its
// range, text after the offset and a day its month lacks are reported in that order. The time must fit 64 bits of
// nanoseconds since 1970.
//
// civilOf(ns) is the other way round: {year, month (1 to 12), day, hour, minute, second, nanos, weekday (0 is
// Sunday), yday (1 is January 1st)} of the nanoseconds `ns`, all plain numbers.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { num } from '../core/number.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const ELEMENTS = ['2006', '-', '01', '-', '02', 'T', '15', ':', '04', ':', '05', 'Z07:00'];
const SECOND = 10n ** 9n;
const DAY = 86400n * SECOND;
const LIMIT = 2n ** 63n;
const BAD = Symbol('bad');

const isDigit = (s, i) => s[i] >= '0' && s[i] <= '9';
const bad = () => {
  throw BAD;
};
const outOfRange = (what) => {
  throw new RangeError(`${what} out of range`);
};

// One or two digits at the start of `s` (two when `fixed`) and the rest.
function numberAt(s, fixed) {
  if (!isDigit(s, 0)) return bad();
  if (isDigit(s, 1)) return [Number(s.slice(0, 2)), s.slice(2)];
  return fixed ? bad() : [Number(s[0]), s.slice(1)];
}

function ranged(s, fixed, what, low, high) {
  const [n, rest] = numberAt(s, fixed);
  return n < low || n > high ? outOfRange(what) : [n, rest];
}

// The seconds an offset `+hh:mm` stands for, a wrong number in it told before a wrong shape.
function offsetOf(s) {
  if (s.length < 6 || s[3] !== ':') return bad();
  const [hours] = numberAt(s.slice(1, 3), true);
  const minutes = isDigit(s, 4) && isDigit(s, 5) ? Number(s.slice(4, 6)) : undefined;
  if (minutes > 60) outOfRange('time zone offset minute');
  if (hours > 24) outOfRange('time zone offset hour');
  if (minutes === undefined || (s[0] !== '+' && s[0] !== '-')) return bad();
  return (s[0] === '-' ? -60 : 60) * (hours * 60 + minutes);
}

const READERS = {
  2006(s, t) {
    if (!/^\d{4}/.test(s)) return bad();
    t.year = Number(s.slice(0, 4));
    return s.slice(4);
  },
  '01'(s, t) {
    const [month, rest] = ranged(s, true, 'month', 1, 12);
    t.month = month;
    return rest;
  },
  '02'(s, t) {
    const [day, rest] = numberAt(s, true);
    t.day = day;
    return rest;
  },
  15(s, t) {
    const [hour, rest] = ranged(s, false, 'hour', 0, 23);
    t.hour = hour;
    return rest;
  },
  '04'(s, t) {
    const [minute, rest] = ranged(s, true, 'minute', 0, 59);
    t.minute = minute;
    return rest;
  },
  '05'(s, t) {
    const [second, rest] = ranged(s, true, 'second', 0, 59);
    t.second = second;
    const fraction = /^[.,](\d+)/.exec(rest);
    if (!fraction) return rest;
    t.nanos = Number(fraction[1].slice(0, 9).padEnd(9, '0'));
    return rest.slice(fraction[0].length);
  },
  'Z07:00'(s, t) {
    if (s[0] === 'Z') return s.slice(1);
    t.offset = offsetOf(s);
    return s.slice(6);
  },
};

const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const daysIn = (month, year) => (month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31);

// The days from 1970-01-01 to a day of the proleptic Gregorian calendar.
function dayNumber(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const inEra = y - era * 400;
  const inYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  return era * 146097 + inEra * 365 + Math.floor(inEra / 4) - Math.floor(inEra / 100) + inYear - 719468;
}

// The text as one character a UTF-8 byte.
const bytesOf = (text) => encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (all, hex) => String.fromCharCode(parseInt(hex, 16)));

// Go's time package's quoting: a byte past ASCII or below a space as \xNN.
const quoted = (bytes) => `"${bytes.replace(/["\\]|[^ -\x7f]/g, (c) => (c === '"' || c === '\\' ? `\\${c}` : `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`))}"`;

function read(bytes, time) {
  let rest = bytes;
  for (const element of ELEMENTS) {
    const reader = READERS[element];
    const before = rest;
    try {
      if (reader) rest = reader(rest, time);
      else if (rest[0] === element) rest = rest.slice(1);
      else bad();
    } catch (e) {
      if (e === BAD) throw builtinError(NAME, `parsing time ${quoted(bytes)} as ${quoted(LAYOUT)}: cannot parse ${quoted(before)} as ${quoted(element)}`);
      throw e;
    }
  }
  return rest;
}

function nanosecondsOf(text) {
  const bytes = bytesOf(text);
  const time = { nanos: 0, offset: 0 };
  try {
    const rest = read(bytes, time);
    if (rest !== '') throw new RangeError(`extra text: ${quoted(rest)}`);
    if (time.day < 1 || time.day > daysIn(time.month, time.year)) outOfRange('day');
  } catch (e) {
    if (e instanceof RangeError) throw builtinError(NAME, `parsing time ${quoted(bytes)}: ${e.message}`);
    throw e;
  }
  const seconds = dayNumber(time.year, time.month, time.day) * 86400 + time.hour * 3600 + time.minute * 60 + time.second - time.offset;
  const ns = BigInt(seconds) * SECOND + BigInt(time.nanos);
  if (ns < -LIMIT || ns >= LIMIT) throw builtinError(NAME, 'time outside of valid range');
  return ns;
}

defineBuiltin(NAME, {
  fn([value]) {
    return num(String(nanosecondsOf(operandOf(NAME, 1, value, 'string'))));
  },
});

export function civilOf(ns) {
  const days = Number((ns - (((ns % DAY) + DAY) % DAY)) / DAY);
  const inDay = ns - BigInt(days) * DAY;
  const shifted = days + 719468;
  const era = Math.floor(shifted / 146097);
  const inEra = shifted - era * 146097;
  const yearOfEra = Math.floor((inEra - Math.floor(inEra / 1460) + Math.floor(inEra / 36524) - Math.floor(inEra / 146096)) / 365);
  const inYear = inEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * inYear + 2) / 153);
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  const seconds = Number(inDay / SECOND);
  return {
    year,
    month,
    day: inYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1,
    hour: Math.floor(seconds / 3600),
    minute: Math.floor(seconds / 60) % 60,
    second: seconds % 60,
    nanos: Number(inDay % SECOND),
    weekday: (((days % 7) + 7) % 7 + 4) % 7,
    yday: days - dayNumber(year, 1, 1) + 1,
  };
}
