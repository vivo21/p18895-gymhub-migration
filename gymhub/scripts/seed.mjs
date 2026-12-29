// 合成数据种子：把 gymhub 库重置为「迁移前」状态。
// 写入：legacy_* 旧表（旧 Express 系统的表）+ schema_meta（新站 schema 版本=1）。
// 不建任何新表——新表由 migrate.js up 建立并迁入。
// 全部数据由固定种子 SEED=20261227 生成，姓名/门店/教练/手机号均为合成内容。
import pg from "pg";
import crypto from "node:crypto";
import { SEED, ANCHOR_MS, DAY_MS, makeRng, pad, iso, ymd } from "./seedgen.mjs";

const { Client } = pg;
const DB_URL = process.env.DATABASE_URL || "postgres://postgres:clawhunt123@127.0.0.1:5433/gymhub";

const RESET_SQL = `
DROP TABLE IF EXISTS
  legacy_stores, legacy_plans, legacy_members, legacy_classes, legacy_bookings,
  legacy_sessions, legacy_reminders, legacy_meta,
  schema_meta, migration_runs,
  stores, plans, members, classes, bookings, sessions, reminders, transfers
CASCADE;

CREATE TABLE legacy_stores (
  id integer PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  city text NOT NULL
);
CREATE TABLE legacy_plans (
  id integer PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  duration_days integer NOT NULL,
  price_cents integer NOT NULL
);
CREATE TABLE legacy_members (
  id integer PRIMARY KEY,
  member_no text NOT NULL UNIQUE,
  name text NOT NULL,
  phone text NOT NULL UNIQUE,
  email text NOT NULL,
  level_code text NOT NULL,
  home_store_id integer NOT NULL,
  status text NOT NULL,
  password_hash text NOT NULL,
  joined_at timestamptz NOT NULL,
  frozen_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE TABLE legacy_classes (
  id integer PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  store_id integer NOT NULL,
  coach text NOT NULL,
  starts_at timestamptz NOT NULL,
  duration_min integer NOT NULL,
  room text NOT NULL,
  capacity integer NOT NULL
);
CREATE TABLE legacy_bookings (
  id integer PRIMARY KEY,
  member_id integer NOT NULL,
  class_id integer NOT NULL,
  status text NOT NULL,
  booked_at timestamptz NOT NULL,
  cancelled_at timestamptz,
  source text NOT NULL
);
CREATE TABLE legacy_sessions (
  token text PRIMARY KEY,
  member_id integer NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE TABLE legacy_reminders (
  id integer PRIMARY KEY,
  member_id integer NOT NULL,
  kind text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  sent_at timestamptz NOT NULL
);
CREATE TABLE legacy_meta (
  key text PRIMARY KEY,
  value text NOT NULL
);
CREATE TABLE schema_meta (
  key text PRIMARY KEY,
  value text NOT NULL
);
`;

const SURNAMES = "王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤".split("");
const GIVEN = "伟芳娜秀英敏静丽强磊军洋勇艳杰娟涛明超秀霞平刚桂英文辉玲鹏华红玉兰飞燕鑫宇浩然子涵欣怡梓轩雨桐思远嘉怡俊杰晨曦诗涵一诺若曦佳琪".split("");
const COACH_SURNAME = "陈黄周徐孙马朱胡高林".split("");
const CLASS_NAMES = [
  "流瑜伽", "普拉提核心", "动感单车", "搏击操", "杠铃塑形", "尊巴舞", "HIIT 燃脂", "拉伸恢复",
  "青少年体适能", "水中健身", "太极入门", "肚皮舞", "攀岩基础", "划船机训练", "蹦床有氧", "TRX 悬挂",
  "壶铃循环", "拳击私教", "核心稳定", "肩颈修复", "臀腿雕刻", "有氧操", "拉丁舞", "街舞",
  "咏春拳", "瑜伽冥想", "空中瑜伽", "背部训练", "体能循环", "深蹲专项", "硬拉技术", "冲刺间歇",
  "战绳训练", "踏板操", "健身球", "引体向上", "核心普拉提", "巴西柔术", "跑步机间歇", "有氧啦啦操"
];

