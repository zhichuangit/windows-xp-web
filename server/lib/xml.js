'use strict';
// 极简 XML 解析：千音爱听皮肤的 XML 只有元素 + 属性 + 注释，没有命名空间和文本内容。
// 解析成 { name, attrs, children }，属性名小写，天生长度够用且不会引入依赖。

function parseXML(text) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (text.startsWith('<?', i) || text.startsWith('<!', i)) {
      const end = text.indexOf('>', i);
      i = end < 0 ? n : end + 1;
      continue;
    }
    const end = findTagEnd(text, i + 1);
    if (end < 0) break;
    const inner = text.slice(i + 1, end);
    i = end + 1;
    if (inner[0] === '/') {
      const name = inner.slice(1).trim().toLowerCase();
      for (let d = stack.length - 1; d > 0; d--) {
        if (stack[d].name === name) { stack.length = d; break; }
      }
      continue;
    }
    const selfClosing = inner.endsWith('/');
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const node = parseTag(body);
    if (!node) continue;
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function findTagEnd(text, start) {
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '>') return i;
  }
  return -1;
}

function parseTag(body) {
  let i = 0;
  while (i < body.length && /\s/.test(body[i])) i++;
  const nameStart = i;
  while (i < body.length && !/[\s/>]/.test(body[i])) i++;
  const name = body.slice(nameStart, i).toLowerCase();
  if (!name) return null;
  const node = { name, attrs: {}, children: [] };
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++;
    if (i >= body.length) break;
    const keyStart = i;
    while (i < body.length && !/[\s=/>]/.test(body[i])) i++;
    const key = body.slice(keyStart, i).toLowerCase();
    while (i < body.length && /\s/.test(body[i])) i++;
    let value = '';
    if (body[i] === '=') {
      i++;
      while (i < body.length && /\s/.test(body[i])) i++;
      const quote = body[i];
      if (quote === '"' || quote === "'") {
        i++;
        const vStart = i;
        while (i < body.length && body[i] !== quote) i++;
        value = body.slice(vStart, i);
        i++;
      } else {
        const vStart = i;
        while (i < body.length && !/[\s/>]/.test(body[i])) i++;
        value = body.slice(vStart, i);
      }
    }
    if (key) node.attrs[key] = value;
  }
  return node;
}

function findChild(node, name) {
  if (!node) return null;
  for (const child of node.children) if (child.name === name) return child;
  return null;
}

function findDeep(node, name) {
  if (!node) return null;
  if (node.name === name) return node;
  for (const child of node.children) {
    const hit = findDeep(child, name);
    if (hit) return hit;
  }
  return null;
}

function attr(node, ...names) {
  if (!node) return '';
  for (const name of names) {
    if (node.attrs[name] != null && node.attrs[name] !== '') return node.attrs[name];
  }
  return '';
}

module.exports = { parseXML, findChild, findDeep, attr };
