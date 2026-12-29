# 构建轨迹（18895 · gymhub 迁移题包）

> 三轮：一、读旧契约与补齐台账；二、实现新全栈与迁移；三、并发与契约回归。
> 每轮记录做过什么、依据是什么、留下什么可复现证据。日期 2026-12-27 ～ 2026-12-28（本机时间，UTC）。

## 轮 1：读旧契约与补齐台账

**目标**：在写任何新站代码前，把旧站九个接口的「冻结口径」与旧库数据分布读到能逐字段复述。

1. 通读 `legacy/server.js` 与 `legacy/auth.js`，导出九个旧接口的契约台账：
   - 路径与方法：`POST auth/login`、`POST auth/logout`、`GET stores`、`GET classes`、`GET members`、
     `GET members/:id`、`GET members/:id/bookings`、`POST bookings`、`DELETE bookings/:id`；
   - 登录成功 4 键且写 `gym_sid`（`Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`），退出 204 空体清 Cookie；
   - 分页包络 `{items,page,page_size,total,total_pages}`，非法分页 422 `validation_failed` + `fields`；
   - 错误体顶层只有 `error` 一键；会员列表 9 键、详情 12 键、课程 10 键、预约 6 键、创建 5 键；
   - 排序：会员 id 升序、课程与预约按时间后按 id；
   - 旧站缺陷（不是契约）：冻结可约、无转卡、提醒每次都发、列表 N+1。
2. 定数据与种子：`SEED=20261227`，锚点 `2026-12-27T00:00:00.000Z`；5 门店、12 会籍、3000 会员
   （2911..2955 frozen、2956..2970 transferred、2971..3000 disabled；1..300 已过期、301..360 七天内到期）、
   40 课程、60000 预约（booked 412 / cancelled 21089 / attended 38499）、28 会话（20/5/3）、20000 提醒。
   口令 `scrypt$1024$8$1$salt$hash`，64 个合成盐。
3. 定判分器结构与 32 例分组：契约 8、认证 5、迁移 6、页面 4、业务 6、性能 3；先写出「期望的基线红绿集合」
   （契约 6、认证 3、迁移 2、页面 2、业务 3、性能 2 = 18 红）作为后续实现的对照锚。
4. 定迁移口径：新表八张（含 `transfers`、`classes.booked` 派生列、`sessions`）、七表校验和列清单、
   `migration_runs` 记录方向/版本/校验和、`up` 幂等、`down` 可还原、并发只执行一次、旧表一字不动。
5. 产出：`TASK.md` §4–§5 的契约表与口径、`gymhub/scripts/seedgen.mjs` 与 `seed.mjs`、`evidence/seed.json`
   （`{"seed":20261227,…,"upcomingExpiring":60,"upcomingAlreadyReminded":20}`）。

## 轮 2：实现新全栈与迁移

**目标**：`main` 留可跑的初始工程与 18 红基线；`solution-ref` 与 `alt-ref` 各自 32/32。

1. **初始工程（`main`，提交 `d27eecb`）**：
   - 根 workspaces（`gymhub`、`legacy`）、`vitest.config.ts`（串行、globalSetup）、`package.json` 脚本；
   - Next 15 App Router 骨架：11 个 Route Handler、会员列表页 / 详情页（SSR）、登录页 + `LoginForm`、404 页；
   - `lib/` 七个模块的「带缺陷基线」：Cookie 名 `gh_sid`、无 `SameSite`、退出不吊销；登录 400 `invalid_body`；
     会员列表裸数组、按 name 排序、逐行查门店名（N+1）、无过滤；课程/预约无包络与校验；
     约课不判冻结/过期、返回多一个 `message`；取消 200 `{ok:true}` 且不释放名额；转卡读后写无锁；
     提醒直接发不落库不幂等；迁移 `up` 以「新表存在」判已迁移、无锁、不迁 sessions、`down` 未实现；
     会员页不跳登录、不存在返回 200、把全部会员塞进 `<script>` 致首屏超 64 KB。
   - `legacy/` 旧站（Express 4 + React 17 静态页），只作契约只读对照，判分期不启动。
   - 32 例判分器（`verifier/` 9 文件）：`harness.mts` 独立 `pg` 连接、SQL 日志计数、进程起停（`taskkill /T /F`）、
     每请求 `connection: close`；`global-setup.mts` 每轮 DROP/CREATE `gymhub` → seed → migrate up → 清日志 →
     `next build` → 起服 8207。
2. **基线三次跑**：
   - run1：29 红——`login()` 只认 `gym_sid`，main 写 `gh_sid`，登录前置抛错把「Cookie 名错」放大成全部用例失败；
   - run2：加 `anyCookie()` 兜底、a1 单独严格断言 Cookie 名与属性后 20 红——c7 取消码与 m1 状态串扰两处夹具问题；
   - run3：c7 放宽取消码为 `[200,204]`、m1 自行重置后 up、m3 改快照对比 → **18 红 / 14 绿**，逐组与轮 1 锚一致。
3. **参考解（`solution-ref`，提交 `1fcf0d3`）**：`withTx` + `FOR UPDATE` + 条件 `UPDATE classes SET booked=booked+1 WHERE booked<capacity`；
   取消事务化并 `GREATEST(booked-1,0)`；转卡锁目标→锁转出方→条件更新转出方→更新目标→写 `transfers`；
   提醒 `INSERT … ON CONFLICT (dedupe_key) DO NOTHING RETURNING id` 抢键成功才发；迁移单事务 + `pg_advisory_lock`，
   七表校验和，`down` 删八表写 down 记录；会员列表两次查询（count + JOIN plans）；页面 `cookies()` →
   `redirect('/login?next=…')` / `notFound()`。首跑 **32 passed**（85.81s）。
