// L072-uri: percent-escapes, part by part of a URL (Go's net/url unescape and escape). All texts are byte strings.
//
//   every part   a `%` takes two hexadecimal digits, else the fault quotes the three bytes from it
//   host         an escape may spell only a byte of 0x80 and over, or `%25`; an ASCII byte a host cannot hold is
//                a fault of its own
//   zone         after the `%25` of an IPv6 zone an escape may spell a space or any byte a host can hold
//   path         written back, every byte is %XX in capitals but letters, digits and `-_.~$&+,/:;=@`

import { UrlFault, quoteBytes } from './bytes.js';

const HOST_PLAIN = /[A-Za-z0-9\-_.~!$&'()*+,;=:[\]<>"]/;
const PATH_PLAIN = /[A-Za-z0-9\-_.~$&+,/:;=@]/;
const HEX_PAIR = /^[0-9A-Fa-f]{2}$/;

const hostHolds = (code) => code >= 0x80 || HOST_PLAIN.test(String.fromCharCode(code));

// Whether a part takes the escape of this byte.
const TAKES = {
  host: (code, escape) => code >= 0x80 || escape === '%25',
  zone: (code, escape) => escape === '%25' || code === 0x20 || (code < 0x80 && hostHolds(code)),
  other: () => true,
};

/** The bytes a part of a URL spells, or a UrlFault. `part` is host, zone or other. */
export function unescaped(text, part) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '%') {
      const pair = text.slice(i + 1, i + 3);
      if (!HEX_PAIR.test(pair)) throw new UrlFault(`invalid URL escape ${quoteBytes(text.slice(i, i + 3))}`);
      const code = parseInt(pair, 16);
      if (!TAKES[part](code, `%${pair}`)) throw new UrlFault(`invalid URL escape ${quoteBytes(`%${pair}`)}`);
      out += String.fromCharCode(code);
      i += 2;
    } else {
      if (part !== 'other' && !hostHolds(ch.charCodeAt(0))) throw new UrlFault(`invalid character ${quoteBytes(ch)} in host name`);
      out += ch;
    }
  }
  return out;
}

/** A path's bytes written back with Go's default escapes. */
export function escapedPath(bytes) {
  let out = '';
  for (const ch of bytes) out += PATH_PLAIN.test(ch) ? ch : `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;
  return out;
}
