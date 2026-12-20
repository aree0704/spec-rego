// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
//   uri.parse     the parts of a URL as an object of strings, a part that is empty left out: scheme (in lower
//                 case), hostname (an IPv6 address without its brackets), port, path (unescaped), raw_path (the
//                 path as written where that is not how Go would escape it, else the path), raw_query and
//                 fragment (unescaped). User information is checked and dropped. A URL with a scheme and no `/`
//                 after it is opaque: only its scheme, query and fragment are told.
//   uri.is_valid  whether uri.parse would answer, and the text is not empty; false of anything but a string.
//
// A URL that cannot be read is `parse "<url>": <why>` in Go's words, the URL without its fragment unless the
// fragment is what is wrong.

import { UrlFault, bytesOf, textOfBytes } from './uri/bytes.js';
import { builtinError, operandOf } from '../core/operands.js';
import { escapedPath, unescaped } from './uri/escape.js';
import { authorityOf } from './uri/host.js';
import { defineBuiltin } from '../core/registry.js';
import { isString, objectOf } from '../core/value.js';
import { quote } from '../core/text.js';

const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;
const CONTROL = /[\u0000-\u001f\u007f]/;

// The scheme and what follows its colon.
function schemeOf(url) {
  if (url[0] === ':') throw new UrlFault('missing protocol scheme');
  const scheme = url.match(SCHEME)?.[1] ?? '';
  return [scheme.toLowerCase(), scheme === '' ? url : url.slice(scheme.length + 1)];
}

// What stands before the query, and the query: a lone `?` at the end asks nothing.
function queryOf(rest) {
  const at = rest.indexOf('?');
  if (at < 0) return [rest, ''];
  return [rest.slice(0, at), rest.slice(at + 1)];
}

function pathOf(written) {
  const path = unescaped(written, 'other');
  return { path, raw_path: escapedPath(path) === written ? path : written };
}

// A URL without its fragment.
function partsOf(url) {
  if (CONTROL.test(url)) throw new UrlFault('net/url: invalid control character in URL');
  if (url === '*') return { path: '*', raw_path: '*' };
  const [scheme, afterScheme] = schemeOf(url);
  const [rest, query] = queryOf(afterScheme);
  if (rest[0] !== '/') {
    if (scheme !== '') return { scheme, raw_query: query };
    if (rest.split('/')[0].includes(':')) throw new UrlFault('first path segment in URL cannot contain colon');
  }
  if (!rest.startsWith('//') || (scheme === '' && rest.startsWith('///'))) return { scheme, ...pathOf(rest), raw_query: query };
  const slash = rest.indexOf('/', 2);
  const host = authorityOf(slash < 0 ? rest.slice(2) : rest.slice(2, slash), scheme === 'http' || scheme === 'https');
  return { scheme, ...host, ...pathOf(slash < 0 ? '' : rest.slice(slash)), raw_query: query };
}

class ParseFault extends Error {}

// What `read` answers, its UrlFault told as a ParseFault that names the URL.
function naming(url, read) {
  try {
    return read();
  } catch (e) {
    if (e instanceof UrlFault) throw new ParseFault(`parse ${quote(url)}: ${e.message}`);
    throw e;
  }
}

// The parts of a URL, as byte strings, or a ParseFault.
function parsed(text) {
  const hash = text.indexOf('#');
  if (hash < 0) return naming(text, () => partsOf(bytesOf(text)));
  const parts = naming(text.slice(0, hash), () => partsOf(bytesOf(text.slice(0, hash))));
  return { ...parts, fragment: naming(text, () => unescaped(bytesOf(text.slice(hash + 1)), 'other')) };
}

const KEYS = ['fragment', 'hostname', 'path', 'port', 'raw_path', 'raw_query', 'scheme'];

function parse(name, text) {
  try {
    const parts = parsed(text);
    return objectOf(KEYS.filter((key) => (parts[key] ?? '') !== '').map((key) => [key, textOfBytes(parts[key])]));
  } catch (e) {
    if (e instanceof ParseFault) throw builtinError(name, e.message);
    throw e;
  }
}

function isValid(text) {
  try {
    parsed(text);
    return text !== '';
  } catch (e) {
    if (e instanceof ParseFault) return false;
    throw e;
  }
}

defineBuiltin('uri.parse', { fn: ([text]) => parse('uri.parse', operandOf('uri.parse', 1, text, 'string')) });
defineBuiltin('uri.is_valid', { fn: ([text]) => isString(text) && isValid(text) });
