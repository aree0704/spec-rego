// L072-uri: the authority of a URL, `user:password@host:port` (Go's net/url). All texts are byte strings.
//
//   host   a name, or an IPv6 address in square brackets, the only place a `[` may stand; the port after it is
//          ASCII digits, and may be empty. A name's port starts at its last colon, in an http or https URL at
//          its first: there a name holds no colon
//   user   read after the host, so a bad host is told first; its bytes are letters, digits and `-._:~!$&'()*+,;=%@`

import { UrlFault, quoteBytes } from './bytes.js';
import { checkAddress } from './addr.js';
import { unescaped } from './escape.js';

const PORT = /^(:[0-9]*)?$/;
const USER = /^[A-Za-z0-9\-._:~!$&'()*+,;=%@]*$/;

function checkPort(port) {
  if (!PORT.test(port)) throw new UrlFault(`invalid port ${quoteBytes(port)} after host`);
  return port.slice(1);
}

function bracketed(host) {
  if (host[0] !== '[' || host.lastIndexOf('[') !== 0) throw new UrlFault('invalid IP-literal');
  const close = host.lastIndexOf(']');
  if (close < 0) throw new UrlFault("missing ']' in host");
  const port = checkPort(host.slice(close + 1));
  const inner = host.slice(1, close);
  const zone = inner.indexOf('%25');
  const hostname = zone < 0 ? unescaped(inner, 'host') : unescaped(inner.slice(0, zone), 'host') + unescaped(inner.slice(zone), 'zone');
  checkAddress(hostname);
  return { hostname, port };
}

function named(host, web) {
  const colon = web ? host.indexOf(':') : host.lastIndexOf(':');
  const port = colon < 0 ? '' : checkPort(host.slice(colon));
  const plain = unescaped(host, 'host');
  return { hostname: colon < 0 ? plain : plain.slice(0, plain.lastIndexOf(':')), port };
}

/** `{hostname, port}` of an authority, or a UrlFault. `web`: the URL's scheme is http or https. */
export function authorityOf(authority, web) {
  const at = authority.lastIndexOf('@');
  const host = authority.slice(at + 1);
  const found = host.includes('[') ? bracketed(host) : named(host, web);
  if (at < 0) return found;
  const user = authority.slice(0, at);
  if (!USER.test(user)) throw new UrlFault('net/url: invalid userinfo');
  const colon = user.indexOf(':');
  unescaped(colon < 0 ? user : user.slice(0, colon), 'other');
  if (colon >= 0) unescaped(user.slice(colon + 1), 'other');
  return found;
}
