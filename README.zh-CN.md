# GearTern · 设备借还工作台

**下一场拍摄还能按时出发吗？** 相机已经归还，麦克风送修，线缆还没找到。GearTern 按设备编号追踪每一件实物，指出哪些后续预约受到影响，并列出在整个预约时段均可用的同组替代设备。

[在线试用](https://cobalt-otter.github.io/geartern/) · [离线演示](https://github.com/cobalt-otter/geartern/releases/latest/download/geartern.html) · [本地服务端](https://github.com/cobalt-otter/geartern/releases/latest/download/geartern.mjs) · [English](README.md) · [操作与恢复说明](docs/operations.md) · [数据结构与设计](docs/architecture.md) · [参与贡献](CONTRIBUTING.md) · [MIT 许可](LICENSE)

[![摄影社借还工作台，显示麦克风替代方案和仍缺失的线缆](docs/counter-zh.png)](https://cobalt-otter.github.io/geartern/)

GearTern 0.1.0 适合社团、社区媒体实验室和剧场使用的一台受信任电脑。演示版和本地服务器共用同一套预约、借还规则。无需注册账号、接入云端、调用摄像头或安装运行时 npm 包。

## 选择使用方式

| 用途 | 打开或运行 | 数据保存位置 |
| --- | --- | --- |
| 试用摄影社示例 | 用现代浏览器打开 `portable/geartern.html` | 只在当前标签页的内存中，刷新后重置 |
| 实际管理设备 | 使用 Node 22.18 及以上的 22 系列或 Node 24 运行 `node dist/geartern.mjs` | 本机 SQLite 数据库，首次启动为空 |
| 托管演示页面 | 将 `site/` 中的文件部署至 HTTPS 静态站点 | 与单文件演示版相同，只使用虚构数据 |

以上路径是构建产物。已有单文件时，直接打开 HTML，或在所在目录运行 `node geartern.mjs`。使用源代码时，先在项目根目录执行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm start
```

在同一台电脑上打开终端显示的**私密链接**，点击右上角 **中文**。运行期间保持终端开启，用 Ctrl+C 停止服务。刷新浏览器后需重新打开终端里的链接，每次重启服务都会更换密钥。请勿分享链接、截图终端或转发端口。部分 Node 版本会显示内置 SQLite 的实验性提示。

[工作台完整包](https://github.com/cobalt-otter/geartern/releases/latest/download/geartern-0.1.0-kit.zip)包含离线演示、服务端、示例截图和操作说明。启动前请先核对[校验值](https://github.com/cobalt-otter/geartern/releases/latest/download/SHA256SUMS.txt)。浏览器演示请仅使用虚构数据。

## 摄影社交接演练

1. 在单文件演示版的 **Harbor interviews** 旁点击 **归还设备**，输入 `BAT-01` 并按回车。查验电池后保留 **可用**，点击 **确认归还**，再关闭窗口。
2. **Night market** 仍有两项问题。点击 `MIC-01` 旁的 **替换**，确认使用 `MIC-02`。原麦克风继续维修，套件定义也保持不变。
3. 暂无线缆备件。假设组员在侧袋找到了 `CBL-01`，点击 **查看**，查验后改为 **可用** 并 **保存状态**。取件风险提示随之消失。
4. 从交接队列中打开 **Night market**，点击演示版的 **跳到取件时间**。逐件扫描或勾选 `CAM-01`、`MIC-02`、`CBL-01` 和 `BAT-01`，核对齐全后点击 **全部借出**。
5. 查看 **预约历史** 或打印交接单。进入 **记录** 下载 CSV 和完整备份。重置后试试先不还电池就跳到下一场拍摄，观察逾期占用如何影响预约。

真实服务器只有在记录完全为空时才提供 **载入示例**。示例会持久保存，建议在单文件演示版中练习。顶部 **操作指南** 随时可查。

<p><img src="docs/mobile-zh.png" alt="手机上的工作台" width="290"> <img src="docs/return-zh.png" alt="手机上的部分归还窗口" width="290"></p>

## 日常操作与限制

- 每件实物使用唯一的永久编号。可互换的设备须填写完全相同的替换组。可将多个套件和散件一起预约，重复设备或冲突时段会标出具体编号。
- 工作台展示未来七小时内最多六件设备，优先展示受影响的预约。通过 **查询时段** 查看所有设备。当前状态为可用的设备也可能已有预约。
- 使用能发送编号和回车的键盘式扫码枪，或直接手动操作。一次借出整个预约，归还时可逐件处理。送修、待找回、确认丢失和退役状态均需人工解除。
- 时间采用工作站本地时区，含开始、不含结束。逾期未还的设备会阻止所有后续取件。过期未取的预约会保留历史。可在 **预约** 中改期、替换或取消。需要大幅调整内容时请明确取消后重新预约。
- 默认数据库为 `~/.geartern/geartern.sqlite`。使用私有、不同步的本地目录。可通过环境变量 `GEARTERN_DIR` 指定新目录。仅限一台受信任电脑，不提供公网共享、人员权限、收费、通知或自动归档。
- **完整备份未加密**，含历次代号、备注和操作记录。定期下载并妥善保存。恢复前先备份，在 **记录** 里选择可信的原始 JSON 文件，核对数量后确认替换。服务器仅保存最近一次恢复前的副本，可通过 **下载恢复前的记录** 取回。若数据库异常，请保留原目录，指定新目录后从备份恢复。CSV 和交接单不含预约标题、借用代号或备注，设备名称中也请勿填写个人信息。
- 容量上限为 20,000 次变更、50,000 件次预约及 4 MiB 紧凑 JSON，系统为归还和取消预留空间。接近上限时请停止新增预约，处理完未结事项后备份归档，并在新目录中开始下一期工作。

## 源码验证

```sh
npm ci --ignore-scripts
npm exec --offline -- playwright install chromium
npm run verify
```

Playwright 使用锁定的本地命令行工具，首次运行可能需要下载 Chromium。验证包含类型检查、构建、预约规则、本地回环服务器和浏览器测试。详见[贡献说明](CONTRIBUTING.md)和[依赖许可说明](THIRD_PARTY_NOTICES.md)。
