# gymhub 连锁健身房会员中心：Express 4 + React 17 单体迁 Next.js 15 全栈（专家 · 33 例 verifier）

> 单号 18895 · 五家门店、会员姓名、手机号、教练、课程与预约均为题包内合成数据（SEED=20261227），
> 口令仅以合成明文 `gympass123` 的 scrypt 哈希存在于种子库。判分器 33 例全部为程序化断言，无人工判定。

## 1. 题目背景

`gymhub` 是五家门店共用的连锁健身房会员中心。**旧站**是 Express 4 回调风格单体 + React 17 单页：

- 旧表八张：`legacy_stores` / `legacy_plans` / `legacy_members` / `legacy_classes` /
  `legacy_bookings` / `legacy_sessions` / `legacy_reminders` / `legacy_meta`；
- 手写 SQL 散在路由里，会话表 `legacy_sessions` 存 64 位十六进制 token，Cookie 名 `gym_sid`；
- 口令哈希 `scrypt$N$r$p$saltHex$hashHex`（N=1024, r=8, p=1，32 字节 hash）；
- 九个 `/api/v1/*` 接口同时被两个老客户端（Web 老后台、小程序）调用，**契约已冻结**。

**任务**：把站点迁到 Next.js 15 全栈（App Router + TypeScript 5.7 + React 19 + pg 8），满足三条硬约束：

1. **停掉旧 Express 之后**，九个旧接口的状态码、字段集与类型、分页包络、错误体、Cookie 名与属性完全不变；
2. 数据迁移 `up` 把 `legacy_*` 迁入新表并记下每表行数与校验和，`down` 可还原旧结构，重复 `up` 幂等，
   并发 `up` 只真正执行一次，旧表一字不动、旧时间戳不漂移；
3. 业务缺陷在新数据访问层修掉：冻结会员不能再约课、过期会籍不可约、并发转卡只成一张、
   转卡后原会员失效、到期提醒只发一次、取消约课释放名额；同时页面不得逐行查询或相关子查询。

`main` 分支是「新站骨架 + 33 例判分器」的初始工程：九个旧接口已经接到 Route Handlers，但多处口径沿用
了旧站的偏差或新写时的想当然；迁移脚本只写了「半次 up」；页面没有做鉴权与 404；列表是 N+1。
**考生按本文件第 4–7 节把口径补齐，使 `verifier/` 33 例全绿。** 参考解在 `solution-ref`，
另一套机制不同的正确实现在 `alt-ref`（两套都 33/33），三个典型规避样本在 `evade-1/2/3`（均被对应断言拦下）。

## 2. 仓库结构与分支

```
TASK.md                        本文件（要求、契约、33 例说明、AC 映射、偏差）
README.md                      交付物索引、分支判分账与快速跑通
SOURCES.md                     来源与授权、依赖许可证
EVIDENCE.md                    验收标准 ↔ 实测证据对照
SELF-CHECK.md                  交付前自查记录
trajectory.md                  构建轨迹（3 轮）
gymhub/                        Next.js 15 全栈新站（初始 31 个 tracked 源文件，参考解 31 个）
  app/api/v1/…                 11 个 Route Handler：九个旧接口 + 转卡 + 提醒扫描
  app/members/page.tsx         会员列表页（SSR）
  app/members/[id]/page.tsx    会员详情页（SSR，?tab=bookings）
  app/login/page.tsx + LoginForm.tsx   登录页（回跳 next）
  app/page.tsx / not-found.tsx / layout.tsx / globals.css
  lib/db.ts                    pg Pool 单例 + 可选 SQL 日志（GYMHUB_SQL_LOG）
  lib/api.ts                   ok / noContent / fail / ApiError / readBody / envelope / parsePaging
  lib/auth.ts                  Cookie 名与属性、scrypt 校验、会话建立/吊销/解析
  lib/members.ts               会员列表 / 详情 / 会员预约
  lib/classes.ts               课程列表（含 remaining 派生列）
  lib/booking.ts               约课 / 取消 / 转卡 / 提醒扫描
  lib/notify.ts                短信桩（内存 outbox，不外发；替换点）
  scripts/seedgen.mjs          SEED=20261227 的确定性随机源与时间锚点
  scripts/seed.mjs             把库重置为「迁移前」：legacy_* 8 表 + schema_meta(version=1)
  scripts/migrate.js           迁移入口：node scripts/migrate.js up | down | status
legacy/                        旧 Express 4 + React 17 对照目录（只用于契约比对，判分期不启动）
  server.js                    九接口旧实现（契约基准）；auth.js 为旧 Cookie 与口令校验
  public/index.html            旧 React 17 单页（静态 vendor）
verifier/                      判分器 9 文件 33 例（六分支逐字节一致）
  harness.mts                  HTTP 客户端（逐请求 connection: close）、起停服、SQL 日志计数、迁移子进程
  global-setup.mts             DROP/CREATE 库 gymhub → seed → migrate up → 清 SQL 日志 → next build → 起服 8207
  contract.test.ts / auth.test.ts / migration.test.ts / pages.test.ts / business.test.ts / perf.test.ts
  run.sh                       npx vitest run --config vitest.config.ts --reporter=verbose
solution/migrate.patch         main → solution-ref 参考解补丁（git diff main solution-ref）
alt/fix.patch                  main → alt-ref 第二正确实现补丁（git diff main alt-ref）
evidence/                      六分支判分原始输出、全新克隆复验、规避补丁、契约快照、种子与版本台账
```

