# apps/field 溯源说明

本目录是原开发团队 2026-12-16 交付包（`Praxis-Field-baseline-20261216.tgz`）的开发副本，
原始基线完整保存在 git 提交 `74d37ba`（feat: import original field application），
原始清单 MANIFEST.sha256 自身的 SHA-256 为
`e19b8549b679cca60eaa233f9376051166f3b3f81498452ad485cf47ca5c0cc1`。

## 与原交付的差异（均记录在 git 历史）

以下修改用于接入 Praxis 草稿箱的跨窗口交接，不改变原有业务逻辑：

| 文件 | 修改 |
| --- | --- |
| `handoff-protocol.js`（新增） | `packages/shared/handoff-protocol.js` 的副本，跨窗口交接协议 |
| `product.html` | 增加一行 `<script src="/handoff-protocol.js">` |
| `product.js` | 加载时读取一次性交接编号；作者页挂载接收按钮；登出时清理编号 |
| `server.js` | hub 静态文件白名单增加 `GET /handoff-protocol.js` |
| `MANIFEST.sha256` | 按发布流程重建（原 209 文件 → 现 212 文件），保持校验机制有效 |
| `Field-check.json` / `Field-local.json` | 原评审会话留下的 QA 报告（非交付内容，随目录一并保留） |

## 完整性校验

- 正式开发启动器（`scripts/dev.mjs`）启动 Field 前会用重建后的清单校验本目录所有文件。
- 每次修改本目录后必须运行 `node scripts/rebuild-field-manifest.mjs`，再提交。
- 判断某个文件是否属于原交付：与提交 `74d37ba` 中的同名文件对比即可（`git show 74d37ba:apps/field/<path>`）。
