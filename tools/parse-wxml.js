const VOID_TAGS = {
  image: true, input: true, switch: true, icon: true, progress: true,
  checkbox: true, radio: true, slider: true, video: true, camera: true,
};

/**
 * @typedef {{type:'element', tag:string, attrs:object, children:any[]}
 *          |{type:'text', text:string}} Node
 */

function parseWxml(src) {
  // 注释不参与模板解析。
  src = src.replace(/<!--[\s\S]*?-->/g, '');

  const root = { type: 'element', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf('<', i);

    if (lt < 0) {
      pushText(stack[stack.length - 1], src.slice(i));
      break;
    }

    if (lt > i) pushText(stack[stack.length - 1], src.slice(i, lt));

    const gt = findTagEnd(src, lt);
    if (gt < 0) break;

    const raw = src.slice(lt + 1, gt); // 标签内部
    i = gt + 1;

    if (raw[0] === '/') {
      // 闭合标签
      const name = raw.slice(1).trim();
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tag === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }

    const selfClose = raw.trimEnd().endsWith('/');
    const body = selfClose ? raw.trimEnd().slice(0, -1) : raw;
    const m = /^([\w-]+)/.exec(body.trim());
    if (!m) continue;

    const tag = m[1];
    const el = {
      type: 'element',
      tag: tag,
      attrs: parseAttrs(body.slice(m[0].length)),
      children: [],
    };
    stack[stack.length - 1].children.push(el);

    if (!selfClose && !VOID_TAGS[tag]) stack.push(el);
  }

  return root;
}

/** 找标签结束的 >，跳过引号里的内容。 */
function findTagEnd(src, start) {
  let quote = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '>') {
      return i;
    }
  }
  return -1;
}

function parseAttrs(text) {
  const attrs = {};
  const re = /([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? true;
  }
  return attrs;
}

function pushText(parent, text) {
  if (!text) return;
  if (!text.trim()) return; // 纯空白节点丢掉，不影响布局
  parent.children.push({ type: 'text', text: text });
}

module.exports = parseWxml;