分支：`main`（初始工程）｜`solution-ref`（参考解）｜`alt-ref`（第二正确实现）｜`evade-1/2/3`（规避样本）。
`evade-1/2/3` 从 `solution-ref` 切出，补丁见 `evidence/evasion/`。

## 3. 初始状态（main 的已知局限，不给修法）

| 面 | main 的现状 | 对应红例 |
| --- | --- | --- |
| Cookie 与会话 | 登录写 `gh_sid`、无 `SameSite`；退出 `200 {ok:true}` 不吊销会话；会话解析不查 `revoked_at` | a1 a3 a5 |
| 登录校验 | 缺字段返回 `400 {error:"invalid_body"}` 而非旧口径 `422 validation_failed`；登录响应字段集与旧站不一致 | c1 c3 |
| 会员列表 | 返回裸数组而非分页包络；按 `name` 排序；逐行查门店名（N+1 + 相关子查询）；不认 `store_id` / `q`；缺 `level_name` | c1 c2 c4 c5 c6 f1 f2 |
| 课程 / 会员预约 | 无分页包络、无参数校验（`page=0`、`page_size=101` 不报 422） | c2 c4 c5 |
| 约课 | 不判 `frozen` / 过期；读后写扣名额非事务；返回体多一个 `message` 键 | c1 b1 b2 |
| 取消约课 | 返回 `200 {ok:true}`（旧口径 204 空体）；不释放 `classes.booked` | c1 c7 b6 |
| 转卡 | 读后写无锁、无 `from.status='active'` 条件更新，5 个并发请求可能各成一张 | b3 |
| 到期提醒 | 每次扫描直接发短信并 `sent++`，不写 `reminders`、不幂等 | b5 |
| 迁移脚本 | `up` 以「新表存在」当作已迁移（部分失败后无法重跑）；无锁；不迁 `sessions`；校验和缺 `sessions`；`down` 未实现（exit 1） | m1 m2 m4 |
| 页面 | `/members/:id` 未登录不跳登录、查不到会员返回 200、把全部会员嵌入 `<script>` 使首屏 HTML 超 64 KB | f3 p3 p4 |
| 判分器 | 已含 33 例（不在考生改动范围内，改动 `verifier/` 会被判分器自身断言拦下） | — |

main 基线上 33 例为 **19 失败 / 14 通过**：绿例 `c7 c8 a2 a4 m3 m5 m6 m7 p1 p2 b2 b4 b6 f2`
（轮次零已有能力或与缺陷正交的保护例，详见 `EVIDENCE.md` §1）。基线不记 `sessions` 校验和，
返工把 m1 的比对面从六表扩到七表后 m1 在基线上由绿转红，属题面修正的预期结果（见 §11 偏差 9）。

## 4. 数据库与迁移口径

### 4.1 迁移前（seed 后）

`node gymhub/scripts/seed.mjs` 重建 `legacy_*` 8 表 + `schema_meta` + `migration_runs`，并把新表全部 DROP。
`schema_meta` 写入 `schema_version=1`、`seeded_at`、`legacy_frozen_at=2026-12-27T00:00:00.000Z`；
`legacy_meta` 写入 `frozen=1`、`frozen_at=2026-12-27T00:00:00.000Z`、`legacy_schema=v4`、`data_notice=synthetic-only`。
全部时间戳按 UTC 生成（锚点 `2026-12-27T00:00:00.000Z`）。

| 表 | 行数 | 分布 |
| --- | --- | --- |
| `legacy_stores` | 5 | ST-01 望京活力店(北京) / ST-02 徐汇滨江店(上海) / ST-03 天河悦动店(广州) / ST-04 南山海岸店(深圳) / ST-05 西湖湖滨店(杭州) |
| `legacy_plans` | 12 | PL-01 月卡·基础 30d 19900 分 … PL-12 钻石双年卡 730d 459900 分 |
| `legacy_members` | 3000 | 手机 `139`+8 位零填充 id（会员 1 → `13900000001`）；`status`：1..2910 active、2911..2955 frozen、2956..2970 transferred、2971..3000 disabled；`expires_at`：1..300 已过期、301..360 落在锚点后 7 天内（提醒扫描目标）、其余为锚点后 10+ 天；`level_code` = `PL-{1+id%12}`；`home_store_id` = 1+id%5 |
| `legacy_classes` | 40 | id 升序对应 40 个课程名；`store_id`=1+(id-1)%5；`starts_at`=锚点+（1+(id×3)%45）天 +（7+(id×5)%14）小时 UTC；`capacity`=12+(id×7)%19；无 `booked` 列 |
| `legacy_bookings` | 60000 | id 1..60000；`status`：booked 412 / cancelled 21089 / attended 38499；`source` ∈ web/miniapp/frontdesk |
| `legacy_sessions` | 28 | 1..20 有效（expires=灌库时刻+31 天）；21..25 已过期（灌库时刻−10 天）；26..28 已吊销（`revoked_at` 非空，expires=灌库时刻+10 天）；token 为 64 位十六进制。**时间相对灌库时刻滚动生成**（返工 6170：原锚定 2026-12-27 时有效会话最晚北京时间 2027-01-27 08:00 整体失效，之后复跑 a3 必红）；token 与成员映射仍由固定 RNG 决定，`seed.json` 计数口径不变 |
| `legacy_reminders` | 20000 | `kind='expiry'`，`dedupe_key` 唯一；会员 301..320 已有 `expiry:<id>:<YYYYMMDD>` 提醒（共 20 条落在扫描窗口） |

