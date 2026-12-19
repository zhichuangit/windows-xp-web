// LRC 解析：支持一行多时间戳、[offset:]、增强格式 <mm:ss.xx>、以及没有时间轴时的纯文本兜底。
// 返回值固定是 { lines, offset, meta }：
//   lines 每项 { time, text, translation }，time 已经加上 offset（秒），可直接和播放进度比。
//   以前这里返回对象、而调用方当数组用（lyricLines.length 恒为 undefined），歌词永远不会高亮。

const STAMP_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const TAG_RE = /^\[(ti|ar|al|by|au|length|re|ve|offset)\s*:[^\]]*\]$/i;
// 增强格式 <00:12.34> 只有时间、没有正文时是逐字时间戳，按行提取会得到空串，直接忽略。
const ENHANCED_RE = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

function toSeconds(min, sec, frac) {
  let ms = 0;
  if (frac) {
    const digits = String(frac);
    // 两位是百分秒、三位是毫秒；一位按十分秒处理，统一换算到毫秒。
    ms = digits.length === 1 ? Number(digits) * 100
      : digits.length === 2 ? Number(digits) * 10
        : Number(digits.slice(0, 3));
  }
  return Number(min) * 60 + Number(sec) + ms / 1000;
}

export function parseLRC(text) {
  const empty = { lines: [], offset: 0, meta: {} };
  if (!text || typeof text !== 'string') return empty;
  const source = text.replace(/^\uFEFF/, '');
  const lines = [];
  const meta = {};
  let offset = 0;

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    const offsetMatch = /^\[offset\s*:\s*([+-]?\d+)\s*\]$/i.exec(line);
    if (offsetMatch) {
      offset = parseInt(offsetMatch[1], 10) / 1000;
      continue;
    }
    const metaMatch = /^\[(ti|ar|al|by|au|length|re|ve)\s*:\s*([^\]]*)\]$/i.exec(line);
    if (metaMatch) {
      meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
      continue;
    }
    // 纯标签行（[00:00.00] 后面什么都没有）也别当成歌词
    if (TAG_RE.test(line)) continue;

    const stamps = [];
    let m;
    STAMP_RE.lastIndex = 0;
    while ((m = STAMP_RE.exec(line))) stamps.push(toSeconds(m[1], m[2], m[3]));
    if (!stamps.length) continue;

    const content = line
      .replace(STAMP_RE, '')
      .replace(ENHANCED_RE, '')
      .trim();
    if (!content) continue;

    for (const time of stamps) lines.push({ time, text: content, translation: '' });
  }

  lines.sort((a, b) => a.time - b.time);
  // offset 提前落到每一行上，调用方不用再记一遍；负偏移押到 0，避免出现负时间轴。
  const shifted = lines.map((line) => ({
    time: Math.max(0, line.time + offset),
    text: line.text,
    translation: line.translation,
  }));
  // 同一时间戳重复出现（多时间戳写重了）只留第一条，否则高亮会在两行之间跳。
  const dedup = [];
  for (const line of shifted) {
    const last = dedup[dedup.length - 1];
    if (last && Math.abs(last.time - line.time) < 0.001 && last.text === line.text) continue;
    dedup.push(line);
  }
  return { lines: dedup, offset, meta };
}

// 二分查找当前行；返回 -1 表示还没到第一句。
export function lyricIndexAt(lines, time) {
  if (!lines || !lines.length) return -1;
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

// 当前行的演唱进度，用于卡拉 OK 逐字高亮；末行按歌词长度估一个时长。
export function lyricProgress(lines, index, time) {
  if (!lines || index < 0 || index >= lines.length) return 0;
  const start = lines[index].time;
  const end = index + 1 < lines.length ? lines[index + 1].time : start + Math.max(2, estimateDuration(lines[index].text));
  if (end <= start) return 0;
  return Math.max(0, Math.min(1, (time - start) / (end - start)));
}

function estimateDuration(text) {
  return Math.max(2, String(text || '').length * 0.35);
}
