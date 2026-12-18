'use strict';
// ============================================================================
// xml.js — a small, forgiving XML reader for podcast feeds.
//
// Podcast feeds are XML, but plenty of them bend the rules, so this reader
// never gives up: unknown entities are kept as they are, a closing tag that
// doesn't match closes back to the nearest element with that name, and
// anything unclosed at the end is simply closed.
//
// The result is a tree of { name, attrs, children, text } objects. Names are
// lower-cased and keep their prefix (e.g. "itunes:image").
// ============================================================================

// Named entities: XML's five, plus HTML ones that turn up in real feeds.
const ENTITIES = {
  lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '\u2013', mdash: '\u2014',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', hellip: '\u2026', copy: '\u00a9',
  reg: '\u00ae', trade: '\u2122', eacute: '\u00e9', egrave: '\u00e8', aacute: '\u00e1', oacute: '\u00f3',
  iacute: '\u00ed', uacute: '\u00fa', ntilde: '\u00f1', uuml: '\u00fc', ouml: '\u00f6', auml: '\u00e4', bull: '\u2022', middot: '\u00b7',
};

// Turn "&amp;", "&#39;" and "&#x2019;" into the characters they stand for.
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    const v = ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

// Read a start tag's attributes: name="value", name='value' or name=value.
function readAttrs(s) {
  const attrs = {};
  const re = /([^\s=/]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+)))?/g;
  let m;
  while ((m = re.exec(s))) attrs[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

// Parse XML text into a tree. Returns the root: { name: '#root', children: [...] }.
function parse(text) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) { top().text += decode(text.slice(i)); break; }
    if (lt > i) top().text += decode(text.slice(i, lt));        // text before the tag
    if (text.startsWith('<!--', lt)) {                          // comment: skip
      const e = text.indexOf('-->', lt + 4);
      i = e < 0 ? n : e + 3;
    } else if (text.startsWith('<![CDATA[', lt)) {              // CDATA: text taken as it is
      const e = text.indexOf(']]>', lt + 9);
      top().text += text.slice(lt + 9, e < 0 ? n : e);
      i = e < 0 ? n : e + 3;
    } else if (text.startsWith('<?', lt)) {                     // <?xml ...?>: skip
      const e = text.indexOf('?>', lt + 2);
      i = e < 0 ? n : e + 2;
    } else if (text.startsWith('<!', lt)) {                     // <!DOCTYPE ...[ ... ]>: skip
      let j = lt + 2;
      let depth = 0;
      while (j < n && !(text[j] === '>' && depth <= 0)) { if (text[j] === '[') depth++; else if (text[j] === ']') depth--; j++; }
      i = j + 1;
    } else if (text[lt + 1] === '/') {                          // </name>: close it
      const e = text.indexOf('>', lt);
      const name = text.slice(lt + 2, e < 0 ? n : e).trim().toLowerCase();
      const at = stack.map((el) => el.name).lastIndexOf(name);
      if (at > 0) stack.length = at;                            // close it and anything left open inside it
      i = e < 0 ? n : e + 1;
    } else {                                                    // <name attr="..."> or <name/>
      // Find the closing ">", skipping any inside quoted attribute values.
      let j = lt + 1;
      let quote = '';
      while (j < n) {
        const c = text[j];
        if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break;
        j++;
      }
      let inner = text.slice(lt + 1, j);
      const selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1);
      const name = (/^[^\s/>]+/.exec(inner) || [''])[0].toLowerCase();
      if (name) {
        const el = { name, attrs: readAttrs(inner.slice(name.length)), children: [], text: '' };
        top().children.push(el);
        if (!selfClosing) stack.push(el);
      }
      i = j + 1;
    }
  }
  return root;
}

// ---------- Looking things up in the tree ----------

// The first direct child with one of these names (or undefined).
const child = (el, ...names) => el && el.children.find((c) => names.includes(c.name));
// All direct children with this name.
const children = (el, name) => (el ? el.children.filter((c) => c.name === name) : []);
// The first element with this name anywhere below `el` (depth-first).
function find(el, name) {
  for (const c of (el && el.children) || []) {
    if (c.name === name) return c;
    const deeper = find(c, name);
    if (deeper) return deeper;
  }
  return undefined;
}
// An element's text, including text inside any elements nested in it, trimmed.
function textOf(el) {
  if (!el) return '';
  const parts = [el.text];
  for (const c of el.children) parts.push(textOf(c));
  return parts.join('').trim();
}

module.exports = { parse, child, children, find, textOf, decode };