`node gymhub/scripts/seed.mjs` 的原始输出见 `evidence/seed.json`（含 `upcomingExpiring:60`、
`upcomingAlreadyReminded:20` 两个提示字段，仅打印，不落库）。

### 4.2 迁移后（`up` 之后，`schema_version=2`）

新表八张（列类型与约束）：

```
stores(id int PK, code text UNIQUE, name text, city text)
plans(id int PK, code text UNIQUE, name text, duration_days int, price_cents int)
members(id int PK, member_no text UNIQUE, name text, phone text UNIQUE, email text,
        level_code text, home_store_id int, status text, password_hash text,
        joined_at timestamptz, frozen_at timestamptz NULL, expires_at timestamptz)
classes(id int PK, code text UNIQUE, name text, store_id int, coach text,
        starts_at timestamptz, duration_min int, room text, capacity int,
        booked int NOT NULL DEFAULT 0)               -- 派生列：由 bookings 回填（status='booked' 计数）
bookings(id int IDENTITY PK, member_id int, class_id int, status text,
         booked_at timestamptz, cancelled_at timestamptz NULL, source text)
sessions(token text PK, member_id int, created_at timestamptz,
         expires_at timestamptz, revoked_at timestamptz NULL)
reminders(id int IDENTITY PK, member_id int, kind text, dedupe_key text UNIQUE, sent_at timestamptz)
transfers(id int IDENTITY PK, from_member_id int, to_member_id int, level_code text,
          expires_at timestamptz, transferred_at timestamptz NOT NULL DEFAULT now())
```

建议索引（参考解建了 4 个：`bookings(member_id, booked_at DESC, id DESC)`、`bookings(class_id, status)`、
`members(home_store_id, id)`、`sessions(expires_at)`，非断言项）。`migration_runs` 至少含
`id`、`direction`（up/down）、`schema_version`、`checksums jsonb`、`started_at`、`finished_at`。

### 4.3 `gymhub/scripts/migrate.js` 行为契约

- 命令：`node gymhub/scripts/migrate.js up | down | status`（未知命令 exit 1）。数据库连接串取
  `DATABASE_URL`，缺省 `postgres://postgres:clawhunt123@127.0.0.1:5433/gymhub`。
- **up**：未迁移（版本 < 2）时，在**同一事务**内 DROP IF EXISTS 八张新表 → 建表 → 全量迁入
  （含 `sessions` 28 行，保留 token 与 `revoked_at`）→ 回填 `classes.booked`（该课程 `status='booked'` 的预约数）→
  `setval` 把 `bookings`/`reminders`/`transfers` 的 identity 序列推进到当前最大值 → 计算 7 表校验和写入
  `migration_runs(direction='up', schema_version='2', checksums)` → `schema_version='2'`；stdout 打印一行
  `{"status":"up","schema_version":"2","checksums":{…}}`。已迁移（版本 ≥ 2）时不再执行任何 DDL/DML，
  不新增 `up` 记录，stdout `{"status":"already_up","schema_version":"2"}`。
- **并发**：未迁移状态下同时拉起多个 `up` 进程，只有一个真正执行迁移，其余等锁后读到版本 2 按 `already_up` 跳过；
  全部进程 exit 0，最终各表行数正确、`migration_runs` 中 `up` 记录恰为 +1。参考解用会话级
  `pg_advisory_lock`，第二实现用 `migration_lock` 表自旋，考生任选。
- **down**：版本 = 2 时 DROP 八张新表（保留 `migration_runs` 与 `schema_meta`），写一条 `direction='down'`
  的记录，`schema_version='1'`，stdout `{"status":"down","schema_version":"1"}`；版本 < 2 时不动库，
  stdout `{"status":"already_down",…}`，exit 0。down 之后再次 up 必须能把数据完整恢复（旧表一直在，不丢）。
