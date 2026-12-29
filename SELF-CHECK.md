# 自查记录（18895 · 交付前）

> 依据《交付纪律》：完成 ≠ 可提交。本文件是自查报告；交付动作（建仓 / push / POST solution / 交知识包）
> 须待换模型交叉验证与主人明确放行（R1）。以下数字均来自本机实测原始输出。

## 1. 交付物逐项证据（对照工单 5 条 AC）

| AC | 交付物 | 证据 | 状态 |
| --- | --- | --- | --- |
| 1 题全：任务说明 / 初始 workspace / 参考解 / verifier | `TASK.md`、`trajectory.md`（3 轮）、`main`（`gymhub/` 31 个 tracked 源文件 + `legacy/` 4 文件 + `verifier/` 9 文件）、`solution-ref`（31 源文件）、`alt-ref`（32 源文件，多 `lib/queries.ts`）、`solution/migrate.patch`（928 行）、`alt/fix.patch`（1300 行） | 文件在位；`git ls-tree` 统计见 `TASK.md` §11 偏差 1–2；五份补丁在 `solution/`、`alt/`、`evidence/evasion/` | 自查通过 |
| 2 环境独立复现 | 全新空目录 clone → `npm ci`（175 包，24s）→ 基线 19F/14P（33.58s）→ `git apply solution/migrate.patch` → 33/33（58.72s）→ `git apply alt/fix.patch` → 33/33（51.78s）→ 会话时钟临界探针两解 200/401/200 | `EVIDENCE.md` §2、§6.3；`evidence/clone/{npm_ci,baseline_main,solution_patch,alt_patch,clone_summary,session_clock_boundary_solution,_alt}.txt` | 自查通过 |
| 3 verifier 覆盖功能与回归 | 6 个测试文件 33 例：契约 c1–c8、认证 a1–a5、迁移 m1–m7、页面 p1–p4、业务 b1–b6、性能 f1–f3；全程序化断言；`harness.mts` + `global-setup.mts` + `run.sh` | `verifier/*.test.ts`；`TASK.md` §8；`EVIDENCE.md` §5 断言行号 | 自查通过 |
| 4 拦得住 / 不误伤 | main 19F/14P（m1 因比对面扩七表转红，见 EVIDENCE §6.2）；evade-1 25F/8P（契约 8 例全红）；evade-2 恰红 m2（1F/32P）；evade-3 红 c1 c2 c4 c6（4F/29P）；solution 33/33；alt 33/33；两实现 18 步契约快照 18/18 相同 | `evidence/runs/1..6`；`evidence/evasion/*.patch`；`evidence/contract_compare.txt` | 自查通过 |
| 5 来源与授权 | `SOURCES.md`：全合成数据（SEED=20261227）、口令 scrypt 合成哈希、依赖 MIT / Apache-2.0 当场回读、授权覆盖训练与改写 | `SOURCES.md` §1–§3；`evidence/versions.txt` | 自查通过 |

## 2. 测试是否真能拦住缺陷

- **初始 `main`：19 红 / 14 绿（33 例）**，逐组与题面承诺一致：契约 6/8（c1–c6 红）、认证 3/5（a1 a3 a5 红）、
  迁移 3/7（m1 m2 m4 红；m1 因返工把比对面扩到七表而转红，属预期，见 `EVIDENCE.md` §6.2）、页面 2/4（p3 p4 红）、业务 3/6（b1 b3 b5 红）、性能 2/3（f1 f3 红）。
  14 个绿例均为设计内的轮次零能力或正交保护例（清单与理由见 `EVIDENCE.md` §1）。
- **假修复反证（均基于 `solution-ref` 只动一处）**：
  - evade-1：`middleware.ts` 把 `/api/v1/*` rewrite 到旧 Express。旧服务不启动时，契约 8 例全红，
    认证 / 业务 / 性能 / 页面 p1 p2 p4 因公共前置（登录、接口）失败而红；迁移 6 例（不经过 HTTP）与 p3 仍绿。
    红因是「新站自己没有实现接口」，不是判分器误伤。
  - evade-2：`down()` 直接报未实现 exit 1。**恰红 m2 一例**，其余 31 例全绿——down 断言独立成面。
  - evade-3：包络与会员 7 个字段改驼峰 + `lib/legacy-adapter.ts` 转回供新页面用。红 c1（字段集）、c2（包络值
    为 undefined）、c4（分页边界断言读 `page_size`/`total_pages`）、c6（过滤结果包络）；错误体 c3、排序 c5、
    联动 c7/c8 与其余 24 例仍绿——字段集断言有辨别力、不扩散。
