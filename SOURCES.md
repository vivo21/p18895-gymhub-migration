# 来源与授权说明（18895）

## 1. 数据来源

- 本题包内**全部数据为合成数据**：五家门店（含名称与城市）、3,000 名会员（姓名、手机号、邮箱、会籍、
  到期日）、12 种会籍、40 类课程（名称、教练、教室、容量、开课时间）、60,000 条预约、28 条会话、
  20,000 条到期提醒，均由 `gymhub/scripts/seed.mjs` + `seedgen.mjs` 以固定种子 `SEED=20261227` 生成。
- 姓名由常见汉字在 `mulberry32` 伪随机序列下组合，门店/课程/教练名为题包自创的虚构名称；
  手机号按 `139` + 8 位零填充 id 生成，邮箱为 `memberXXXX@example.test`（`.test` 保留域名）；
  不映射任何真实个人、真实门店或真实课程表。
- 会员口令为合成明文 `gympass123` 经 Node 内置 `crypto.scryptSync` 计算的哈希
  （`scrypt$1024$8$1$<saltHex>$<hashHex>`，64 个合成盐；仅用于演示旧哈希格式兼容，非真实凭据）。
- 旧站 `legacy/` 与新站 `gymhub/` 的全部业务代码为本交付物内自写；未复制任何第三方业务代码或素材。
- `legacy/public/index.html` 仅引用本地随包静态文件（不加载外网 CDN、无外部字体/图片/脚本）。

## 2. 依赖与许可证（当场回读各包 `package.json` 的 `license` 字段，见 `evidence/versions.txt`）

| 包 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| next | 15.5.31 | MIT | 新站框架（App Router、Route Handlers、Server Components） |
| react / react-dom | 19.0.0 | MIT | 新站 UI 运行时 |
| pg | 8.13.1 | MIT | Node PostgreSQL 客户端（新站、种子与迁移脚本） |
| typescript | 5.7.2 | Apache-2.0 | 类型检查与构建 |
| vitest | 2.1.8 | MIT | 判分器测试运行器 |
| express | 4.21.2 | MIT | 旧站对照目录 |
| react / react-dom（legacy） | 17.0.2 | MIT | 旧站单页对照 |

以上均为宽松开源许可证（MIT / Apache-2.0），允许在交付物中用于训练、评测、改写与再分发；
本题包未修改其源码，仅在 `package.json` / `package-lock.json` 中声明依赖并锁定版本。

## 3. 授权范围

- 题包（题面、初始工程、参考解、第二正确实现、规避样本、判分器与证据文档）为本次委托原创，
  授权委托方用于模型训练、评测、改写与二次分发。
- 数据为合成数据，不含真实个人信息；无需额外第三方数据授权。