- **status**：打印当前版本、新表是否存在、最近迁移记录；不改库。
- **校验和口径**：规范要求对 `stores` / `plans` / `members` / `classes`（**不含派生列 `booked`**）/ `bookings` /
  `sessions` / `reminders` 七表记录（参考解与第二实现都记了七表；判分器 m1 逐表比对**全部七表**，含
  `sessions` 全表行数与摘要），各自取 `count(*)` 与 `md5(coalesce(string_agg(t::text, E'\n' ORDER BY <排序键>), ''))`。
  **排序键必须显式**：`sessions` 按 `t.token`，其余六表按 `t.id`。原因：聚合函数内的 `ORDER BY 1` 会被
  PostgreSQL 解释为常量 `1`（而不是「结果第一列」），排序不生效，拼接顺序退化为物理扫描顺序——
  `sessions` 迁移时按 token 重排插入，与 `legacy_sessions` 的物理序不同，同一份数据两个摘要必然不一致
  （本单返工 6170 修正，2026-12-29；旧写法 `ORDER BY 1` 作废）。列清单固定为：
  `stores: id,code,name,city`；`plans: id,code,name,duration_days,price_cents`；
  `members: id,member_no,name,phone,email,level_code,home_store_id,status,joined_at,frozen_at,expires_at`；
  `classes: id,code,name,store_id,coach,starts_at,duration_min,room,capacity`；
  `bookings: id,member_id,class_id,status,booked_at,cancelled_at,source`；
  `sessions: token,member_id,created_at,expires_at,revoked_at`；
  `reminders: id,member_id,kind,dedupe_key,sent_at`。判分器按 `jsonb` 逐表比对 `rows` 与 `md5`，并另设
  m7 非抽样行变化检出例（改一条未被任何用例点名的预约行，`migration_runs` 记录与重算必须立刻不一致，
  还原后恢复一致）。
- **旧库冻结**：迁移前后 `legacy_*` 八表逐行快照必须完全一致（含 `legacy_meta.frozen`、`frozen_at`）；
  `schema_meta.legacy_frozen_at` 保留锚点值；`schema_meta.seeded_at` 不被迁移改写。
- **时间戳不漂移**：会员的 `joined_at/expires_at/frozen_at`、预约的 `booked_at/cancelled_at`、课程的 `starts_at`
  迁移前后按 `extract(epoch from col)*1000::bigint` 逐行相等（毫秒级）。

## 5. 接口契约（以旧站 `legacy/server.js` 为准，一字不改）

服务地址 `http://127.0.0.1:8207`。全部 JSON；响应时间字段为 ISO 8601 UTC 字符串
（`Date.toISOString()` 形如 `2026-12-27T00:00:00.000Z`）。

### 5.1 通用口径

- 错误体顶层只有 `error` 一个键（校验失败例外）：`{"error":"<code>"}`。
  校验失败：`422 {"error":"validation_failed","fields":[{"field":"…","message":"…"}]}`。
- 常用 code：`unauthorized`(401) / `invalid_credentials`(401) / `forbidden`(403) / `not_found`(404) /
  `class_full`(409) / `member_frozen`(403) / `membership_expired`(403) / `member_transferred`(403) /
  `member_inactive`(403) / `not_transferable`(409) / `target_not_active`(409) / `internal_error`(500)。
- 鉴权：Cookie `gym_sid=<token>`。旧客户端会带 `x-gym-client: web` 或 `miniapp`，带与不带都必须可用。
- 分页：`page` 为 ≥1 的整数（缺省 1），`page_size` 为 1..100 的整数（缺省 20）；非数字/越界 → 422，
  `fields` 逐项列出非法字段。包络：`{items, page, page_size, total, total_pages}`，
  `total_pages = ceil(total / page_size)`；越界页返 200 且 `items: []`，`page`/`total`/`total_pages` 照报。

### 5.2 九个旧接口 + 两个新接口