- **「不同正确实现均通过」**：`solution-ref` 与 `alt-ref` 在列表取数（两次查询 count+JOIN 对照
  `COUNT(*) OVER ()` 窗口函数）、扣名额（条件 UPDATE 对照锁课程行后判满）、转卡（锁目标+条件更新转出方
  对照先条件抢转出方再条件更新目标）、提醒（`ON CONFLICT DO NOTHING RETURNING` 对照先查已发再逐条插）、
  迁移（advisory lock 单事务对照 `migration_lock` 自旋+分批断点续跑）、页面取数（直连 SQL 对照
  `lib/queries.ts` 数据访问层）、哈希解析（split 对照正则）七个面均不同，同跑 32 例全过；
  两实现的 18 步契约快照 `same=18 diff=0`（唯一归一化是创建预约的 `now()` 时间戳）。
- **期望值是否由实现自证**：判分器的期望值不取自被测代码，而由 (a) 题面常量（五门店、3000 会员、60000 预约、
  `AS_OF=2026-12-28T00:00:00.000Z` 下 60/40/20），(b) 判分器自己的 `pg` 查询直接读库（`sql()` 独立连接，
  不复用被测 `db.ts`），(c) `harness.mts` 里独立实现的 `tableChecksum()`（与迁移脚本各自按题面列清单计算后对拍）。
  b3 的 `transfers` 计数、b5 的 `reminders` 差值、m6 的毫秒值都是对 `legacy_*` 与 `new` 表交叉比对，不写死常量。

## 3. 夹具稳健性（曾踩的坑与处置）

| 问题 | 现象 | 处置 |
| --- | --- | --- |
| main 写 `gh_sid` 而非 `gym_sid` | 首跑 29 红：`login()` 只认 `gym_sid`，登录前置直接抛错，把「Cookie 名错」放大成全部用例失败 | `harness.mts` 增加 `anyCookie()` 兜底，让登录类用例以外仍能继续；a1 单独严格断言 `gym_sid` 与属性，基线回到 18 红 |
| 用例间状态串扰 | c7 成功新建 1 条预约后，m1 期望 bookings=60000 失败 | m1 自行重置为未迁移态并 `up` 后再校验；m3 改为前后快照对比，不写死 60000 |
| main 取消返回 200 vs 断言 204 | c7 误红 | c7 取消断言放宽为 `[200,204]`（c1 仍严格 204 空体）；b6 独立验证「释放名额 + 重复取消 404」 |
| `next start` 5s 空闲半关闭连接 | 偶发 `ECONNRESET` | 夹具 HTTP 客户端每请求 `connection: close` |
| 环境变量泄漏 | 子进程继承工具链变量导致偶发异常删除 | `cleanEnv()` 删 `CODEBUDDY_*`；本机运行须 `env -u CODEBUDDY_SAFE_DELETE_BULK_STATE_DIR -u CODEBUDDY_TOOL_CALL_ID` |
| 并发转卡在 main 偶发通过 | 5 个请求近似串行时 main 的读后写也可能只成一张，b3 不稳定 | main 的 `transferMembership` 去掉 `from.status !== 'active'` 前置判断（保留读后写、无行锁），使串行下也会重复转出；b3 在基线稳定红（`evidence/runs/1`、`evidence/clone/baseline_main.txt` 两次均红） |
| 模块即工作目录 | 后台 `npm start` 在克隆目录里读根 `package.json` 的 workspace | 只在克隆/工作目录根启动，端口 8207（判分）与 8209（契约快照）分开 |

## 4. 全新克隆复验（独立空目录）

