// L072-uri: what Go's netip.ParseAddr says of the text between a host's square brackets. Nothing is computed from
// the address: a URL keeps it as written, so this only tells an IPv6 address from an IPv4 one and from neither, in
// ParseAddr's words. All texts are byte strings.

import { UrlFault, quoteBytes } from './bytes.js';

const fault = (whole, message, at) => new UrlFault(`invalid host: ParseAddr(${quoteBytes(whole)}): ${message}${at === undefined ? '' : ` (at ${quoteBytes(at)})`}`);

// The dotted quad that is `text`, the last part of `whole`.
function checkQuad(whole, text) {
  let dots = 0;
  let value = 0;
  let digits = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch >= '0' && ch <= '9') {
      if (digits === 1 && value === 0) throw fault(whole, 'IPv4 field has octet with leading zero');
      value = value * 10 + Number(ch);
      digits += 1;
      if (value > 255) throw fault(whole, 'IPv4 field has value >255');
    } else if (ch === '.') {
      if (i === 0 || i === text.length - 1 || text[i - 1] === '.') throw fault(whole, 'IPv4 field must have at least one digit', text.slice(i));
      if (dots === 3) throw fault(whole, 'IPv4 address too long');
      dots += 1;
      value = 0;
      digits = 0;
    } else {
      throw fault(whole, 'unexpected character', text.slice(i));
    }
  }
  if (dots < 3) throw fault(whole, 'IPv4 address too short');
}

// One group of hexadecimal digits at the head of `rest`: how many there are.
function groupSize(whole, rest) {
  const size = rest.match(/^[0-9A-Fa-f]*/)[0].length;
  if (size > 4) throw fault(whole, 'each group must have 4 or less digits', rest);
  if (size === 0) throw fault(whole, 'each colon-separated field must have at least one digit', rest);
  return size;
}

// The colon after a group, and the second one of a `::`: the text after them and whether a `::` was read.
function afterColon(whole, rest, gapped) {
  if (rest[0] !== ':') throw fault(whole, 'unexpected character, want colon', rest);
  if (rest.length === 1) throw fault(whole, 'colon must be followed by more characters', rest);
  if (rest[1] !== ':') return { rest: rest.slice(1), gap: false };
  if (gapped) throw fault(whole, 'multiple :: in address', rest.slice(1));
  return { rest: rest.slice(2), gap: true };
}

// A quad in place of the last two groups, after `filled` bytes of the sixteen.
function checkEmbedded(whole, rest, filled, gapped) {
  if (!gapped && filled !== 12) throw fault(whole, 'embedded IPv4 address must replace the final 2 fields of the address', rest);
  if (filled + 4 > 16) throw fault(whole, 'too many hex fields to fit an embedded IPv4 at the end of the address', rest);
  checkQuad(whole, rest);
  return filled + 4;
}

function checkGroups(whole, text) {
  let rest = text;
  let gapped = rest.startsWith('::');
  if (gapped) rest = rest.slice(2);
  let filled = 0;
  while (rest !== '' && filled < 16) {
    const size = groupSize(whole, rest);
    if (rest[size] === '.') {
      filled = checkEmbedded(whole, rest, filled, gapped);
      rest = '';
      break;
    }
    filled += 2;
    rest = rest.slice(size);
    if (rest === '') break;
    const next = afterColon(whole, rest, gapped);
    gapped = gapped || next.gap;
    rest = next.rest;
  }
  if (rest !== '') throw fault(whole, 'trailing garbage after address', rest);
  if (filled < 16 && !gapped) throw fault(whole, 'address string too short');
  if (filled === 16 && gapped) throw fault(whole, 'the :: must expand to at least one field of zeros');
}

function checkSix(whole) {
  const at = whole.indexOf('%');
  if (at === whole.length - 1) throw fault(whole, 'zone must be a non-empty string');
  const text = at < 0 ? whole : whole.slice(0, at);
  if (text !== '::') checkGroups(whole, text);
}

/** Throws unless `whole` is an IPv6 address as ParseAddr reads one, with or without a zone. */
export function checkAddress(whole) {
  const first = whole.match(/[.:%]/)?.[0];
  if (first === undefined) throw fault(whole, 'unable to parse IP');
  if (first === '%') throw fault(whole, 'missing IPv6 address');
  if (first === ':') return checkSix(whole);
  checkQuad(whole, whole);
  throw new UrlFault('invalid IP-literal');
}
