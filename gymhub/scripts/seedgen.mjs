// 合成数据生成器：固定种子、固定锚点，跨平台跨次运行逐字节一致。
// 所有姓名/门店/教练均为合成内容，不对应任何真实个人或机构。
export const SEED = 20261227;
export const ANCHOR = "2026-12-27T00:00:00.000Z";
export const ANCHOR_MS = Date.parse(ANCHOR);
export const DAY_MS = 86400000;

export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed = SEED) {
  const r = mulberry32(seed);
  return {
    next: r,
    int(min, max) {
      return min + Math.floor(r() * (max - min + 1));
    },
    pick(arr) {
      return arr[Math.floor(r() * arr.length)];
    },
    chance(p) {
      return r() < p;
    },
    hex(len) {
      let s = "";
      for (let i = 0; i < len; i++) s += "0123456789abcdef"[Math.floor(r() * 16)];
      return s;
    }
  };
}

export function pad(n, width) {
  return String(n).padStart(width, "0");
}

export function iso(ms) {
  return new Date(ms).toISOString();
}

export function ymd(ms) {
  return new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
}