function scryptHash(password, saltHex) {
  // N=1024 是同档里最小的 2 的幂，3000 个会员共用 64 个盐，种子生成 < 1s；
  // 校验端从哈希串读参数，不写死。
  const hash = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), 32, { N: 1024, r: 8, p: 1 }).toString("hex");
  return `scrypt$1024$8$1$${saltHex}$${hash}`;
}

async function bulk(c, table, cols, rows) {
  const chunk = 2000;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params = cols.map((_, j) => part.map((r) => r[j]));
    const ph = cols.map((col, j) => `$${j + 1}::${col.type}[]`).join(", ");
    await c.query(
      `INSERT INTO ${table} (${cols.map((col) => col.name).join(", ")}) SELECT * FROM unnest(${ph})`,
      params
    );
  }
}

async function main() {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  await c.query("SET TIME ZONE 'UTC'");
  await c.query(RESET_SQL);

  const R = makeRng(SEED);

  // ---- 门店 5 ----
  const stores = [
    [1, "ST-01", "望京活力店", "北京"],
    [2, "ST-02", "徐汇滨江店", "上海"],
    [3, "ST-03", "天河悦动店", "广州"],
    [4, "ST-04", "南山海岸店", "深圳"],
    [5, "ST-05", "西湖湖滨店", "杭州"]
  ];
  await bulk(c, "legacy_stores", [
    { name: "id", type: "int" }, { name: "code", type: "text" }, { name: "name", type: "text" }, { name: "city", type: "text" }
  ], stores);

  // ---- 会籍 12 ----
  const plans = [
    [1, "PL-01", "月卡·基础", 30, 19900],
    [2, "PL-02", "季卡·基础", 90, 52900],
    [3, "PL-03", "半年卡·标准", 180, 99900],
    [4, "PL-04", "年卡·标准", 365, 179900],
    [5, "PL-05", "双年卡·尊享", 730, 329900],
    [6, "PL-06", "家庭月卡", 30, 29900],
    [7, "PL-07", "家庭年卡", 365, 279900],
    [8, "PL-08", "学生月卡", 30, 13900],
    [9, "PL-09", "学生季卡", 90, 37900],
    [10, "PL-10", "私教月卡", 30, 89900],
    [11, "PL-11", "企业年卡", 365, 149900],
    [12, "PL-12", "钻石双年卡", 730, 459900]
  ];
  await bulk(c, "legacy_plans", [
    { name: "id", type: "int" }, { name: "code", type: "text" }, { name: "name", type: "text" },
    { name: "duration_days", type: "int" }, { name: "price_cents", type: "int" }
  ], plans);

  // ---- 会员 3000 ----
  const PW = "gympass123";
  const salts = Array.from({ length: 64 }, (_, i) => crypto.createHash("md5").update(`gymhub-salt-${i}`).digest("hex"));
  const hashes = salts.map((s) => scryptHash(PW, s));

  const memberRows = [];
  for (let id = 1; id <= 3000; id++) {
    const name = R.pick(SURNAMES) + R.pick(GIVEN) + (R.chance(0.55) ? R.pick(GIVEN) : "");
    const phone = `139${pad(id, 8)}`;
    const email = `member${pad(id, 4)}@example.test`;
    const levelCode = `PL-${pad(1 + (id % 12), 2)}`;
    const homeStore = 1 + (id % 5);
    let status = "active";
    if (id > 2910 && id <= 2955) status = "frozen";
    else if (id > 2955 && id <= 2970) status = "transferred";
    else if (id > 2970) status = "disabled";
    const joinedAt = ANCHOR_MS - (60 + Math.floor(R.next() * 1000)) * DAY_MS;
    let expiresAt;
    if (id <= 300) expiresAt = ANCHOR_MS - (1 + (id % 60)) * DAY_MS; // 已过期
    else if (id <= 360) expiresAt = ANCHOR_MS + (1 + (id % 7)) * DAY_MS; // 7 天内到期（提醒扫描目标）
    else expiresAt = ANCHOR_MS + (10 + (id % 390)) * DAY_MS;
    const frozenAt = status === "frozen" ? ANCHOR_MS - (1 + (id % 20)) * DAY_MS : null;
    memberRows.push([
      id, `GH-${pad(id, 6)}`, name, phone, email, levelCode, homeStore, status,
      hashes[id % 64], iso(joinedAt), frozenAt === null ? null : iso(frozenAt), iso(expiresAt)
    ]);
  }
  await bulk(c, "legacy_members", [
    { name: "id", type: "int" }, { name: "member_no", type: "text" }, { name: "name", type: "text" },
    { name: "phone", type: "text" }, { name: "email", type: "text" }, { name: "level_code", type: "text" },
    { name: "home_store_id", type: "int" }, { name: "status", type: "text" }, { name: "password_hash", type: "text" },
    { name: "joined_at", type: "timestamptz" }, { name: "frozen_at", type: "timestamptz" }, { name: "expires_at", type: "timestamptz" }
  ], memberRows);

  // ---- 课程 40 ----
  const classRows = [];
  const classCapacity = {};
  const classStartsMs = {};
  for (let id = 1; id <= 40; id++) {
    const storeId = 1 + ((id - 1) % 5);
    const coach = `教练·${COACH_SURNAME[id % COACH_SURNAME.length]}`;
    const dayOffset = 1 + ((id * 3) % 45);
    const hour = 7 + ((id * 5) % 14);
    const startsMs = ANCHOR_MS + dayOffset * DAY_MS + hour * 3600000;
    const cap = 12 + ((id * 7) % 19); // 12..30
    classCapacity[id] = cap;
    classStartsMs[id] = startsMs;
    classRows.push([
      id, `CL-${pad(id, 3)}`, CLASS_NAMES[id - 1], storeId, coach, iso(startsMs),
      [45, 60, 90][id % 3], `${"ABC"[id % 3]} 教室`, cap
    ]);
  }
  await bulk(c, "legacy_classes", [
    { name: "id", type: "int" }, { name: "code", type: "text" }, { name: "name", type: "text" },
    { name: "store_id", type: "int" }, { name: "coach", type: "text" }, { name: "starts_at", type: "timestamptz" },
    { name: "duration_min", type: "int" }, { name: "room", type: "text" }, { name: "capacity", type: "int" }
  ], classRows);

  // ---- 预约 60000 ----
  const bookingRows = [];
  const bookedCount = {};
  const statusCount = { booked: 0, cancelled: 0, attended: 0 };
  const sources = ["web", "miniapp", "frontdesk"];
  for (let i = 1; i <= 60000; i++) {
    const classId = 1 + ((i * 7) % 40);
    const memberId = 1 + ((i * 13) % 3000);
    const capBooked = Math.floor(classCapacity[classId] * 0.5);
    let status;
    if ((bookedCount[classId] || 0) < capBooked && R.chance(0.8)) status = "booked";
    else if (R.chance(0.35)) status = "cancelled";
    else status = "attended";
    if (status === "booked") bookedCount[classId] = (bookedCount[classId] || 0) + 1;
    statusCount[status]++;
    const startsMs = classStartsMs[classId];
    const bookedAt = startsMs - (1 + Math.floor(R.next() * 10)) * DAY_MS - R.int(0, 3600) * 1000;
    const cancelledAt = status === "cancelled" ? bookedAt + (1 + R.int(0, 47)) * 3600000 : null;
    bookingRows.push([
      i, memberId, classId, status, iso(bookedAt), cancelledAt === null ? null : iso(cancelledAt), R.pick(sources)
    ]);
  }
  await bulk(c, "legacy_bookings", [
    { name: "id", type: "int" }, { name: "member_id", type: "int" }, { name: "class_id", type: "int" },
    { name: "status", type: "text" }, { name: "booked_at", type: "timestamptz" },
    { name: "cancelled_at", type: "timestamptz" }, { name: "source", type: "text" }
  ], bookingRows);

  // ---- 会话 28（20 有效 / 5 过期 / 3 已吊销）----
  // 有效/过期时间相对灌库时刻（RUN_MS）滚动生成，token 与成员映射仍由固定 RNG
  // 决定。此前锚定 2026-12-27 时有效会话最晚 2027-01-27 08:00（北京时间）整体
  // 失效，之后复跑 a3 必红；滚动后判分可在任意日期复跑（返工 6170，2026-12-29）。
  // 临界语义不变：20 条有效 = now+31 天，5 条过期 = now-10 天，3 条已吊销 = now+10 天到期。
  const RUN_MS = Date.now();
  const sessionRows = [];
  const liveTokens = [];
  for (let i = 1; i <= 28; i++) {
    const token = R.hex(64);
    let expiresAt = RUN_MS + 31 * DAY_MS;
    let createdAt = RUN_MS - DAY_MS;
    let revokedAt = null;
    if (i > 20 && i <= 25) {
      createdAt = RUN_MS - 40 * DAY_MS;
      expiresAt = RUN_MS - 10 * DAY_MS;
    } else if (i > 25) {
      expiresAt = RUN_MS + 10 * DAY_MS;
      revokedAt = RUN_MS - 3600000;
    } else {
      liveTokens.push(token);
    }
    sessionRows.push([token, i, iso(createdAt), iso(expiresAt), revokedAt === null ? null : iso(revokedAt)]);
  }
  await bulk(c, "legacy_sessions", [
    { name: "token", type: "text" }, { name: "member_id", type: "int" }, { name: "created_at", type: "timestamptz" },
    { name: "expires_at", type: "timestamptz" }, { name: "revoked_at", type: "timestamptz" }
  ], sessionRows);

  // ---- 提醒 20000 ----
  const reminderRows = [];
  const usedKeys = new Set();
  let rid = 0;
  // 前 20 条：即将到期会员 301..320 已经发过 expiry 提醒
  for (let mid = 301; mid <= 320; mid++) {
    const expMs = ANCHOR_MS + (1 + (mid % 7)) * DAY_MS;
    const key = `expiry:${mid}:${ymd(expMs)}`;
    usedKeys.add(key);
    reminderRows.push([++rid, mid, "expiry", key, iso(ANCHOR_MS - DAY_MS)]);
  }
  // 其余 expiry 提醒：给非「即将到期」会员，按 2026 年内不同日期造唯一键
  while (rid < 12000) {
    const mid = 1000 + Math.floor(R.next() * 1911); // 1000..2910
    const day = 1 + Math.floor(R.next() * 350);
    const key = `expiry:${mid}:2026${pad(day, 3)}`;
    if (usedKeys.has(key)) continue;
    usedKeys.add(key);
    reminderRows.push([++rid, mid, "expiry", key, iso(ANCHOR_MS - R.int(1, 30) * DAY_MS)]);
  }
  // class_reminder：按预约 id 造唯一键
  while (rid < 20000) {
    const bid = 1 + Math.floor(R.next() * 60000);
    const key = `class:${bid}`;
    if (usedKeys.has(key)) continue;
    const row = bookingRows[bid - 1];
    usedKeys.add(key);
    reminderRows.push([++rid, row[1], "class_reminder", key, iso(Date.parse(row[4]) - 3600000)]);
  }
  await bulk(c, "legacy_reminders", [
    { name: "id", type: "int" }, { name: "member_id", type: "int" }, { name: "kind", type: "text" },
    { name: "dedupe_key", type: "text" }, { name: "sent_at", type: "timestamptz" }
  ], reminderRows);

  // ---- 旧库冻结标记 + 新站 schema 版本 ----
  const frozenAt = iso(ANCHOR_MS);
  await bulk(c, "legacy_meta", [{ name: "key", type: "text" }, { name: "value", type: "text" }], [
    ["frozen", "1"],
    ["frozen_at", frozenAt],
    ["legacy_schema", "v4"],
    ["data_notice", "synthetic-only"]
  ]);
  await bulk(c, "schema_meta", [{ name: "key", type: "text" }, { name: "value", type: "text" }], [
    ["schema_version", "1"],
    ["seeded_at", frozenAt],
    ["legacy_frozen_at", frozenAt]
  ]);

  await c.end();
  console.log(JSON.stringify({
    seed: SEED,
    anchor: iso(ANCHOR_MS),
    stores: stores.length,
    plans: plans.length,
    members: memberRows.length,
    classes: classRows.length,
    bookings: bookingRows.length,
    bookingsByStatus: statusCount,
    sessions: sessionRows.length,
    liveSessions: liveTokens.length,
    reminders: reminderRows.length,
    upcomingExpiring: 60,
    upcomingAlreadyReminded: 20
  }));
}

main().catch((e) => {
  console.error("seed failed:", e);
  process.exit(1);
});
