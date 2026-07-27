/**
 * コメント・docstring を空白にマスク（行番号を保つ）。
 * 代入などの文字列リテラル（例: x = """192.168.1.1"""）は残す。
 */

function langFamily(rel) {
  const r = String(rel || "").replace(/\\/g, "/").toLowerCase();
  if (/\.py$/.test(r)) return "py";
  if (/\.(js|ts|tsx|jsx|css)$/.test(r)) return "js";
  if (/\.(yaml|yml|toml|sh)$/.test(r)) return "hash";
  return "plain";
}

function stripTrailingHashComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && (inSingle || inDouble)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble) return line.slice(0, i);
  }
  return line;
}

/**
 * docstring 判定用: 直前の有意文字（空白行・行コメントをスキップ）。
 * @returns {string} 1 文字、またはファイル先頭なら ""
 */
function prevSignificantChar(text, index) {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  const beforeOnLine = text.slice(lineStart, index).replace(/[ \t]+$/g, "");
  if (beforeOnLine.length) {
    return beforeOnLine[beforeOnLine.length - 1];
  }

  let pos = lineStart - 2;
  while (pos >= 0) {
    const ls = text.lastIndexOf("\n", pos) + 1;
    const rawLine = text.slice(ls, pos + 1);
    const code = stripTrailingHashComment(rawLine).trim();
    if (!code) {
      pos = ls - 2;
      continue;
    }
    return code[code.length - 1];
  }
  return "";
}

/**
 * 式の一部（文字列リテラルとして残す）なら true。
 * ファイル先頭・`:` 直後（スイート）は docstring → false。
 */
function isExpressionStringContext(prev) {
  if (!prev) return false;
  if (prev === ":") return false;
  return true;
}

function maskRange(chars, start, end) {
  for (let i = start; i < end && i < chars.length; i++) {
    if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
  }
}

function maskPython(text) {
  const chars = text.split("");
  let i = 0;
  const n = chars.length;

  while (i < n) {
    const ch = chars[i];

    if (ch === "#") {
      const start = i;
      while (i < n && chars[i] !== "\n") i += 1;
      maskRange(chars, start, i);
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      const triple = text.startsWith(quote + quote + quote, i);
      const delimLen = triple ? 3 : 1;
      const prev = prevSignificantChar(text, i);
      const maskAsDoc = triple && !isExpressionStringContext(prev);
      const start = i;
      i += delimLen;
      if (triple) {
        while (i < n) {
          if (text.startsWith(quote + quote + quote, i)) {
            i += 3;
            break;
          }
          if (chars[i] === "\\" && i + 1 < n) {
            i += 2;
            continue;
          }
          i += 1;
        }
      } else {
        while (i < n) {
          if (chars[i] === "\\") {
            i += 2;
            continue;
          }
          if (chars[i] === quote) {
            i += 1;
            break;
          }
          if (chars[i] === "\n") break;
          i += 1;
        }
      }
      if (maskAsDoc) maskRange(chars, start, i);
      continue;
    }

    i += 1;
  }

  return chars.join("");
}

function maskJsFamily(text) {
  const chars = text.split("");
  let i = 0;
  const n = chars.length;

  while (i < n) {
    const ch = chars[i];
    const next = i + 1 < n ? chars[i + 1] : "";

    if (ch === "/" && next === "/") {
      const start = i;
      i += 2;
      while (i < n && chars[i] !== "\n") i += 1;
      maskRange(chars, start, i);
      continue;
    }

    if (ch === "/" && next === "*") {
      const start = i;
      i += 2;
      while (i < n - 1) {
        if (chars[i] === "*" && chars[i + 1] === "/") {
          i += 2;
          break;
        }
        i += 1;
      }
      maskRange(chars, start, i);
      continue;
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < n) {
        if (chars[i] === "\\") {
          i += 2;
          continue;
        }
        if (quote === "`" && chars[i] === "$" && chars[i + 1] === "{") {
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            if (chars[i] === "{") depth += 1;
            else if (chars[i] === "}") depth -= 1;
            i += 1;
          }
          continue;
        }
        if (chars[i] === quote) {
          i += 1;
          break;
        }
        if (quote !== "`" && chars[i] === "\n") break;
        i += 1;
      }
      continue;
    }

    i += 1;
  }

  return chars.join("");
}

/** YAML/TOML/sh: 文字列外の # 行コメントのみ */
function maskHashLineComments(text) {
  const lines = text.split(/(?<=\n)/);
  const out = [];
  for (const line of lines) {
    let inSingle = false;
    let inDouble = false;
    let cut = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === "\\" && (inSingle || inDouble)) {
        i += 1;
        continue;
      }
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle) inDouble = !inDouble;
      else if (ch === "#" && !inSingle && !inDouble) {
        cut = i;
        break;
      }
    }
    if (cut < 0) out.push(line);
    else {
      const nl = line.endsWith("\r\n") ? "\r\n" : line.endsWith("\n") ? "\n" : "";
      const body = nl ? line.slice(0, -nl.length) : line;
      out.push(body.slice(0, cut) + " ".repeat(Math.max(0, body.length - cut)) + nl);
    }
  }
  return out.join("");
}

/**
 * @param {string} text
 * @param {string} rel
 * @param {{ includeInactiveRegions?: boolean }} [options]
 */
function maskInactiveCodeRegions(text, rel, options = {}) {
  if (options.includeInactiveRegions === true) return String(text || "");
  const src = String(text || "");
  const family = langFamily(rel);
  if (family === "py") return maskPython(src);
  if (family === "js") return maskJsFamily(src);
  if (family === "hash") return maskHashLineComments(src);
  return src;
}

module.exports = {
  maskInactiveCodeRegions,
  langFamily,
  isExpressionStringContext,
  prevSignificantChar,
};
