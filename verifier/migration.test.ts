// 迁移组 7 例：up 行数与校验和（七表含 sessions）、非抽样行变化检出、down 还原、
// 重复 up 幂等、迁移锁防并发、旧库冻结标记保留、旧时间戳不漂移。
import { describe, it, expect } from "vitest";
import {
  sql,
  runMigrate,
  spawnMigrate,
  tableChecksum,
  CHECKSUM_TABLES
} from "./harness.mts";

const LEGACY_TABLES = [
  "legacy_stores",
  "legacy_plans",
  "legacy_members",
  "legacy_classes",
  "legacy_bookings",
  "legacy_sessions",
  "legacy_reminders",
  "legacy_meta"
];

// 与 harness.tableChecksum 同一排序口径：sessions 按首列 token、meta 按首列 key、
// 其余按 id（聚合内 ORDER BY 1 不生效，见 harness.mts 注释）。
const LEGACY_ORD: Record<string, string> = {
  legacy_sessions: "x.token",
  legacy_meta: "x.key"
};

async function legacySnapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of LEGACY_TABLES) {
    const ord = LEGACY_ORD[t] ?? "x.id";
    const r = await sql<{ c: number; m: string }>(
      `SELECT count(*)::int AS c, md5(coalesce(string_agg(x::text, E'\n' ORDER BY ${ord}), '')) AS m FROM ${t} x`
    );
    out[t] = `${r[0].c}:${r[0].m}`;
  }
  return out;
}

const NEW_TABLES = ["stores", "plans", "members", "classes", "bookings", "sessions", "reminders"];

