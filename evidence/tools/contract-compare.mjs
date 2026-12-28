// 两套实现的九接口契约快照逐键比对。
// 唯一的归一化：booking-create 的 booked_at 为写入时刻 now()，统一记作 <now>。
// 用法：node evidence/tools/contract-compare.mjs a.json b.json
import { readFileSync } from "node:fs";

const [aPath, bPath] = process.argv.slice(2);
const a = JSON.parse(readFileSync(aPath, "utf8"));
const b = JSON.parse(readFileSync(bPath, "utf8"));

function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canon(v[k]);
    return out;
  }
  return v;
}

function normalize(step) {
  const body = JSON.parse(JSON.stringify(step.body));
  if (step.name === "booking-create" && body && typeof body.booked_at === "string") {
    body.booked_at = "<now>";
  }
  return { status: step.status, body: canon(body), cookieCleared: step.cookieCleared ?? null };
}

const lines = [];
let same = 0;
let diff = 0;
if (a.steps.length !== b.steps.length) throw new Error("step count differs");
for (let i = 0; i < a.steps.length; i++) {
  const sa = a.steps[i];
  const sb = b.steps[i];
  if (sa.name !== sb.name) throw new Error(`step ${i} name differs: ${sa.name} vs ${sb.name}`);
  const pa = JSON.stringify(normalize(sa));
  const pb = JSON.stringify(normalize(sb));
  if (pa === pb) {
    same++;
    lines.push(`OK   ${sa.name} status=${sa.status}`);
  } else {
    diff++;
    lines.push(`DIFF ${sa.name}`);
    lines.push(`  a: ${pa.slice(0, 600)}`);
    lines.push(`  b: ${pb.slice(0, 600)}`);
  }
}
lines.push(`total=${a.steps.length} same=${same} diff=${diff}`);
console.log(lines.join("\n"));
process.exitCode = diff === 0 ? 0 : 1;
