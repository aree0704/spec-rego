// L078-regex-globs: regex.globs_match: whether two regular expressions over a glob subset intersect. Its row is in
// DESIGN.md "Leaves".
//
// A glob is a run of tokens: a character, `.` for any character, a set `[abc]` or `[a-c0-9]` of characters, each of
// which `*` (any number) or `+` (at least one) may follow. A backslash makes the next character plain, also inside
// a set, where every character but `]`, `-` and `\` is plain already. Nothing else is special: `?`, `^`, `(`, `|`
// stand for themselves. A glob that cannot be read is `input:<glob>, pos:<n>, <what>: the input provided is
// invalid`, the first operand's before the second's; the faults and what `pos` counts (code points) are in Reader.
//
// The answer is OPA's, which is that of the search it runs and not always that of the two languages: `a*` and
// `b*a*` do not intersect, `b*a*` and `a*` do. The search, as its answers show it:
//   1. Repeating tokens that are the same and side by side are one, a `+` if any of them was (`a+a+` is `a+`).
//      Two sets are the same when they hold the same characters; a set is never the same as a character.
//   2. Plain tokens that pair off at each end of the two globs must meet (have a character in common, `.` with
//      anything, an empty set with nothing but `.`); all but one pair at each end are then left out.
//   3. The rest is walked pair by pair. At a repeating token (the first glob's before the second's) that token
//      takes tokens of the other glob for as long as they meet it; before each one, if it meets the token that
//      follows the repeating one, the walk is tried from there, and a walk that gets through is a yes. When the
//      other glob runs out, it is a yes only if nothing follows the repeating token.
//   4. A `+` must first meet the other glob's token. That token is then taken, except that a repeating one may
//      also stay and face what follows the `+`.
// Two globs walked to their ends together intersect; so do two empty globs, and nothing else does with an empty one.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'regex.globs_match';

// A glob being read: its characters, the place in them, the tokens read so far. A token is {any} for `.` or
// {spans} of code points, with a `flag` of '', '*' or '+'.
class Reader {
  constructor(text) {
    this.text = text;
    this.chars = Array.from(text);
    this.at = 0;
    this.tokens = [];
  }

  fault(pos, what) {
    return builtinError(NAME, `input:${this.text}, pos:${pos}, ${what}: the input provided is invalid`);
  }

  // The character here, which a backslash before it makes plain; null at the end.
  next() {
    if (this.at >= this.chars.length) return null;
    const escaped = this.chars[this.at] === '\\';
    if (escaped && this.at + 1 >= this.chars.length) throw this.fault(this.at, 'input ends with a \\ (escape) character');
    this.at += escaped ? 2 : 1;
    return { c: this.chars[this.at - 1], escaped, code: this.chars[this.at - 1].codePointAt(0) };
  }

  // The high end of a range whose `-` is at `dash`.
  high(dash, low) {
    if (dash + 2 >= this.chars.length) throw this.fault(dash + 1, "range character '-' must be followed by a Unicode character");
    if (']-'.includes(this.chars[dash + 1])) throw this.fault(dash + 2, "range character '-' cannot be followed by a special symbol");
    const end = this.next();
    if (end.code < low.code) throw this.fault(this.at, `range is out of order: '${end.c}' comes before '${low.c}' in Unicode`);
    return end.code;
  }

  set() {
    const spans = [];
    let last = null;
    for (;;) {
      const here = this.at;
      const item = this.next();
      if (item === null) throw this.fault(this.chars.length, 'found [ without matching ]');
      if (!item.escaped && item.c === ']') return { spans, set: true, flag: '' };
      if (!item.escaped && item.c === '-') {
        if (last === null) throw this.fault(here + 1, "range character '-' must be preceded by a Unicode character");
        spans.push([last.code, this.high(here, last)]);
        last = null;
      } else {
        spans.push([item.code, item.code]);
        last = item;
      }
    }
  }

  flag(c) {
    const before = this.tokens.at(-1);
    if (!before || before.flag !== '') throw this.fault(this.at, `flag '${c}' must be preceded by a non-flag`);
    before.flag = c;
  }

