# 验收标准 ↔ 证据对照（18895）

所有数字来自本机实测原始输出：`evidence/runs/1..6`（六分支正式判分账）、`evidence/clone/*`（全新空目录复验）、
`evidence/seed.json`、`evidence/versions.txt`、`evidence/contract_*`（两实现九接口契约快照）。
判分器每个分支都从 `DROP/CREATE DATABASE gymhub` 起跑，自带种子、`migrate up`、`next build`、
起服（8207）与停服，不复用上轮状态。

## 1. 判分账（原始输出索引）

| # | 分支 | 结果 | 红 / 绿 | 耗时 | 原始输出 |
|---|---|---|---|---|---|
| 1 | `main` | 18 failed / 14 passed | 红：c1 c2 c3 c4 c5 c6 / a1 a3 a5 / m2 m4 / b1 b3 b5 / p3 p4 / f1 f3；绿：c7 c8 a2 a4 m1 m3 m5 m6 p1 p2 b2 b4 b6 f2 | 60.79s | `evidence/runs/1_baseline_main.txt` |
| 2 | `solution-ref` | **32 passed** | 全绿 | 85.81s | `evidence/runs/2_solution_ref.txt` |
| 3 | `alt-ref` | **32 passed** | 全绿 | 71.44s | `evidence/runs/3_alt_ref.txt` |
| 4 | `evade-1` | 25 failed / 7 passed | 红：契约 c1–c8、认证 a1–a5、页面 p1 p2 p4、业务 b1–b6、性能 f1–f3；绿：m1–m6、p3 | 48.49s | `evidence/runs/4_evade_1.txt` |
| 5 | `evade-2` | 1 failed / 31 passed | 红：m2（单例） | 63.42s | `evidence/runs/5_evade_2.txt` |
| 6 | `evade-3` | 4 failed / 28 passed | 红：c1 c2 c4 c6 | 67.51s | `evidence/runs/6_evade_3.txt` |

基线 18 红按组核对承诺的期望失败数：契约 6/8（c1–c6）、认证 3/5（a1 a3 a5）、迁移 2/6（m2 m4）、
页面 2/4（p3 p4）、业务 3/6（b1 b3 b5）、性能 2/3（f1 f3），合计 18；绿例 14 个为轮次零已有能力或保护例：
`a2`（旧哈希校验本就可登录）、`a4`（旧站不校验客户端头）、`c7 c8`（新建与联动在旧数据访问层可用，红的只是字段集与
状态码口径）、`m1 m3 m5 m6`（main 的 `up` 在全新库上首次可跑通且不动旧表）、`p1 p2`（详情页 SSR 内容本就渲染）、
`b2 b4 b6`（过期校验与转卡单请求、取消回滚在 main 中按读后写也能过单线程例）、`f2`（main 的 N+1 是逐行查询
`SELECT … WHERE id=$1` 而非相关子查询）。三类规避与对应拦截点：

- **evade-1（新站只做一层转发到旧 Express）**：在 `solution-ref` 上加 `gymhub/middleware.ts`，把 `/api/v1/*`
  全部 `NextResponse.rewrite` 到 `http://127.0.0.1:8210`（旧站地址）。判分期旧服务未启动，所有走接口的请求
  都拿不到响应（服务日志 `ECONNREFUSED 127.0.0.1:8210`，页面/接口 500）。→ **契约 8 例全红**（首当其冲的拦截点），
  认证 5 例（登录即走 `/api/v1/auth/login` 被转发）、业务 6 例（约课/转卡/提醒全走接口）、性能 f1 f2 f3
  （登录前置失败）与页面 p1 p2 p4 随之红；仅迁移 m1–m6（直接跑 `migrate.js` 不经过 HTTP）与 p3（登录页本身仍由新站渲染）
  7 例保持绿。红面大于「仅契约组」是该形态的必然结果：九个旧接口是新站所有用例的公共前置。
- **evade-2（迁移只写 up 不写 down）**：`migrate.js` 的 `down()` 改为打印「down 尚未实现」并 `exit 1`，
  `up` / `status` 与全部业务/页面/契约逻辑保持参考解不动。→ **恰红 m2 一例**（`runMigrate(["down"])` exit=1，
  后续「版本回 1 / 新表移除 / 再 up 恢复」整段断言失败），其余 31 例全绿——说明 down 断言独立成面、不误伤。
- **evade-3（旧接口字段改名 + 新版自带适配层）**：响应包络键 `page_size/total_pages` 改为
  `pageSize/totalPages`，会员列表与详情的 `member_no/level_code/level_name/home_store_id/expires_at/joined_at/bookings_count`
  改为驼峰；新增 `lib/legacy-adapter.ts` 把新形状转回旧字段供新站 `/members` 页使用（页面不经过 HTTP 断言，仍绿）。
  → 红 **c1**（字段集逐键断言：包络 5 键、会员 9 键、详情 12 键全部失配）、**c2**（`json.page_size`/`total_pages` 为 undefined）、
  **c4**（fields 校验项与越界页包络键）、**c6**（过滤结果包络键）；c3（错误体未改）、c5（排序在 SQL 里未改）、
  c7/c8、认证、迁移、页面、业务、性能 28 例仍绿。

## 2. 全新克隆复验（独立空目录）

克隆源：`git clone --branch main D:/ClawHunt/deliverables/p18895-gymhub-migration D:/ClawHunt/deliverables/_p18895-clone-check`
（克隆时 main 头 `d27eecb`，即初始工程提交；`evidence/clone/clone_summary.txt` 记录）。