| # | 方法与路径 | 鉴权 | 请求 | 成功响应 |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/v1/auth/login` | 无 | `{phone, password}`；缺任一 → 422（`fields` 含对应字段，message `is required`） | `200 {member_id, member_no, name, level_code}`（**恰 4 键**）+ `Set-Cookie: gym_sid=<48 位十六进制>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`；手机不存在或口令错 → `401 {"error":"invalid_credentials"}`；响应体任何位置不得出现口令哈希或 `scrypt` 字样 |
| 2 | `POST /api/v1/auth/logout` | 可无 | — | `204` 空体 + `Set-Cookie: gym_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`；服务端立即吊销该 token |
| 3 | `GET /api/v1/stores` | 无 | — | `200 {"items":[{id,code,name,city}×5]}`，id 升序 |
| 4 | `GET /api/v1/classes` | 无 | `page, page_size` | `200` 包络；items 按 `starts_at ASC, id ASC`；每项恰 10 键 `{id,code,name,store_id,coach,starts_at,duration_min,capacity,booked,remaining}`，`remaining = capacity - booked` |
| 5 | `GET /api/v1/members` | 需要 | `page, page_size, store_id?, q?` | `200` 包络；items 按 `id ASC`；每项恰 9 键 `{id,member_no,name,phone,level_code,level_name,home_store_id,status,expires_at}`，`level_name` 取自 `plans.name`；`store_id` 须为正整数，否则 422；`q` trim 后 ≤50 字符，否则 422，非空时对 `name/member_no/phone` 做 `ILIKE %q%`，与 `store_id` 取 AND；`total` 与明细同口径 |
| 6 | `GET /api/v1/members/:id` | 需要 | — | `200`，恰 12 键 `{id,member_no,name,phone,email,level_code,level_name,home_store_id,status,expires_at,joined_at,bookings_count}`（`bookings_count` 为该会员全部预约行数，含各状态）；`:id` 非正整数或不存在 → 404 `not_found` |
| 7 | `GET /api/v1/members/:id/bookings` | 需要 | `page, page_size` | `200` 包络；items 按 `class.starts_at ASC, booking.id ASC`；每项恰 6 键 `{id,class_id,class_name,starts_at,status,booked_at}`；会员不存在 → 404 |
| 8 | `POST /api/v1/bookings` | 需要 | `{class_id, member_id?}` | `201`，恰 5 键 `{id,member_id,class_id,status:"booked",booked_at}`；`member_id` 传入且 ≠ 当前登录会员 → 403 `forbidden`；`class_id` 非正整数 → 422；成功后 `classes.booked` +1 |
| 9 | `DELETE /api/v1/bookings/:id` | 需要 | — | `204` 空体；`classes.booked` 减 1（不小于 0）；预约不存在、非本人（403 `forbidden`）、或状态已非 `booked`（404 `not_found`）按对应码返回；重复取消 → 404 |
| 10 | `POST /api/v1/members/:id/transfer`（新站新增） | 需要，且只能转自己 | `{to_member_id}` | `200 {from_member_id, to_member_id, status:"transferred", level_code, expires_at, transfer_id}` |
| 11 | `POST /api/v1/admin/reminders/run`（新站新增） | 需要 | query `as_of=<ISO>` 或 body `{as_of}`；缺省 `new Date()`；非法 → 422（`field: "as_of"`） | `200 {as_of, scanned, sent, skipped}` |

说明：九个旧接口的「恰 N 键」指顶层键集合与旧站**完全相同**——多一个键（如 `message`）即失败；
列表项同样按「恰 N 键」断言。`GET /api/v1/members/:id/bookings` 的 `:id` 非正整数直接 404（不校验归属）。

### 5.3 业务规则

- **约课前置校验**（按顺序判定，均在写事务内）：会员 `frozen` → `403 member_frozen`；`transferred` →
  `403 member_transferred`；其它非 `active`（如 `disabled`）→ `403 member_inactive`；
  `expires_at <= now()` → `403 membership_expired`；课程不存在 → `404 not_found`；
  已满（`booked >= capacity`）→ `409 class_full`。名额扣减与预约插入同一事务，失败整体回滚，
  不得出现「扣了名额但没建预约」或超过容量。
- **取消**：本人预约才可取消；成功即置 `status='cancelled'`、写 `cancelled_at`、名额减 1。
- **转卡**（`POST /api/v1/members/:id/transfer`）：`:id` 非正整数 404；`:id` ≠ 登录会员 403 `forbidden`；
  `to_member_id` 非正整数、缺省或等于自己 → 422 `validation_failed`（`field:"to_member_id"`）；
  目标不存在 404；目标非 `active` → `409 target_not_active`；转出方非 `active` → `409 not_transferable`；
  成功：转出方 `status='transferred'`，目标继承 `level_code` 与 `expires_at`（其余字段不变，保持 `active`），
  写一条 `transfers` 记录并返回 `transfer_id`。**并发不变量**：同一转出方 5 个不同目标的并发请求，
  恰 1 个 200、4 个 409（`not_transferable` 或 `target_not_active`），`transfers` 中 `from_member_id=<转出方>`
  恰 1 条，转出方为 `transferred`。转出成功后原会员再约课 → `403 member_transferred`；目标会员可正常约课。
- **到期提醒**：扫描 `status='active'` 且 `expires_at` 落在 `[as_of, as_of + 7d]` 的会员，按 `id ASC`；
  `dedupe_key = "expiry:" + memberId + ":" + YYYYMMDD(expires_at 的 UTC 日期)`；提醒写入 `reminders`
  （`kind='expiry'`、`sent_at=as_of`），同一 `dedupe_key` 只发一次；已存在该键则跳过。`scanned` = 窗口内会员数，
  `sent` = 本次新发，`skipped` = 已发过被跳过。锚点数据下：`as_of=2026-12-28T00:00:00.000Z` 首次
  `scanned=60, sent=40, skipped=20`（会员 301..340 新发，341..360 并入 7 天窗口也未发过 → 实为 301..360 中 301..320 已发、
  其余 40 个新发）；同 `as_of` 第二次 `sent=0, skipped=60`。

## 6. 页面与路由

- `GET /members/:id`（Server Component，SSR）：无有效 `gym_sid`（缺失/过期/已吊销/不存在）→ 重定向到
  `/login?next=/members/:id`（307/302 均可，`Location` 的 pathname 为 `/login` 且 `next` 参数回带原路径）；
  已登录则首屏 HTML 直接含该会员的 `name`、`level_name` 与到期日（`expires_at` 的 `YYYY-MM-DD`）；
  带 `?tab=bookings` 时同时渲染该会员预约的课程名（首条可见即可）。
