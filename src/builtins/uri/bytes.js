// L072-uri: a URL as Go holds it, a string of bytes. Here a "byte string" is a JavaScript string whose every
// character is one UTF-8 byte (0 to 255), so an escape that decodes to half a character stays what it is.

import { quote } from '../../core/text.js';

const hex2 = (n) => n.toString(16).padStart(2, '0');

/** The UTF-8 bytes of a text, as a byte string. */
export function bytesOf(text) {
  let out = '';
  for (const ch of text) {
    if (ch.codePointAt(0) < 0x80) out += ch;
    else if (/[\ud800-\udfff]/.test(ch) && ch.length === 1) out += '\u00ef\u00bf\u00bd';
    else out += encodeURIComponent(ch).replace(/%(..)/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  }
  return out;
}

const sizeOf = (lead) => (lead < 0x80 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4);

// The character that starts at byte `i`, or undefined where the bytes there are no UTF-8 character.
function charAt(bytes, i) {
  const lead = bytes.charCodeAt(i);
  if (lead < 0x80) return bytes[i];
  const part = bytes.slice(i, i + sizeOf(lead));
  try {
    return decodeURIComponent([...part].map((b) => `%${hex2(b.charCodeAt(0))}`).join(''));
  } catch {
    return undefined;
  }
}

// The byte string in pieces: each whole character as text, each stray byte as its number.
function pieces(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; ) {
    const ch = charAt(bytes, i);
    out.push(ch ?? bytes.charCodeAt(i));
    i += ch === undefined ? 1 : sizeOf(bytes.charCodeAt(i));
  }
  return out;
}

/** The text of a byte string, a byte that is no part of a character read as U+FFFD. */
export function textOfBytes(bytes) {
  return pieces(bytes)
    .map((piece) => (typeof piece === 'string' ? piece : '\ufffd'))
    .join('');
}

/** A byte string in double quotes as Go's strconv.Quote writes it: a stray byte is \xNN. */
export function quoteBytes(bytes) {
  const body = pieces(bytes).map((piece) => (typeof piece === 'string' ? quote(piece).slice(1, -1) : `\\x${hex2(piece)}`));
  return `"${body.join('')}"`;
}

/** What a URL is refused for, in Go's words, before the `parse "<url>": ` that names it. */
export class UrlFault extends Error {}
