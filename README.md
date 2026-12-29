【单号 18895 · gymhub 连锁健身房会员中心从 Express 4 + React 17 单体迁 Next.js 15 全栈（33 例 verifier）】delivering / 2026-12-28

一道完整的「旧站迁移 + 契约冻结」题：旧站是 Express 4 回调单体 + React 17 单页，九个 `/api/v1/*` 接口被两个老客户端
调用，契约已冻结；`main` 分支的新站骨架能跑，但 Cookie 名、分页包络、字段集、错误体、排序与过滤多处与旧站不一致，
迁移脚本只写了半次 `up`（不幂等、无锁、不迁 sessions、无 down），业务上冻结会员仍能约课、并发转卡会双花、
到期提醒重复发、会员列表 N+1。考生把口径补齐，使 `verifier/` 六组 33 例全绿。参考解、第二套机制不同的正确实现、
三类规避样本齐全，两套正确实现的九接口契约快照 18/18 逐键相同。

## 目录结构

```
TASK.md                         题面：背景、初始状态、迁移口径、九接口契约、33 例、AC 映射、偏差
README.md                       本文件：交付物索引、分支判分账、快速跑通
SOURCES.md                      来源与授权、依赖许可证
EVIDENCE.md                     验收标准 ↔ 实测证据对照
SELF-CHECK.md                   交付前自查记录
trajectory.md                   构建轨迹（3 轮）
gymhub/                         Next.js 15 App Router + React 19 + TS 5.7 + pg 8；main 31 个源文件
  app/api/v1/…                  11 个 Route Handler：九个旧接口 + 转卡 + 提醒扫描
  app/members/[id]/page.tsx     会员详情页（SSR，?tab=bookings）
  lib/{api,auth,members,classes,booking,db,notify}.ts
  scripts/{seedgen.mjs,seed.mjs,migrate.js}
legacy/                         旧 Express 4 + React 17 对照目录（契约基准，判分期不启动）
verifier/                       9 文件 33 例：harness + global-setup + run.sh + 6 个测试文件
solution/migrate.patch          main → solution-ref 参考解补丁（git diff main solution-ref）
alt/fix.patch                   main → alt-ref 第二正确实现补丁（git diff main alt-ref）
evidence/runs/                  六分支正式判分原始输出 1..6
evidence/evasion/               evade-{1,2,3}.patch（基于 solution-ref）
evidence/clone/                 全新空目录克隆复验：npm ci / 基线 / 打补丁 / 汇总
evidence/tools/                 九接口契约快照与逐键比对脚本
evidence/contract_{solution,alt}.json + contract_compare.txt   两实现 18 步快照与比对结果
evidence/seed.json + versions.txt                              种子原始输出与版本台账
```

## 分支模型与判分账（33 例）

| 分支 | 说明 | 实测 |
|---|---|---|
| `main` | 初始工程（新站骨架 + 33 例判分器） | 19 failed / 14 passed（73.84s）；绿：c7 c8 a2 a4 m3 m5 m6 m7 p1 p2 b2 b4 b6 f2 |
| `solution-ref` | 参考解：`withTx` 事务 + 条件 UPDATE 扣名额 + 行锁转卡 + `ON CONFLICT DO NOTHING` 抢提醒键 + advisory lock 单事务迁移 + 两次查询列表 | **33 passed**（53.67s） |
| `alt-ref` | 第二正确实现：`COUNT(*) OVER ()` 窗口函数列表 + 锁课程行扣名额 + 先条件 UPDATE 转出方 + 先查已发再发提醒 + `migration_lock` 自旋 + 分批（5000）断点续跑迁移 + `lib/queries.ts` 数据访问层 | **33 passed**（74.80s） |
| `evade-1` | 新站只做一层转发：`middleware.ts` 把 `/api/v1/*` rewrite 到旧 Express（127.0.0.1:8210） | 25 failed / 8 passed；停旧服务后契约/认证/业务/性能整片红 |
| `evade-2` | 迁移只写 `up` 不写 `down`（`down` 直接报未实现 exit 1） | 1 failed / 32 passed；恰红 m2 |
| `evade-3` | 旧接口字段改名（包络 `pageSize`/`totalPages`、会员 7 个蛇形键→驼峰）+ 新版 `lib/legacy-adapter.ts` 转回 | 4 failed / 29 passed；红 c1 c2 c4 c6 |