- `GET /login`：表单含 `name="phone"` 与 `name="password"` 输入框；提交成功后回跳 `next`（仅同源相对路径）。
- `/:id` 为非法值或不存在的会员 → 404 页面（正文含「未找到」或「不存在」字样）；
  任意不存在的路径 → 404。
- 会员页首屏 HTML 不超过 64 KB，且不得把全量会员数据嵌入页面。

## 7. 性能口径

- 会员列表一次 HTTP 请求对 PostgreSQL 执行的 SQL 文本条数（含鉴权查询）**不超过 3 条**：
  `GYMHUB_SQL_LOG` 记录每条形如 `[SQL] SELECT …` 的行，判分器在清空日志后发一次请求再计数。
  参考解与第二实现均为 2 条（鉴权 + count）或 3 条（鉴权 + count + 明细）。
- 会员列表请求内不得出现相关子查询或逐行子查询：对记录的 SQL 文本用 `\(\s*select\b` 检查，命中即失败。
  窗口函数（`COUNT(*) OVER ()`）与 JOIN 均可。
- `GET /members/1` 首屏 HTML ≤ 65536 字节。

## 8. verifier 33 例（六组）

判分入口 `bash verifier/run.sh`。`global-setup.mts` 每轮从 `DROP DATABASE IF EXISTS gymhub; CREATE DATABASE gymhub`
起跑：`seed.mjs` → `migrate.js up` → 清空 SQL 日志 → `npm run build` → `next start --port 8207` → 等待就绪；
全部用例串行（`fileParallelism: false`），结束后停服。不使用 `psql`，建库/校验都走 `pg` 客户端。

| 组 | 例 | 断言要点 |
| --- | --- | --- |
| 契约（8） | c1 九接口字段集逐键一致 | 登录/退出/门店/课程/会员列表/会员详情/会员预约/创建/取消 的状态码与顶层键集合、列表项键集合、登录 4 键、详情 12 键 |
| | c2 分页包络与总数/总页数 | `members?page=2&page_size=5` → id 6..10、total 3000、total_pages 600；`classes?page=2&page_size=15` → total 40、total_pages 3；会员预约 total 与 DB 计数一致 |
| | c3 错误体 401/404/422 | 未登录 401 `{error:"unauthorized"}`；未知 id 404 `{error:"not_found"}`；缺字段 422 `{error:"validation_failed",fields:[…]}` 顶层恰 2 键 |
| | c4 分页边界 | `page_size` 0/101、`page` 0/−1、`page_size=abc` → 422 且 fields 点名；`page=999` → 200 空 items 且 total 3000；`page_size=100` 返 100 条 |
| | c5 排序稳定 | 会员按 id 升序；课程按 `starts_at, id`；预约按开始时间后按 id |
| | c6 过滤 | `store_id=3` 首条 id=2；`q=GH-000001` 命中 id=1；`q=张` 有结果；`store_id` 与 `q` 组合；空结果 `items:[] total:0` |
| | c7 新建后联动 | 新建预约后会员预约列表出现该条，且课程 `booked` +1、`remaining` −1 |
| | c8 旧路径与归属 | 不带 `x-gym-client` 头也可用；替他人约课 403 `forbidden` |
| 认证（5） | a1 Cookie 名与属性 | `Set-Cookie` 匹配 `^gym_sid=[0-9a-f]{32,};`，含 `Path=/`、`HttpOnly`、`SameSite=Lax`、`Max-Age=604800`，带该 Cookie 可访问会员详情 |
| | a2 旧口令哈希可登录 | 会员 1001 以 `gympass123` 登录 200，响应不含 `scrypt`；错密码与未知手机 401 `invalid_credentials` |
| | a3 旧会话兼容 | 从 DB 取 `legacy_sessions` 中未吊销未过期 token 当 Cookie 访问 200；已吊销 token 401（会话时间相对灌库时刻滚动生成，任意日期复跑均有效） |
| | a4 两个老客户端头 | `x-gym-client: web` / `miniapp` 登录与后续请求均 200；无头同样 200 |
| | a5 退出清 Cookie 且吊销 | 204 + `gym_sid=;` 且 `Max-Age=0`；旧 Cookie 再用 401 |
| 迁移（7） | m1 up 行数与校验和 | 重置为未迁移态后 `up`：七表行数 stores 5 / plans 12 / members 3000 / classes 40 / bookings 60000 / **sessions 28** / reminders 20000；`migration_runs` 最新 up 记录的 `checksums` 与直接对七表（stores/plans/members/classes/bookings/**sessions**/reminders，classes 不含派生列 booked）计算的 `rows/md5` 逐表一致；排序键显式：`sessions` 按 `token`、其余按 `id` |
| | m7 非抽样行变化检出 | 改一条未被任何用例点名的预约行（bookings id=54321 的 `source`）：改动前重算与 `migration_runs` 记录一致 → 改后必须不一致 → 还原后重新一致，证明校验和机制对抽样断言之外的行变化敏感 |
| | m2 down 还原再 up | `down` exit 0 → 版本 1、八张新表 `to_regclass` 全 NULL、`legacy_*` 行数不变、`migration_runs` 有 down 记录；再 `up` 恢复 3000 会员 |
| | m3 重复 up 幂等 | 连续两次 `up`：`up` 记录数不增；`members/classes/bookings/reminders` 快照前后一致 |
| | m4 并发锁 | 手动重置到版本 1 并 DROP 新表后，3 个 `migrate.js up` 进程同时启动：3 个全 exit 0，最终 3000/60000/20000，`up` 记录恰 +1，版本 2 |
| | m5 旧库冻结标记 | `legacy_meta.frozen='1'`、`frozen_at` 为锚点；`legacy_*` 8 表迁移前后快照全等；`schema_meta.legacy_frozen_at` 仍为锚点 |
| | m6 旧时间戳不漂移 | 会员 1/300/301/2955/3000 的 joined/expires/frozen、预约 1/137/5000/30000/60000 的 booked/cancelled、课程 1/20/40 的 starts_at 毫秒一致 |
| 页面（4） | p1 会员页 SSR | `/members/1` 200 `text/html`，首屏含姓名、会籍名与到期日 `YYYY-MM-DD` |
| | p2 旧深链 | `/members/1?tab=bookings` 200，含首条预约的课程名 |
| | p3 未登录跳登录并回跳 | 无 Cookie 访问 `/members/1` → 3xx，`Location` pathname `/login` 且带 `next=/members/1`；登录页含 `name="phone"`、`name="password"` |
| | p4 404 页 | `/members/999999` 404 且正文含「未找到」或「不存在」；`/no-such-page` 404 |
| 业务（6） | b1 冻结禁约 | 会员 1003 临时置 frozen（finally 恢复）约课 → 403 `member_frozen` |
| | b2 过期禁约 | 会员 1004 临时过期 → 403 `membership_expired` |
| | b3 并发转卡只成一张 | 会员 1005 并发 5 次转给 1006..1010 → 恰 1 个 200、4 个 409；`transfers` 中 from=1005 恰 1 条；1005 `transferred` |
| | b4 转卡后归属 | 1011→1012：响应 from/to/status，1011 `transferred`，1012 `active` 且继承 `level_code/expires_at`、可约 class 36（201）；1011 约 36 → 403 `member_transferred` |
| | b5 提醒幂等 | 会员 2001 登录后以 `as_of=2026-12-28T00:00:00.000Z` 跑提醒：首次 scanned 60/sent 40/skipped 20 且提醒表 expiry 计数 +40；第二次 sent 0/skipped 60、计数不再增；新增 40 条 key 匹配 `^expiry:(\d+):(\d{8})$` 且会员在 301..360 |
| | b6 取消释放名额 | 会员 1021 约 class 35 → 201 且 booked +1；取消 200/204 后回原值；再取消 404 `not_found` |
| 性能（3） | f1 列表 SQL ≤ 3 条 | 带 Cookie 请求 `GET /api/v1/members?page=1&page_size=20`，SQL 日志行数 1..3 |
| | f2 无相关/逐行子查询 | 同请求记录的 SQL 不含 `(\s*select\b` |
| | f3 首屏 HTML 阈值 | `/members/1`（已登录）HTML ≤ 65536 字节且含「会员」 |