  read() {
    for (let item = this.next(); item !== null; item = this.next()) {
      if (item.escaped || !'*+.[]'.includes(item.c)) this.tokens.push({ spans: [[item.code, item.code]], flag: '' });
      else if (item.c === '.') this.tokens.push({ any: true, flag: '' });
      else if (item.c === '[') this.tokens.push(this.set());
      else if (item.c === ']') throw this.fault(this.at, "set-close ']' with no preceding '['");
      else this.flag(item.c);
    }
    return merged(this.tokens);
  }
}

// The spans in order, those that touch joined: two sets of the same characters come out the same.
function joined(spans) {
  const out = [];
  for (const [lo, hi] of spans.toSorted((a, b) => a[0] - b[0])) {
    if (out.length > 0 && lo <= out.at(-1)[1] + 1) out.at(-1)[1] = Math.max(out.at(-1)[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

// What tells two tokens apart: `.`, a character, or the characters of a set.
const keyOf = (token) => (token.any ? 'any' : `${token.set ? 'set' : 'char'} ${joined(token.spans).join(' ')}`);

// The tokens with each run of repeating tokens that are the same made one, a `+` if any of them was.
function merged(tokens) {
  const out = [];
  for (const token of tokens) {
    const before = out.at(-1);
    if (before && before.flag !== '' && token.flag !== '' && keyOf(before) === keyOf(token)) before.flag = before.flag + token.flag === '**' ? '*' : '+';
    else out.push(token);
  }
  return out;
}

// Whether two tokens have a character in common; `.` has one in common with anything.
const meets = (a, b) => a.any || b.any || a.spans.some(([lo, hi]) => b.spans.some(([from, to]) => lo <= to && from <= hi));

// The two globs without the plain tokens that pair off at each end, but for one; null when a pair does not meet.
function trimmed(a, b) {
  let [left, right] = [0, 0];
  for (; left < a.length && left < b.length && a[left].flag + b[left].flag === ''; left += 1) if (!meets(a[left], b[left])) return null;
  const from = Math.max(left - 1, 0);
  for (; a.length - right > from && b.length - right > from && a.at(-1 - right).flag + b.at(-1 - right).flag === ''; right += 1) {
    if (!meets(a.at(-1 - right), b.at(-1 - right))) return null;
  }
  const keep = Math.max(right - 1, 0);
  return [a.slice(from, a.length - keep), b.slice(from, b.length - keep)];
}

// Whether a[i..] and b[j..] meet, token by token until one of them repeats. An answer is kept with `a`, so that no
// pair of places is walked twice.
function walk(a, i, b, j) {
  a.seen ??= new Map();
  const key = `${i} ${j}`;
  if (!a.seen.has(key)) a.seen.set(key, pairs(a, i, b, j));
  return a.seen.get(key);
}

function pairs(a, i, b, j) {
  let [x, y] = [i, j];
  for (; x < a.length && y < b.length; x += 1, y += 1) {
    if (a[x].flag !== '') return a[x].flag === '+' ? once(a, x, b, y) : gobble(a, x, b, y);
    if (b[y].flag !== '') return b[y].flag === '+' ? once(b, y, a, x) : gobble(b, y, a, x);
    if (!meets(a[x], b[y])) return false;
  }
  return x === a.length && y === b.length;
}

// a[i] repeats at least once: it takes b[j] and then any more; but a b[j] that repeats can stay for what follows a[i].
const once = (a, i, b, j) => meets(a[i], b[j]) && ((b[j].flag !== '' && walk(a, i + 1, b, j)) || gobble(a, i, b, j + 1));

// a[i] repeats: it takes tokens of b from j on until what follows it in a meets the rest of b.
function gobble(a, i, b, j) {
  const following = a[i + 1];
  for (let k = j; k < b.length; k += 1) {
    if (following && meets(b[k], following) && walk(a, i + 1, b, k)) return true;
    if (!meets(b[k], a[i])) return false;
  }
  return !following;
}

defineBuiltin(NAME, {
  fn([first, second]) {
    const a = new Reader(operandOf(NAME, 1, first, 'string'));
    const b = new Reader(operandOf(NAME, 2, second, 'string'));
    const globs = trimmed(a.read(), b.read());
    return globs !== null && walk(globs[0], 0, globs[1], 0);
  },
});