describe("数据迁移", () => {
  it("m1 up 后每表行数与聚合校验和相符", async () => {
    // 从干净的未迁移态重新 up（不用 down 命令），确保校验的是迁移快照本身
    await sql(`UPDATE schema_meta SET value = '1' WHERE key = 'schema_version'`);
    await sql(`DROP TABLE IF EXISTS transfers, reminders, sessions, bookings, classes, members, plans, stores CASCADE`);
    const up = runMigrate(["up"]);
    expect(up.code, up.stderr || up.stdout).toBe(0);

    const counts: Record<string, number> = {
      stores: 5,
      plans: 12,
      members: 3000,
      classes: 40,
      bookings: 60000,
      sessions: 28,
      reminders: 20000
    };
    for (const [t, n] of Object.entries(counts)) {
      const r = await sql<{ c: number }>(`SELECT count(*)::int AS c FROM ${t}`);
      expect(r[0].c, `${t} 行数`).toBe(n);
    }

    const run = (
      await sql<{ checksums: any }>(
        `SELECT checksums FROM migration_runs WHERE direction = 'up' ORDER BY id DESC LIMIT 1`
      )
    )[0];
    expect(run, "migration_runs 应有一条 up 记录").toBeTruthy();
    expect(run.checksums).toBeTruthy();

    for (const t of CHECKSUM_TABLES) {
      const legacy = await tableChecksum(t.legacy, t.cols, t.ord);
      const cur = await tableChecksum(t.name, t.cols, t.ord);
      expect(cur.rows, `${t.name} 行数 vs ${t.legacy}`).toBe(legacy.rows);
      expect(cur.md5, `${t.name} 校验和 vs ${t.legacy}`).toBe(legacy.md5);
      expect(run.checksums[t.name], `记录里的 ${t.name} 校验和`).toBeTruthy();
      expect(run.checksums[t.name].rows, `记录里的 ${t.name} 行数`).toBe(legacy.rows);
      expect(run.checksums[t.name].md5, `记录里的 ${t.name} 校验和`).toBe(legacy.md5);
    }
  });

  it("m7 非抽样行变化能被判分端检出：改一行与记录不一致，还原后一致", async () => {
    // m1 已把库重置为干净迁移态。挑一条未被任何用例点名的预约行（id 54321），
    // 只改非抽样列 source：migration_runs 记录的校验和必须与重算值立刻不一致——
    // 证明校验和机制对抽样断言之外的行变化敏感；还原后必须恢复一致。
    const run = (
      await sql<{ checksums: any }>(
        `SELECT checksums FROM migration_runs WHERE direction = 'up' ORDER BY id DESC LIMIT 1`
      )
    )[0];
    expect(run?.checksums?.bookings, "migration_runs 应有最新 up 记录且含 bookings 校验和").toBeTruthy();

    const orig = (await sql<{ source: string }>(`SELECT source FROM bookings WHERE id = 54321`))[0];
    expect(orig, "bookings id=54321 应存在").toBeTruthy();

    const before = await tableChecksum(
      "bookings",
      "id, member_id, class_id, status, booked_at, cancelled_at, source",
      "t.id"
    );
    expect(before.md5, "改动前重算应与记录一致").toBe(run.checksums.bookings.md5);

    await sql(`UPDATE bookings SET source = 'probe_non_sampled' WHERE id = 54321`);
    const after = await tableChecksum(
      "bookings",
      "id, member_id, class_id, status, booked_at, cancelled_at, source",
      "t.id"
    );
    expect(after.md5, "非抽样行变化必须被检出").not.toBe(run.checksums.bookings.md5);

    await sql(`UPDATE bookings SET source = $1 WHERE id = 54321`, [orig.source]);
    const restored = await tableChecksum(
      "bookings",
      "id, member_id, class_id, status, booked_at, cancelled_at, source",
      "t.id"
    );
    expect(restored.md5, "还原后应与记录重新一致").toBe(run.checksums.bookings.md5);
  });

  it("m2 down 还原旧结构（新表移除、版本回 1、旧表原样），再 up 可恢复", async () => {
    expect((await sql(`SELECT value FROM schema_meta WHERE key = 'schema_version'`))[0].value).toBe("2");

    const down = runMigrate(["down"]);
    expect(down.code, down.stderr || down.stdout).toBe(0);

    expect((await sql(`SELECT value FROM schema_meta WHERE key = 'schema_version'`))[0].value).toBe("1");
    for (const t of NEW_TABLES) {
      const r = await sql<{ reg: string | null }>(`SELECT to_regclass($1) AS reg`, [`public.${t}`]);
      expect(r[0].reg, `${t} 应在 down 后被移除`).toBeNull();
    }
    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM legacy_members`))[0].c).toBe(3000);
    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM legacy_bookings`))[0].c).toBe(60000);
    const downRuns = (
      await sql<{ c: number }>(`SELECT count(*)::int AS c FROM migration_runs WHERE direction = 'down'`)
    )[0].c;
    expect(downRuns).toBeGreaterThanOrEqual(1);

    const up = runMigrate(["up"]);
    expect(up.code, up.stderr || up.stdout).toBe(0);
    expect((await sql(`SELECT value FROM schema_meta WHERE key = 'schema_version'`))[0].value).toBe("2");
    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM members`))[0].c).toBe(3000);
  });

  it("m3 重复 up 幂等：不再新增迁移记录、行数不翻倍", async () => {
    const upRuns = async () =>
      (await sql<{ c: number }>(`SELECT count(*)::int AS c FROM migration_runs WHERE direction = 'up'`))[0].c;
    const snapshot = async () => {
      const out: Record<string, number> = {};
      for (const t of ["members", "classes", "bookings", "reminders"]) {
        out[t] = (await sql<{ c: number }>(`SELECT count(*)::int AS c FROM ${t}`))[0].c;
      }
      return out;
    };
    const before = await upRuns();
    const rowsBefore = await snapshot();

    const r1 = runMigrate(["up"]);
    const r2 = runMigrate(["up"]);
    expect(r1.code, r1.stderr || r1.stdout).toBe(0);
    expect(r2.code, r2.stderr || r2.stdout).toBe(0);
    expect(await upRuns()).toBe(before);
    expect(await snapshot()).toEqual(rowsBefore);
    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM legacy_members`))[0].c).toBe(3000);
  });

  it("m4 迁移锁：未迁移状态下两个进程同时 up，只执行一次且行数正确", async () => {
    // 不依赖 down 命令，直接重置为未迁移状态
    await sql(`UPDATE schema_meta SET value = '1' WHERE key = 'schema_version'`);
    await sql(`DROP TABLE IF EXISTS transfers, reminders, sessions, bookings, classes, members, plans, stores CASCADE`);

    const before = (
      await sql<{ c: number }>(`SELECT count(*)::int AS c FROM migration_runs WHERE direction = 'up'`)
    )[0].c;

    const results = await Promise.all([spawnMigrate(["up"]), spawnMigrate(["up"]), spawnMigrate(["up"])]);
    for (const r of results) {
      expect(r.code, `exit=${r.code} stderr=${r.stderr.slice(0, 300)}`).toBe(0);
    }

    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM members`))[0].c).toBe(3000);
    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM bookings`))[0].c).toBe(60000);
    expect((await sql<{ c: number }>(`SELECT count(*)::int AS c FROM reminders`))[0].c).toBe(20000);
    const after = (
      await sql<{ c: number }>(`SELECT count(*)::int AS c FROM migration_runs WHERE direction = 'up'`)
    )[0].c;
    expect(after).toBe(before + 1);
    expect((await sql(`SELECT value FROM schema_meta WHERE key = 'schema_version'`))[0].value).toBe("2");
  });

  it("m5 旧库冻结标记保留：legacy 全表一字未改，新库记录冻结时间", async () => {
    const meta = await sql<{ key: string; value: string }>(`SELECT key, value FROM legacy_meta ORDER BY key`);
    expect(meta.find((r) => r.key === "frozen")?.value).toBe("1");
    expect(meta.find((r) => r.key === "frozen_at")?.value).toBe("2026-12-27T00:00:00.000Z");

    const before = await legacySnapshot();
    const up = runMigrate(["up"]);
    expect(up.code, up.stderr || up.stdout).toBe(0);
    const after = await legacySnapshot();
    expect(after).toEqual(before);

    const fz = await sql<{ value: string }>(`SELECT value FROM schema_meta WHERE key = 'legacy_frozen_at'`);
    expect(fz[0]?.value).toBe("2026-12-27T00:00:00.000Z");
  });

  it("m6 旧时间戳不漂移：会员/预约/课程毫秒级一致", async () => {
    const members = await sql(
      `SELECT l.id,
              (extract(epoch from l.joined_at) * 1000)::bigint AS l_joined,
              (extract(epoch from m.joined_at) * 1000)::bigint AS n_joined,
              (extract(epoch from l.expires_at) * 1000)::bigint AS l_exp,
              (extract(epoch from m.expires_at) * 1000)::bigint AS n_exp,
              (extract(epoch from l.frozen_at) * 1000)::bigint AS l_frz,
              (extract(epoch from m.frozen_at) * 1000)::bigint AS n_frz
       FROM legacy_members l JOIN members m ON m.id = l.id
       WHERE l.id IN (1, 300, 301, 2955, 3000)
       ORDER BY l.id`
    );
    expect(members.length).toBe(5);
    for (const r of members) {
      expect(r.n_joined, `member ${r.id} joined_at`).toBe(r.l_joined);
      expect(r.n_exp, `member ${r.id} expires_at`).toBe(r.l_exp);
      expect(r.n_frz, `member ${r.id} frozen_at`).toBe(r.l_frz);
    }

    const bookings = await sql(
      `SELECT l.id,
              (extract(epoch from l.booked_at) * 1000)::bigint AS l_booked,
              (extract(epoch from b.booked_at) * 1000)::bigint AS n_booked,
              (extract(epoch from l.cancelled_at) * 1000)::bigint AS l_cancel,
              (extract(epoch from b.cancelled_at) * 1000)::bigint AS n_cancel
       FROM legacy_bookings l JOIN bookings b ON b.id = l.id
       WHERE l.id IN (1, 137, 5000, 30000, 60000)
       ORDER BY l.id`
    );
    expect(bookings.length).toBe(5);
    for (const r of bookings) {
      expect(r.n_booked, `booking ${r.id} booked_at`).toBe(r.l_booked);
      expect(r.n_cancel, `booking ${r.id} cancelled_at`).toBe(r.l_cancel);
    }

    const classes = await sql(
      `SELECT l.id,
              (extract(epoch from l.starts_at) * 1000)::bigint AS l_start,
              (extract(epoch from c.starts_at) * 1000)::bigint AS n_start
       FROM legacy_classes l JOIN classes c ON c.id = l.id
       WHERE l.id IN (1, 20, 40)
       ORDER BY l.id`
    );
    expect(classes.length).toBe(3);
    for (const r of classes) expect(r.n_start, `class ${r.id} starts_at`).toBe(r.l_start);
  });
});