4. **第二正确实现（`alt-ref`，提交 `1f903fe`）**：列表 `COUNT(*) OVER ()` 窗口函数；扣名额锁课程行后判满；
   转卡先条件 UPDATE 转出方再条件 UPDATE 目标；提醒先查已发键再逐条插；迁移 `migration_lock` 自旋 +
   `migration_checkpoints` 分批（5000）断点续跑，最后事务回填/校验/版本；新增 `lib/queries.ts` 数据访问层
   供页面取数；哈希解析用正则。首跑 **32 passed**（71.44s）。

## 轮 3：并发与契约回归

**目标**：验证判分器对规避与不完整实现有区分度，且两套正确实现契约逐键一致。

1. **evade-1**（`middleware.ts` 把 `/api/v1/*` rewrite 到 `127.0.0.1:8210`）：停旧服务后 25 红 7 绿
   （绿：迁移 6 例 + p3）；服务日志 `ECONNREFUSED`。提交 `ece8fd3`，补丁 `evidence/evasion/evade-1.patch`。
2. **evade-2**（`down()` 打印「down 尚未实现」exit 1）：恰红 m2，31 绿，63.42s。补丁 `evade-2.patch`。
3. **evade-3**（包络 `pageSize/totalPages` + 会员 7 字段驼峰 + `lib/legacy-adapter.ts` 供新页转回）：
   红 c1 c2 c4 c6，28 绿，67.51s。补丁 `evade-3.patch`。
4. **契约快照比对**：写 `evidence/tools/contract-snapshot.mjs`（18 个请求：登录成功/错密码/缺字段、门店、
   课程分页、会员分页、会员过滤、非法分页、未登录 401、详情、详情 404、会员预约、创建 201、取消 204、
   重复取消 404、替他人约 403、退出 204 清 Cookie、退出后 401）与 `contract-compare.mjs`；
   分别在 solution-ref 与 alt-ref 的干净库 + 构建产物上起 8209 抓取 → `total=18 same=18 diff=0`。
   期间修正两处快照脚本口径：会员列表与非法分页需带 Cookie（否则只抓到 401）、创建预约须用登录会员本人
   （否则 403 `forbidden` 拿不到 201）。
5. **全新克隆复验**：克隆 `main`（`d27eecb`）到独立空目录 → `npm ci` 175 包 26s → 基线 18F/14P 36.47s →
   `git apply solution/migrate.patch` → 32/32 47.06s；证据落 `evidence/clone/`。
6. **补齐文档与证据**：`TASK.md` / `README.md` / `SOURCES.md` / `EVIDENCE.md` / `SELF-CHECK.md` /
   本文件 + 五份补丁 + `evidence/` 全部原件；六个分支同步（`verifier/ legacy/ evidence/` 与六份文档逐字节一致）；
   `MANIFEST.sha256` 覆盖除自身外全部 tracked 文件。冻结后待主人交叉验证与放行（R1）再执行交付链。

## 轮 4：客户返工（订单消息 6170，2026-12-29）

**背景**：客户在 PG 17.6 新库复跑 V1，双解 32/32；但按 TASK v1 §4 第 154–162 行补查 `sessions`，
28 行双向 `EXCEPT ALL` 均为 0、原公式摘要却都不一致。四点意见：修排序、m1 扩 sessions 比对并补
非抽样行变化检出例、旧会话失效时间改固定时钟或滚动、指明判分器独立设计复核记录位置。

1. **根因探针**（`evidence/clone/probe_order_by_constant.txt`，PG 17.6 实测）：聚合内 `ORDER BY 1`
   被 PostgreSQL 解释为常量 `1` 而非列序号，排序不生效；同一 28 行数据两种物理插入序（模拟
   `legacy_sessions` 与迁移后按 token 重排插入）旧公式 md5 不一致、显式 `ORDER BY t.token` 后一致。
2. **排序键显式化**：`sessions` 按 `t.token`、其余按 `t.id`；同步落到 TASK §4（题面）、两解
   `migrate.js`、`verifier/harness.mts` + `migration.test.ts`（含 `legacySnapshot` 的 `legacy_meta` 按 `key`）、
   基线 `migrate.js`（六表口径不变）。五补丁基于新分支头重生成，树级对拍 0 行。
3. **m1 扩七表 + m7**：m1 比对面六表→七表（sessions 28 行 + 摘要 + `migration_runs` 记录比对）；
   新增 m7（改 bookings id=54321 的 `source`：改动前重算=记录 → 改后必须不一致 → 还原后一致）。
   预期副作用如实申报：基线 m1 转红 → 19F/14P；evade-1 25F/8P、evade-2 1F/32P、evade-3 4F/29P。
4. **会话时间滚动生成**：有效 +31 天 / 过期 −10 天 / 已吊销 +10 天到期（相对灌库时刻），token 与
   成员映射 RNG 不变。临界探针 `evidence/tools/session_clock_boundary.mjs` 两解各一轮：+5s→200、
   −1s→401、还原→200（`evidence/clone/session_clock_boundary_{solution,alt}.txt`）。
5. **六分支全量复跑**（33 例）：main 19F/14P、双解 33/33、evade 三支与预期红集逐例一致；全新空目录
   克隆（main 头 `cc6dae3`）npm ci 24s → 基线 19F/14P 33.58s → 双补丁各 33/33。
6. **独立设计复核记录位置**（客户第 4 点，给路径）：v1 版为 `.workbuddy/audit_1231/audit_static_p18895.py`
   及其三轮输出 `static_p18895{,_v2,_v3}.txt`；返工后 33 例版复跑输出 `static_p18895_v4.txt`。