## 9. 环境与运行

- 依赖：Node 22（实测 v22.23.4）、npm 10（实测 10.9.9）、PostgreSQL 17（实测 17.6，监听
  `127.0.0.1:5433`，用户 `postgres` / 口令 `clawhunt123`，库 `gymhub`；可用 `DATABASE_URL` 覆盖）。
- 安装与构建：根目录 `npm ci`（workspaces：`gymhub`、`legacy`；实测 175 包）；`npm run build`（即 `next build`，
  `next.config.mjs` 关 `poweredByHeader`）；`npm start -- --port 8207`。
- 判分：`bash verifier/run.sh`（自带建库、种子、迁移、构建、起停服；Windows 宿主用 `taskkill /T /F` 停服；
  判分夹具的 HTTP 客户端逐请求 `connection: close`，避免 keep-alive 在 `next start` 5 秒空闲后半关闭连接导致偶发重置）。
- 旧站对照：`node legacy/server.js`（默认 8210 端口，读 `legacy_*` 表）；判分期**不启动**。
  契约快照脚本 `evidence/tools/contract-snapshot.mjs <base> <out.json>` 可对任一实现抓 18 个请求的
  状态码与响应体，`contract-compare.mjs` 逐键比对（见 `EVIDENCE.md` §3）。
- 桩替换点：短信在 `gymhub/lib/notify.ts`（内存 outbox，`sendSms` 不外发）；时钟按需可拨
  （提醒扫描接受 `as_of`，页面与登录依赖数据库 `now()` 与进程时钟）。

## 10. 验收标准 ↔ 本题落点