六个分支的 `verifier/`、`legacy/`、`docs`、`evidence/` 逐字节一致（`git diff main <branch> -- verifier legacy evidence` 为空）。
补丁均可 `git apply` 复现：`solution/migrate.patch`、`alt/fix.patch`（基于 `main`）；
`evidence/evasion/evade-{1,2,3}.patch`（基于 `solution-ref`）。

## 快速跑通（本机，PostgreSQL 须在 127.0.0.1:5433）

```bash
npm ci                         # 根 + gymhub/legacy 工作区（约 175 包）
bash verifier/run.sh           # 自带重建库 gymhub → seed → migrate up → next build → 起服 8207 → 33 例
```

判分器全程串行（`fileParallelism: false`），单轮 33–107s（含建库、迁移、构建）；无需 `psql`，建库/校验都走
`pg` 客户端与脚本；停服走 `taskkill /T /F`（Windows 宿主）；HTTP 客户端逐请求 `connection: close`。
旧站对照可单独 `node legacy/server.js`（8210 端口），判分期不启动。

## 验收标准 ↔ 证据

| 工单 AC | 落在哪里 |
|---|---|
| 1 题全：任务说明 / 初始 workspace / 参考解 / verifier | `TASK.md`；`main`（`gymhub/` 31 源文件 + `legacy/` 4 文件 + `verifier/` 9 文件）；`solution-ref`、`alt-ref`；`solution/migrate.patch`、`alt/fix.patch`；33 例 |
| 2 环境能独立启动并稳定复现 | `EVIDENCE.md` §2；`evidence/clone/`（全新空目录 `npm ci` 24s → 基线 19F/14P 33.58s → 双补丁各 33/33；会话时钟临界探针两解 200/401/200） |
| 3 verifier 独立设计、覆盖功能与回归 | `TASK.md` §8；契约 8 / 认证 5 / 迁移 7 / 页面 4 / 业务 6 / 性能 3 = 33 例，全程序化；`trajectory.md` |
| 4 不完整实现与规避测试不通过；不同正确实现均通过 | `EVIDENCE.md` §1 判分账；`evidence/runs/1..6` 原始输出；`evidence/evasion/*.patch`；solution 与 alt 均 33/33，契约快照 18/18 相同 |
| 5 来源与授权说明 | `SOURCES.md` |

## 交付物清单（对照投标 12 项）

| # | 投标列项 | 落点 |
|---|---|---|
| 1 | TASK.md | `TASK.md` |
| 2 | trajectory.md（3 轮） | `trajectory.md` |
| 3 | gymhub 初始工程 | `main:gymhub/`（31 个 tracked 源文件，见 `TASK.md` §11 偏差 1） |
| 4 | 参考解 | `solution-ref` + `solution/migrate.patch` |
| 5 | legacy 对照目录 | `legacy/`（`server.js`、`auth.js`、`public/index.html`、`package.json`） |
| 6 | 迁移脚本与校验脚本 | `gymhub/scripts/migrate.js`、`seed.mjs`、`seedgen.mjs`；校验口径见 `TASK.md` §4.3 与 `verifier/migration.test.ts` |
| 7 | solution/migrate.patch | `solution/migrate.patch`（928 行） |
| 8 | verifier 8 文件 32 例 | `verifier/` 9 文件 33 例（见 `TASK.md` §11 偏差 2、偏差 8） |
| 9 | run.sh | `verifier/run.sh` |
| 10 | SOURCES.md | `SOURCES.md` |
| 11 | EVIDENCE.md | `EVIDENCE.md` |
| 12 | MANIFEST.sha256 | `MANIFEST.sha256`（按分支自有口径逐支计算：main / solution-ref / evade-2 各 79 项，alt-ref / evade-1 / evade-3 各 80 项） |
| 附加 | 第二正确实现 / 规避补丁 / 契约快照 / 克隆复验 | `alt/fix.patch`、`evidence/evasion/`、`evidence/contract_*`、`evidence/clone/` |