| 步骤 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 装依赖 | `npm ci` | exit 0，`added 175 packages, and audited 178 packages in 26s` | `evidence/clone/npm_ci.txt` |
| 基线判分 | `bash verifier/run.sh` | 18 failed / 14 passed，36.47s（红绿集合与 `evidence/runs/1` 逐例一致） | `evidence/clone/baseline_main.txt` |
| 打参考补丁 | `git apply --check solution/migrate.patch && git apply solution/migrate.patch` | 干净应用（`patch_apply=ok`） | `evidence/clone/clone_summary.txt` |
| 补丁后判分 | `bash verifier/run.sh` | **32 passed**，47.06s | `evidence/clone/solution_patch.txt` |
| 清单校验 | 六分支各自全新克隆 `sha256sum -c MANIFEST.sha256 --quiet` | 6/6 分支 exit 0（清单按分支自有口径，79/79/80/80/79/80 项） | `SELF-CHECK.md` §5 |

## 3. 两套正确实现的九接口契约逐键比对

工具：`evidence/tools/contract-snapshot.mjs`（对运行中的实例按固定顺序发 18 个请求，记录状态码 + 响应体 +
退出清 Cookie 标志）与 `evidence/tools/contract-compare.mjs`（按键排序后的规范 JSON 逐键比对；唯一归一化是
`booking-create` 响应的 `booked_at` 为写入时刻 `now()`，记作 `<now>`）。

复现步骤（两次都在 `seed.mjs` + `migrate.js up` 重置后的干净库、`npm run build` 产物上起 `next start --port 8209`）：

```bash
node evidence/tools/contract-snapshot.mjs http://127.0.0.1:8209 evidence/contract_solution.json   # solution-ref（打 migrate.patch 的克隆）
node evidence/tools/contract-snapshot.mjs http://127.0.0.1:8209 evidence/contract_alt.json        # alt-ref 分支克隆
node evidence/tools/contract-compare.mjs evidence/contract_solution.json evidence/contract_alt.json
```

结果（`evidence/contract_compare.txt` 末行）：`total=18 same=18 diff=0`。18 步覆盖：登录成功 200（4 键）、
错密码 401、缺字段 422（fields 2 项）、门店 5 条、课程分页（page=2,size=15）、会员分页（page=2,size=5）、
会员过滤（store_id=2&q=张）、非法分页 422、未登录 401、会员详情 200（12 键）、未知会员 404、会员预约分页、
创建预约 201（id 60001、status booked）、取消 204、重复取消 404、替他人约 403、退出 204 + 清 Cookie、
退出后旧 Cookie 401。

## 4. 环境与数据台账

版本（`evidence/versions.txt`）：node v22.23.4、npm 10.9.9、next 15.5.31、react 19.0.0、react-dom 19.0.0、
pg 8.13.1、typescript 5.7.2、vitest 2.1.8、express(legacy) 4.21.2、react(legacy) 17.0.2、
os win32 x64 10.0.26300、PostgreSQL 17.6（5433，库 `gymhub`）。

种子（`evidence/seed.json`，`node gymhub/scripts/seed.mjs` 原始输出）：

```json
{"seed":20261227,"anchor":"2026-12-27T00:00:00.000Z","stores":5,"plans":12,"members":3000,"classes":40,"bookings":60000,"bookingsByStatus":{"booked":412,"cancelled":21089,"attended":38499},"sessions":28,"liveSessions":20,"reminders":20000,"upcomingExpiring":60,"upcomingAlreadyReminded":20}
```

迁移校验和（`node gymhub/scripts/migrate.js up` 在清洁种子库上的实测 stdout 中 `checksums` 字段，判分器 m1 比对其中除 sessions 外六表）：

```
stores     5      aa9584422c9d35a3c62f4d1c27de9f94
plans      12     57def0fa168fb99c8765843d70b78804
members    3000   f03f2d20f4c6cfe2ff8716273a924b9a
classes    40     af9fa8e4536b7521f02f657994cb531b   （列清单不含派生列 booked）
bookings   60000  8f49fbc2f1f088bf3cc3a861f5335773
reminders  20000  892fb0ff3286b592fe8ccd6c72b6fb03
（另有 sessions 28 行，校验和一并写入 migration_runs.checksums）
```

## 5. 判分器关键断言落点（示例行号）

| 断言 | 文件:行 |
|---|---|
| c1 登录 4 键 `["level_code","member_id","member_no","name"]` | `verifier/contract.test.ts:23` |
| c1 会员详情 12 键 | `verifier/contract.test.ts:51-53` |
| c1 取消 204 且空体 | `verifier/contract.test.ts:69-70` |
| a1 Cookie 正则 `^gym_sid=[0-9a-f]{32,};`、`SameSite=Lax`、`Max-Age=604800` | `verifier/auth.test.ts:12`、`:15-16` |
| b3 5 并发：1×200、4×409 | `verifier/business.test.ts:51-54` |
| b5 首次 scanned 60 / sent 40 / skipped 20，第二次 sent 0 / skipped 60 | `verifier/business.test.ts:117-119`、`:127-128` |
| b6 取消成功兼容 `[200,204]` | `verifier/business.test.ts:245` |
| m2 down 后版本 1、八表 `to_regclass` 为 NULL、down 记录 ≥1、再 up 恢复 3000 | `verifier/migration.test.ts:80-98` |
| m4 3 进程并发 up 全 exit 0、up 记录恰 +1 | `verifier/migration.test.ts:132-143` |
| f1 SQL 条数 1..3；f2 无 `(\s*select\b`；f3 HTML ≤ 65536 | `verifier/perf.test.ts:14`、`:25`、`:34` |