| 工单 AC | 落点 |
| --- | --- |
| 1 题全：任务说明 / 初始 workspace / 参考解 / verifier | 本文件；`main`（31 个 tracked 源文件 + `legacy/` + `verifier/` 9 文件）；`solution-ref`、`alt-ref`；`solution/migrate.patch`、`alt/fix.patch`；33 例 |
| 2 环境能独立启动并稳定复现 | `EVIDENCE.md` §2；全新空目录 clone → `npm ci` → 基线 19F/14P → 打补丁 → 33/33 |
| 3 verifier 独立设计、覆盖功能与回归 | 六组 33 例（第 8 节）；契约/认证/迁移/页面/业务/性能全覆盖，全程序化 |
| 4 不完整实现与规避测试不通过；不同正确实现均通过 | `EVIDENCE.md` §1：基线 19F/14P；evade-1 25F/8P、evade-2 恰红 m2、evade-3 红 c1/c2/c4/c6；solution、alt 均 33/33；两实现 18 步契约快照 18/18 相同 |
| 5 来源与授权说明 | `SOURCES.md` |

## 11. 偏差与口径说明（如实申报）

1. **源文件计数**：投标文案写「gymhub 初始 34 源文件与参考解 42 源文件」；实测（`git ls-tree -r`）
   `main` 有 31 个 tracked 源文件（`.ts/.tsx/.mjs/.js/.css`，含 `next-env.d.ts`、`next.config.mjs`、两个脚本），
   `solution-ref` 同为 31（改动落在现有模块内，未新增文件；`alt-ref` 为 32，多出 `lib/queries.ts` 数据访问层）。
   含 `package.json`/`tsconfig.json` 的 `gymhub/` 全量 tracked 文件 `main`/`solution-ref` 均为 33。以实测为准，不补空文件凑数。
2. **verifier 文件数**：投标文案写「8 文件 32 例」；实测 9 个 tracked 文件：6 个测试文件（contract / auth /
   migration / pages / business / perf）+ `harness.mts` + `global-setup.mts` + `run.sh`；用例数返工后为 33
   （见偏差 8），其余与承诺一致。
3. **evade-1 的红面**：文案写「新站只做一层转发到旧 Express（停旧服务后契约例失败）」。实现为
   `gymhub/middleware.ts` 把 `/api/v1/*` rewrite 到 `127.0.0.1:8210`；判分期旧服务未起，于是依赖接口的
   用例整体失败（25 红 8 绿：六组测试文件合计仅迁移 7 例与 p3 仍绿）。拦截点以契约 8 例为首，红面大于「仅契约组」是
   因为登录与写路径也都走被转发的接口，属该规避形态的必然结果，不另做收窄。
4. **evade-3 的字段集**：改名落在响应包络（`pageSize`/`totalPages`）与会员列表/详情的 7 个蛇形键 → 驼峰键，
   并加 `lib/legacy-adapter.ts` 供新站 `/members` 页转回旧形状；被 c1 字段集例直接拦住，连带 c2/c4/c6 因
   包络键名变化而红（4 红 29 绿）。
5. **新增两接口**：转卡与提醒扫描是旧站没有的能力（旧站缺陷正是「转卡双花、提醒重复」），路径为
   `/api/v1/members/:id/transfer` 与 `/api/v1/admin/reminders/run`，不计入九个旧接口的字段集断言。
6. **取消码的两个断言面**：契约用例 c1 按旧站严格断言取消成功为 `204` 且响应体为空；业务例 b6 只要求
   释放名额，取消成功兼容 200/204（`expect([200,204]).toContain(status)`），重复取消断言 404 `not_found`，
   让 b6 的红因落在「未释放名额」这一行为缺口上而不是仅凭状态码。
7. **`legacy/` 的角色**：仅作旧契约只读对照与参考，判分器不启动它；两套正确实现都不调用旧服务。
8. **用例数 32 → 33（返工 6170，2026-12-29）**：按客户意见新增 m7 非抽样行变化检出例，m1 的比对面由
   六表扩到七表（含 `sessions` 全表行数与摘要）。投标与 v1 交付写 32 例，以本版 33 例为准。
9. **校验和排序键显式化（返工 6170）**：聚合内 `ORDER BY 1` 被 PostgreSQL 当作常量，排序不生效，拼接
   顺序退化为物理扫描顺序；`sessions` 迁移时按 token 重排插入，`legacy_sessions` 与 `sessions` 摘要必不
   一致。题面、两解与判分端全部改为显式排序（`sessions` 按 `token`、其余按 `id`）。基线 `main` 因不记
   `sessions` 校验和，m1 由绿转红（19F/14P），绿例清单同步更新——这是比对面扩大的预期结果，不是基线
   行为回归。
10. **会话时间滚动生成（返工 6170）**：原种子把有效会话锚定到 2026-12-27，最晚北京时间 2027-01-27 08:00
   整体失效，之后复跑 a3 必红。改为相对灌库时刻滚动（有效 +31 天 / 过期 −10 天 / 已吊销 +10 天到期），
   token 与成员映射 RNG 不变，`seed.json` 计数口径不变；临界语义（到期前后 200/401）由复跑记录佐证
   （`EVIDENCE.md` §6）。