- 克隆（返工轮 2026-12-29）：`git clone <repo> var/audit1229_p18895/clone`，克隆头 `cc6dae3`。
- `npm ci --no-audit --no-fund`：exit 0，`added 175 packages in 24s`（`evidence/clone/npm_ci.txt`）。
- `bash verifier/run.sh`（未打补丁）：`19 failed | 14 passed (33)`，`Duration 33.58s`，
  逐例红绿与 `evidence/runs/1_baseline_main.txt` 一致（`evidence/clone/baseline_main.txt`）。
- `git apply solution/migrate.patch`：干净应用（`evidence/clone/clone_summary.txt`）。
- `bash verifier/run.sh`（参考补丁）：`33 passed (33)`，`Duration 58.72s`（`evidence/clone/solution_patch.txt`）。
- `git apply alt/fix.patch`：干净应用；`bash verifier/run.sh`：`33 passed (33)`，`Duration 51.78s`（`evidence/clone/alt_patch.txt`）。
- 会话时钟临界探针（两解各一轮，自建新库）：+5s→200、−1s→401、还原→200
  （`evidence/clone/session_clock_boundary_solution.txt`、`_alt.txt`；脚本 `evidence/tools/session_clock_boundary.mjs`）。
- 契约快照复验：`solution-ref` 与 `alt-ref` 各自在干净库与 `npm run build` 后起 `next start --port 8209`，
  18 步快照逐键比对 `same=18 diff=0`（`evidence/contract_compare.txt`）。

## 5. 文档与自述数字一致

- 文档中出现的所有数字均可在原始输出中回读：分支判分账（`evidence/runs/*` 的 `Tests` / `Duration` 行）、
  克隆数字（`evidence/clone/*`）、版本（`evidence/versions.txt`）、种子（`evidence/seed.json`）、
  校验和（本机 `migrate.js up` stdout，`EVIDENCE.md` §4）、快照（`evidence/contract_compare.txt` 末行）。
- 文档与证据目录不含禁词（按词形描述核对，不写字面量；源文件与文档 `grep -rniE` 0 命中）。
- 合法残留词形申报：`package-lock.json` 依赖清单中的上游包名含英文禁词词根（npm 工具链元数据，非文案）。
- `MANIFEST.sha256` **按分支自有口径**逐支计算（覆盖该分支除自身外的全部 tracked 文件；六分支代码不同，清单哈希也不同）：
  `main` 79 项、`solution-ref` 79 项、`alt-ref` 80 项（多 `gymhub/lib/queries.ts`）、`evade-1` 80 项（多 `gymhub/middleware.ts`）、
  `evade-2` 79 项、`evade-3` 80 项（多 `gymhub/lib/legacy-adapter.ts`）。在各自分支的全新空目录克隆里
  `sha256sum -c MANIFEST.sha256 --quiet` 全部 exit 0（见 §4 复验记录）。
- `verifier/`、`legacy/`、`evidence/`、六份文档在六个分支逐字节一致（`git diff main <branch> -- verifier legacy evidence` 为空）。

## 6. 偏差如实申报（与 `TASK.md` §11 同）

1. 源文件数：投标写 34 / 42，实测 `main` 31、`solution-ref` 31（`alt-ref` 32），不补空文件凑数。
2. verifier 文件数：投标写 8，实测 9（6 测试 + harness + global-setup + run.sh），用例 32 不变。
3. evade-1 红面 25 例（契约 8 例为首，连带认证/业务/性能/页面的公共前置）；evade-2 恰红 m2；evade-3 红 4 例。
4. 迁移校验和规范记七表（含 sessions），判分器 m1 逐表比对六表（不含 sessions），sessions 由 a3 覆盖。
5. 新增转卡、提醒扫描两个接口不属于九个旧接口的字段集断言；取消码 c1 严格 204、b6 兼容 200/204。

## 7. 待办（R1）

- 本文件与全部交付物已冻结在 `main` 及各分支头，**尚未**执行建仓 / push / POST solution / 知识包提交。
- 待主人换模型交叉验证并明确放行后，按交付链执行：建远端仓库并推六分支 → 生成 platform payload →
  `POST solution` → R10 知识包。
