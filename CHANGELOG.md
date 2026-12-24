# Changelog

## [1.5.2] - 2026-12-24

### Fixed

- **网关控制台 WiFi / 以太网表单回填错误 (`useGatewayConsole.ts`)**:
  - 修复网关 STA 连接失败回退 AP 时，WiFi 静态 IP 表单被运行态热点地址 `192.168.4.1` 覆盖的问题（若直接保存会覆盖设备中的真实配置）；静态 IP 模式严格以 `/api/config` 为准，DHCP 模式仅在 STA 已联网时展示实时地址。
  - W5500 以太网表单改为仅读取持久化配置，避免未配置静态 IP 时回填网卡库推算的伪地址（如网关 `0.0.0.1`）并被保存回设备。

## [1.5.1] - 2026-12-23

### Fixed

- **Modbus 自动模式写入倍率反向换算 (`modbusUtils.ts`, `useModbusActions.ts`, `ModbusControl.vue`)**:
  - 新增 `applyWriteScale` 与 `applyReadScale` 对称换算函数，修复点表自动模式下写入带 `scale` 倍率的寄存器时未按 `输入值 / scale` 反向换算导致下发原值越界的问题（如 `scale: 0.1` 输入 `30` 现在自动换算为 `300` 预览与下发），并跳过 `mapping`、`coil`、`discrete_input` 与 `string` 类型。
  - 区块写入 `syncBlockValues` 与 `executeBlockWrite` 成对接入 `applyReadScale` / `applyWriteScale`，保持表单回填与下发一致。
  - 修复写入框因默认 `step="1"` 与 `min="0"` 无法输入小数（如 `26.5`）和负数的问题，自动模式下标签与写入确认弹窗同步展示寄存器单位或映射名称。
  - 补充 `modbusUtils.test.ts` 中正/负小数与边界条件的读写倍率对称单元测试。

## [1.5.0] - 2026-12-22

### Added

- **全新独立 MQTT 调试工具 (`components/mqtt/`, `stores/mqttDebuggerStore.ts`, `services/mqttClientManager.ts`)**:
  - 启用侧边栏「MQTT 调试」入口，参考 MQTTX 打造多连接通用 MQTT 客户端，与网关专属通道彻底解耦。
  - 支持多连接后台保活、IndexedDB 持久化配置与密码（升级至 `DB_VERSION = 5`，含 300ms 防抖落盘与一键清除密码）、云端提取码一键填充、以及三点菜单（复制/删除）管理。
  - 支持订阅列表管理（彩色标签、QoS 0/1/2、点击按 `+` / `#` 通配符过滤消息、网络闪断自动重连并恢复订阅）。
  - 支持气泡式消息流（原始字节 `Uint8Array` 无损存储、`Plaintext / JSON / Hex / Base64` 实时切换、方向/关键词过滤、点击 Topic 回填与一键复制）。
  - 支持底部发布栏（QoS/Retain/JSON 美化、发送历史翻页、发送成功 Toast 提示、「发送后清空」记忆开关、`Ctrl + Enter` 发送及顶部正向拖拽调整输入区高度）。
- **Go 网桥原生 MQTT TCP/TLS 隧道 (`tools/bridgecore/mqtt_tcp.go`)**:
  - 在本地网桥与单文件客户端新增 `/mqtt-tcp` 二进制 WebSocket-to-TCP/TLS 透传端点，协商 `mqtt` / `mqttv3.1` 子协议，使浏览器可直接调试原生 `mqtt://` (1883) 与 `mqtts://` (8883) Broker。
- **核心协议与网桥自动化单元测试**:
  - 补充前端 Vitest 单元测试（6 个测试文件 / 25 个用例），覆盖 Modbus CRC-16、RTU/TCP 编解码、4 种字节序、Modicon 5/6 位寻址、BACnet CRC 与 `BitString` 解析、HEX/错误翻译及 MQTT 编解码与通配符匹配。
  - 补充 Go `bridgecore` 单元测试（HTTP 代理转发、10 路并发 Probe 写锁安全、TCP 断线重连与 `/mqtt-tcp` 双向二进制透传）。

### Changed

- **Go 双端网桥共享重构 (`tools/bridgecore/`)**:
  - 抽离公共模块 `tools/bridgecore` 并纳入 `go.work`，消除 `tools/anyport` 与 `tools/anyport-bridge` 约 250 行重复的 WebSocket / TCP / UDP / HTTP 代理代码，双端入口精简为薄壳。
- **网关控制台核心逻辑拆分 (`views/gateway/`)**:
  - 将 1,393 行的 `useGatewayConsole.ts` 按领域拆分为 `gatewayApi.ts`、`useGatewaySim.ts`、`useGatewayMonitor.ts`、`useGatewayScan.ts`、`useGatewayOta.ts` 与轻量编排层，保持 `GatewayConsoleContext` 契约完全兼容。
- **传输层类型收口与安全加固**:
  - 在 `@anyport/shared` 的 `ConnectionConfig` 中补充 `bridge` 类型定义，消除 `LocalBridgeTransport` 与 `deviceStore` 中的 `as any` 强转；`MqttTransport` 升级为 `pendingSessions` 集合严格匹配响应，避免并发 Ping 与请求互盖。
  - 为 `renderMarkdown` 与 OTA 状态展示增加 HTML 清洗与转义，防止 XSS 注入风险。

### Fixed

- **Go 网桥并发与代理缺陷修复 (`tools/bridgecore/server.go`)**:
  - 同步 `anyport.exe` 缺失的 `/proxy` 120s 超时与上游 `Content-Type` 透传，修复单文件客户端代理上传大固件超时问题。
  - 为 `gorilla/websocket` 连接增加独立写锁（`wsClient.writeMu`），消除多协程并发写入触发 panic 的隐患，并将 `handleProbe` 改为异步执行避免阻塞会话读循环。
  - 修复 TCP 读协程超时退出后未清理 `sessionConns` 映射导致 15s 空闲后首帧必败的问题。
- **Modbus / Raw / BACnet 前端协议与交互缺陷修复**:
  - 修复 `useModbusActions.ts` 在 Modbus TCP 模式下按 RTU 偏移解析响应功能码导致 Toast 错位的问题，补充 Toast 定时器防抖、自动解锁 `useBase1` 地址偏移，并将区块预读由 `setTimeout(800)` 改为响应式事件监听与异常安全清理。
  - 修复串口透传面板在 `<keep-alive>` 切回时未触发 `onActivated` 切换 `HEX_RAW` 协议的问题。
  - 修复 `BacnetService.ts` 中 `BitString` 类型硬编码返回值的解析缺陷，按 ASHRAE 135 规范正确解码位串与 unused bits。

## [1.4.2] - 2026-12-21

### Added

- **网关控制台新增 Mode 7 寄存器扫描模式 (`GatewayScanPanel.vue`, `GatewayModeTab.vue`, `useGatewayConsole.ts`, `types.ts`)**:
  - 新增 `GatewayScanPanel.vue` 面板组件，采用左右等高分栏布局（左侧参数配置、右侧结果展示内部滚动），顶部集成启动/停止/刷新按钮与实时进度条。
  - 支持 **Modbus RTU**（复用当前 RS485 通道）与 **Modbus TCP**（支持目标 IP / 端口与 Auto / W5500 / WiFi 网络链路选择）双传输协议。
  - 支持 **从站 ID 扫描**（1..247 在线设备探测，禁用无关探测字段并支持一键跳转填充从站 ID）与 **只读寄存器扫描**（`FC01`~`FC04`、批量读取、自适应探测、默认 `350ms` 超时）。
  - 明确标注协议地址为 **Base 0**，支持结果关键字过滤与 **CSV 导出**，并对接 `/api/scan/start`、`/api/scan/stop`、`/api/scan/status`、`/api/scan/result` 接口。

## [1.4.1] - 2026-12-08

### Added

- **控制台本地固件上传升级 (`GatewayOtaTab.vue`, `useGatewayConsole.ts`)**:
  - 在「固件维护与 OTA」页新增本地 `.bin` 固件选择与上传升级入口，浏览器侧先校验 `0xE9` 与 `ESP_APP_DESC_MAGIC_WORD` 镜像头（防止误选 bootloader 或合并镜像），再通过 `multipart/form-data` 流式推送至网关 `/api/ota/upload`。
  - 支持基于 `XMLHttpRequest` 的上传进度显示与固件写入重启后自动重连轮询。

### Changed

- **OTA 检查与下载改为控制台代理 (`useGatewayConsole.ts`)**:
  - `checkOta` 由控制台直接请求配置中的 `otaApi`（`${otaApi}/api/ota/check?project=anyport&chip=ESP32C3`），不再依赖网关设备连接外网；`doOta` 由控制台下载 `.bin` 并附带 `md5` 参数流式推送至网关，兼容纯内网/无 WiFi 的有线网关升级。
- **Bridge HTTP 代理兼容大文件 OTA (`tools/anyport-bridge/main.go`)**:
  - 将 `/proxy` 上游请求超时从 `8s` 放宽至 `120s`，并透传上游响应 `Content-Type`（不再强制覆写为 JSON），避免公网 HTTPS 穿透代理推送大固件时超时或响应头失真。

### Fixed

- **Modbus 轮询计数满 250 次后响应失效 (`collectionStore.ts`, `useModbusActions.ts`)**:
  - 修复 `modbusLogs` 达到 500 条上限后数组长度恒定导致 `watch(() => deviceStore.modbusLogs.length)` 不再触发的问题，改为监听队首日志唯一 `id`（`deviceStore.modbusLogs[0]?.id`）。

## [1.4.0] - 2026-11-25

### Added

- **网关 OTA 双分区容灾回滚与 Markdown 更新日志渲染 (`GatewayOtaTab.vue`, `utils/markdown.ts`)**:
  - 适配 ESP32 双 OTA 分区（A/B 分区）容灾机制，实时展示当前运行固件版本与备用分区固件版本（`otaBackupVersion`），支持在升级异常时通过“一键回滚备用固件”安全恢复至上一稳定版本。
  - 引入 `marked` 引擎并封装 `renderMarkdown` 工具，支持在检测到新固件时将云端下发的 OTA 更新日志（Changelog）渲染为结构化 GFM Markdown 视图。
- **公共基础服务与工具模块提取**:
  - 新增 Modbus 公共 PDU 编解码核心（`protocols/modbus/modbusPdu.ts`），封装 `encodeModbusRequestPdu` 与 `decodeModbusReadPayload`。
  - 新增云端 MQTT 配置提取服务（`services/cloudConfigService.ts`），将云端凭据拉取逻辑从 UI 组件中解耦。
  - 新增通用 ID 与时间格式化工具（`utils/id.ts`），统一提供兼容非安全上下文的 `generateUUID`、轻量短标识 `generateShortId` 及 `formatDateTime` / `formatTimeWithMs`。

### Changed

- **网关控制台架构模块化深度重构 (`GatewayConsoleView.vue` -> `views/gateway/`)**:
  - 将原本超过 2,700 行的巨型单文件 `GatewayConsoleView.vue` 按职责拆分为高内聚的模块化架构（主视图精简至 69 行）：
    - **业务逻辑层 (`composables/useGatewayConsole.ts`)**：集中管理网关连接轮询、参数表单、总线嗅探、从站模拟器与 OTA 状态。
    - **视图组件层 (`components/`)**：拆分为 `GatewayTopbar`（顶部硬件遥测栏）、`GatewayNetworkTab`（基础与端口配置）、`GatewayModeTab`（7 种业务模式配置）、`GatewayMonitorPanel`（总线监听与质量诊断）、`GatewaySimPanel`（内置从站模拟器）、`GatewayOtaTab`（固件维护与容灾回滚）与 `GatewayDialogs`（DHCP 新 IP 上报及全局诊断弹窗）。
    - **独立样式与类型契约 (`styles/gateway-console.css`, `types.ts`)**：实现视图结构、交互逻辑与样式表彻底解耦。
- **协议层、状态层与样式表精简去重**:
  - **Modbus 双适配器归一**：`ModbusRtuAdapter` 与 `ModbusTcpAdapter` 统一复用 `modbusPdu.ts` 与 `appendCRC16`，消除双端重复的请求帧构建与响应负载解析代码。
  - **BACnet 与传输层清理**：在 `BacnetService` 与 `LocalBridgeTransport` 中统一复用 `@/utils/hex`（`hexToBytes`、`bytesToHexCompact`）；移除 `bacnetCrc.ts` 中冗余的非查表版 `calculateBacnetCrc8` 函数。
  - **Modbus 日志与状态优化**：在 `useModbusLogs.ts` 中提取 `matchProfileRegister` 统一处理点表寄存器与多字从属匹配；清理 `useModbusState.ts` 与 `@anyport/shared` 中未使用的冗余状态与类型定义。
  - **样式系统瘦身**：清理 `modbus-ui.css` 中约 650 行历史冗余样式，并在全局 `style.css` 中补齐 `--color-bg-dim`、`--color-text-muted`、`--color-primary-light`、`--font-mono` 等主题 CSS 变量。
- **工程化配置与文档治理**:
  - 将根目录及前端包的 `lint` 脚本更新为 `typecheck`（`vue-tsc -b`），强化构建前类型检查。
  - 清理过期冗余文件（移除 `overview.md`、`packages/frontend/README.md`、`packages/frontend/.gitignore`、`tools/anyport-bridge/build.bat` 及 `main.go` 中未使用的全局变量）。
  - 重构并精简 `.gitignore` 与 `README.md` 项目架构文档。

### Fixed

- **网关列表移除逻辑修复 (`deviceStore.ts`)**:
  - 修复 `removeGateway` 仅匹配 `gatewayId` 导致按复合 `id`（`siteId/gatewayId`）删除网关失败的问题。
- **格式切换按钮激活态补充 (`ModbusMonitor.vue`)**:
  - 为监控面板 HEX / DEC / BIN 格式切换按钮补充 `active` 类名绑定，修复主题样式下的激活态指示。

## [1.3.2] - 2026-11-23

### Added

- **WiFi DHCP 配网新 IP 自动轮询上报与回显**:
  - 在网关控制台保存配置并触发重启后，新增自动重连轮询机制（`waitForRebootAndReportIp`），在网关成功接入目标 WiFi 并获取路由器 DHCP 分配的局域网 IP 后，自动弹出新 IP 上报窗口（展示分配的 IP、子网掩码、默认网关与 DNS）。
  - 支持在弹窗及 WiFi 设置卡片顶部状态横幅中一键复制新分配的局域网 IP 并自动填入顶部网关地址栏，无缝衔接从 `anyport` 临时配网热点切换到局域网直连的配网流程。

### Changed

- **总线监听与质量诊断模式布局重构 (`GatewayConsoleView.vue`)**:
  - 将“主从应答成功率”、“从站响应耗时 (RTT)”、“超时无应答 / 异常码”、“CRC 错帧 / 总捕获帧”四项指标卡片的副统计信息移至标题右侧同行展示，缩减单卡垂直高度。
  - 重构为 **“上（过滤与控制工具栏）+ 左下（质量诊断指标栏）+ 右下（实时总线报文嗅探流）”** 的分栏格局，并移除报文框顶部冗余说明文字，使左右区域首尾严格齐平，大幅扩充实时报文显示框的同屏可见行数。

### Fixed

- **Web Serial 串口连接断开导致 ESP32 网关硬件复位修复 (`WebSerialTransport.ts`)**:
  - 修复通过 USB 串口直连 ESP32-C3 原生 USB CDC 网关时，断开连接导致网关意外硬件复位重启（`USB_UART_CHIP_RESET`）的问题。
  - 根本原因在于 Chromium Windows 实现（`serial_io_handler_win.cc`）在单次清除信号时存在 `CLRDTR` 先于 `CLRRTS` 的非原子执行顺序，产生 `(DTR=0, RTS=1)` 瞬态电平触发 C3 硅片内部硬连线的芯片复位逻辑。
  - 引入 `clearControlSignals` 安全释放机制，严格按 `RTS -> DTR` 独立顺序降电平；并在串口打开（`connect`）时立即初始化至 `(0, 0)` 安全状态，彻底避免串口关闭及突发断开时的硬件复位。

## [1.3.1] - 2026-11-20

### Fixed

- **本地网桥 HTTP 代理修复 (`/proxy`)**:
  - 修复网桥在向目标网关转发 HTTP POST/PUT 请求时由于透传流导致的 `Content-Length` 丢失与 `Transfer-Encoding: chunked` 分块传输问题。
  - 显式为代理请求注入准确的 `Content-Length` 标头并禁用分块编码，彻底解决 ESP32 嵌入式单片机在保存全量参数时解析 JSON 失败（报错 `400 invalid_json`）的通信缺陷。
- **发布流水线与存储桶资产精简**:
  - 优化 GitHub Actions 发布工作流（`.github/workflows/release.yml`）：移除 R2 上传时的冗余版本号文件，统一以 `anyport.exe` 与 `anyport-bridge.exe` 核心程序覆盖归集，恪守 KISS 原则保持云存储简洁。

## [1.3.0] - 2026-11-20

### Added

- **架构轻量化与 Windows 绿色单文件发布**:
  - 全面退役沉重的 Docker 容器化方案，转向面向工控现场的轻量免安装单可执行文件。
  - 新增全功能客户端 **`anyport.exe`**：基于 Go 原生开发，通过 `//go:embed` 将前端静态资源（HTML/JS/CSS）一体化嵌入；内置本地 SPA 文件服务、WebSocket 协议网桥（`/ws`）与反向代理（`/proxy`），启动后自动拉起默认浏览器访问 `http://127.0.0.1:8081`，体积仅约 8MB。
  - 保留并解耦轻量独立网桥 **`anyport-bridge.exe`**（约 6MB），满足无头或纯中继转发环境。
  - 新增 `tools/build-dist.bat` 一键打包脚本与根目录 `pnpm run build:exe` 便捷指令。
  - 升级 GitHub Actions 自动化发布流水线：标签推送时自动构建并发布 `anyport.exe` 与 `anyport-bridge.exe` 资产。
- **全新 AnyPort 网关控制台**:
  - 新增专用硬件网关管理视图（`GatewayConsoleView.vue`），支持配置 ESP32 核心网关的 WiFi 无线、W5500 硬以太网、双路 RS485 端口及 7 种工控业务模式。
  - 支持网关全量硬件遥测监控（运行时间、结温、RAM/Flash、总线延时与丢包率诊断）以及远程 OTA 固件升级。
  - 网桥反向代理支持：本地网桥引入 `/proxy` 接口，解决在 HTTPS 部署环境下访问局域网 HTTP 网关接口的 Mixed Content 跨域问题。

### Changed

- **UI 交互与输入控件体验升级**:
  - **网关地址输入拆分**：将网关控制台顶部的地址输入框拆分为独立的“协议下拉选择框 (`http://` / `https://`)”与“IP/域名输入框”，无需手动输入协议前缀，提升输入效率与视觉工整度。
- **项目工程清理与文档同步**:
  - 彻底清理退役了 `Dockerfile`、`.dockerignore` 以及历史 Docker 镜像工作流。
  - 将构建脚本归拢至 `tools/build-dist.bat`，保持项目根目录整洁。
  - 更新 `README.md` 部署与使用章节，对齐单文件绿色分发模式。

## [1.2.0] - 2026-05-02

### Added

- **BACnet 调试架构深度重构**:
  - 将原本 33KB 的巨型单文件 `BacnetPanel.vue` 拆分为 `BacnetDeviceExplorer`（设备浏览器）和 `BacnetLogView`（通信日志）等独立组件。
  - 引入了基于 `defineExpose` 和 `templateRef` 的父子组件通信机制，实现了业务逻辑与 UI 布局的深度解耦。
- **前端目录结构标准化**:
  - 建立了以协议为核心的组件管理体系：所有 BACnet、Modbus、Raw 协议组件均已归入各自的子目录。
  - 规范了入口文件命名，统一使用 `index.vue` 作为协议主面板。
  - 清理了 `components/` 根目录，将业务对话框（网关管理、MQTT 配置）移至 `shared/` 共享目录。

### Changed

- **性能与效率优化**:
  - **MQTT 传输优化**: 在 `MqttTransport` 中引入了 `TextDecoder` 实例复用机制，显著降低了高频报文流动时的 GC 压力。
  - **响应式性能提升**: 优化了 `collectionStore` 的数据更新模式，在大批量点位轮询场景下降低了 Vue 响应式系统的计算开销。
  - **日志逻辑去重**: 在 `deviceStore` 中提取了统一的日志追加辅助函数，消除了 Modbus 与 BACnet 协议间冗余的日志上限控制代码。
- **安全性与类型安全增强**:
  - **隐私保护**: 禁用了 MQTT 密码在 `localStorage` 中的持久化存储，有效防止敏感信息泄露。
  - **严格类型化**: 引入了 `GatewayInfo` 等核心业务接口，大幅减少了 `gateways` 等关键状态在 Store 中的 `any` 类型使用。

### Fixed

- **模块解析修复**: 修复了由于 `protocols/raw/index.ts` 缺失导致的某些环境下模块路径别名解析失败的问题。
- **UI 布局校准**: 修复了组件拆分过程中意外导致的 BACnet 工具栏错位问题，恢复了简洁的单行操作体验。

## [1.1.1] - 2026-04-25

### Added

- **通用连接组件 (ConnectionHeader)**:
  - 抽象并重构了跨协议的基础组件，统一了 Modbus、Raw Serial 等模块的配置体验。
  - 支持本地直连 (WebSerial)、远程 MQTT 网关以及本地 TCP 桥接三种模式的无缝切换。
  - 优化了状态指示系统，实时显示 Broker 连接状态、网关在线状态及物理协议链路状态。
- **Raw Serial 面板支持**:
  - 新增原生串口透传调试面板 (`RawSerialPanel.vue`)，支持 ASCII 和 HEX 两种数据交互模式。
  - 支持可配置的定时循环发送功能，并内置 `\r`, `\n`, `\r\n` 等常用后缀快捷选项。
  - 实现了带时间戳的高性能日志监视器，支持 TX/RX 方向区分及 TX HEX 自动转换。

### Changed

- **Modbus 调试体验优化**:
  - **样式精简化**: 深度清理了 `modbus-ui.css` 中约 300 行冗余代码，全面转向 CSS 变量驱动的主题系统，解决了在高时延环境下 UI 响应卡顿的问题。
- **安全与健壮性**:
  - 重构了 MQTT 会话管理逻辑，强制清除 `clientId` 缓存以防止 EMQX 上的并发会话干扰。
  - 完善了由于网络波动导致的连接意图丢失恢复机制。

## [1.1.0] - 2026-04-20

### Added

- **固件烧录工具深度重构**:
  - 全面适配 `esptool-js v0.6.0` 核心库，实现了基于 WebSerial API 的高性能原生固件烧录功能。
  - 引入了**手动复位引导逻辑**，针对 ESP32-C3 等原生 USB 开发板无法软件触发复位的问题，提供了可视化引导提升量产烧录成功率。
  - 新增**烧录后配网指引面板**，包含连接 `anyport` 热点、访问 `192.168.4.1` 及局域网域名访问的三步走可视化教学。
- **独立入口与路由支持**:
  - 实现了视图路由参数支持 (`?view=flasher`)，允许固件烧录工具作为独立功能页签在新窗口打开。
  - 在“支持作者和工具下载”弹窗中新增了烧录工具的快捷入口。

### Changed

- **术语与品牌统一**: 全面将 UI 及文档中提及的“固件下发”更名为更接近硬件语境的**“固件烧录”**。
- **UI 交互优化**:
  - 重新设计了烧录步骤卡片，增加了“断开连接”按钮以释放串口占用，并优化了芯片信息展示区域防止长文本换行。
  - 优化了侧边栏激活逻辑，确保在非菜单导航视图下（如烧录页）菜单项能正确失焦。
  - 加宽了“工具下载”弹窗并调整按钮布局为横向排列，提升了窄长屏幕下的审美一致性。

## [1.0.9] - 2026-04-17

### Added

- **Modbus 轮询数据可视化**: 引入了实时的折线图表 (`DataChart.vue`)，支持对连续采集的点位数据进行动态趋势展示，便于分析设备数值波动。
- **采集会话管理与 CSV 导出**:
  - 实现了基于会话的数据存储逻辑 (`collectionStore.ts`)，支持用户选择导出“当前采集会话”或“全部历史数据”。
  - 新增 CSV 导出工具 (`csvExporter.ts`)，导出的文件包含时间戳、点表描述、原始数值及换算后的工程值，适配 Excel 直接打开。
- **离线历史数据库增量升级**: 扩展了 IndexedDB 存储架构 (`db.ts`)，支持海量采集点位的分秒级高性能存储与快速检索。

### Changed

- **Modbus 采集界面重构**: 引入了三栏式响应式布局，将“通讯配置”、“通讯日志”与“采集结果”完美集成，解决了小屏幕下的内容挤压问题。
- **采集控制逻辑优化**: 支持在连续轮询过程中实时切换图表显示点位，且不会中断后台数据记录。

## [1.0.8] - 2026-04-07

### Added

- **Modbus 6 位寻址全链路支持**: 实现了从前端 UI 到网关从站模拟器的完整 6 位寻址 (Modicon standard) 支持（如 `4xxxxx` 等 6 位大地址），解决了其导致的逻辑溢出、寻址截断及非法索引等核心顽疾。
- **从站模拟器交互大规模升级 (配合网关固件 1.3.1)**:
  - **双寻址基座对照**: 在模拟器中引入 `PLC 地址 (Base-1)` 与 `数据地址 (Base-0)` 表头明确区分，彻底消除通讯调试中常见的“偏移 1 位”困惑。
  - **实时十六进制换算**: 输入 PLC 地址时自动换算并显示协议偏移量的 16 进制形式（如 `410001` -> `2710H`），极大方便了工程师直接比对底层二进制报文。
  - **新手配置指南**: 网页端新增显著的配置提示，引导用户根据上位机（Master）寻址习惯灵活选用基准。
- **Modbus 数据可视化优化**:
  - **精准点位计数**: 修正了读取结果头部“点数统计”逻辑，过滤了结果总结行，并能智能根据功能码动态显示单位为“个寄存器”或“个点”。

### Changed

- **应用品牌标题**: 统一浏览器标题栏显示为“Anyport 调试工具”，提升了作为专业协议转换平台的品牌辨识度。
- **自适应布局重排**: 精细化控制了模拟器配置表的列宽（压缩冗余宽度、增加地址列显位），消除了各尺寸屏幕下的尴尬换行与内容错位。

## [1.0.7] - 2026-03-24

### Added

- **本地直连 Modbus TCP 模式**: 核心新特性。支持在桌面端通过 `Anyport Bridge` 直接调试局域网内的 Modbus TCP 设备（无需 ESP32 网关）。支持在 `Modbus Panel` 中一键切换 TCP 目标并保存配置。
- **通用通讯错误翻译引擎 (Translator)**: 引入了跨平台错误翻译工具，将底层的 Go, ESP32, 浏览器 API 生成的晦涩错误信息转换为对用户友好的中文诊断建议。
- **本地桥接程序 (Anyport Bridge) 健壮性增强**:
  - **会话隔离**: 实现了基于 WebSocket 会话的 TCP 连接池隔离，支持多标签页并发连接而不冲突。
  - **错误追异常功能**: 修复了读取协程异常时的静默失败问题，支持主动向前端推送 `ERROR:` 状态帧。
- **固件 1.2.2 特性深度适配**: 配合网关固件更新，实现了远程下发 W5500 目标地址（TCP Target IP/Port）、回传网关本机 IP 及链路状态的完整闭环。

### Fixed

- **连接意图识别系统**: 引入了 `explicitMqttConnected` 等识别标志，彻底解决了在切换协议或刷新页面时导致的 UI 连接状态误报。
- **诊断日志修复**: 修正了 Modbus 专用诊断视图中探测结果日志的存储路由，确保日志不随协议切换而丢失。

## [1.0.6] - 2026-03-24

### Added

- **Modbus 调试界面重构与模块化**:
  - 彻底重构了 `ModbusPanel.vue`，将其拆分为独立的 `Header`, `Control`, `Logs`, `Monitor` 高内聚组件，提升了代码的可读性与长期维护性。
  - **寄存器搜索下拉菜单**: 为 Modbus 寄存器选择引入了全新的搜索下拉框，支持实时名称过滤，并巧妙地将搜索框集成在下拉面板顶部，极大优化了多点位设备的调试效率。
- **UI 布局与视觉系统优化**:
  - **精确对齐**: 重新设计了 Base 0 / Base 1 切换按钮的布局，现已实现与 PLC 地址显示框的完美左对齐。
  - **紧凑模式 (Compact Mode)**: 压缩了整页边距、组件间距及标题字号，移除了最大宽度限制，使 Modbus 调试界面在视觉与操作体验上与 BACnet 界面保持高度一致。
  - **字节序显示优化**: 适度增加了数据类型旁的 Endian 切换框宽度，确保“CDAB”等 4 字节序标识不再截断。

### Fixed

- **写入确认逻辑重构 (Race Condition Fix)**: 移除了 `ModbusControl` 中不稳定的 `setTimeout` 延迟更新，改为基于 Rx 数据流的 `watch` 机制，确保写入确认弹窗中的“当前设备值”更新 100% 准确，彻底解决了由于网络延迟导致的旧值脏读问题。
- **版本号同步**: 统一了 Monorepo 下各子包的版本管理，确保分发一致性。

## [1.0.5] - 2026-03-12

### Added

- **BACnet 协议全流程支持**:
  - 新增 BACnet/MSTP 和 BACnet/IP 协议适配器，支持完整的协议栈封装与解析。
  - 实现 BACnet 服务层 (`BacnetService`)，支持网络扫描、属性读取及对象列表自动提取。
  - **专用调试面板**: 新增 `BacnetPanel.vue`，支持实时日志解析（自动处理分段握手）、CRC 校验及设备属性树状展示。
- **Modbus 位聚合 (Bits Aggregation)**:
  - 支持在点表中使用 `bits` 数据类型，将 16 位寄存器拆解为独立状态位，并支持自定义 mapping 映射。
  - **UI 展示增强**: 聚合位字段在数据视图中支持分行平衡显示（每行 2 个），极大程度优化了含大量位字段设备的 UI 布局。
- **本地桥接工具 (Anyport Bridge)**:
  - 新增 Go 语言开发的本地网桥工具，用于在隔离网络环境下建立调试隧道。
  - **自动化发布**: GitHub Actions 新增 Go 编译流程，支持在发布版本时自动打包 `anyport-bridge.exe` 为 Release 附件。

### Changed

- **Modbus 地址逻辑重构**: 彻底重构多协议下的地址归一化算法。移除了底层硬编码的“自动减一”，将地址基准完全交由 UI 层的 **Base 0/1** 按钮控制，完美兼容不同厂商的地址偏好，解决了 4xxxx 地址报错的问题。
- **Remote MQTT 体验优化**: 将默认连接模式由 TCP 调整为更常用的 **RTU**，并优化了协议切换按钮的 UI 顺序。
- **点表库管理增强**: 优化了描述信息的搜索与读取优先级，支持显示“已验证”等点表质量元数据。

### Fixed

- **ESP32 网关稳定性重构**:
  - 修复了 GPIO 引脚冲突（解决 USART1 与 CH343/W5500 SPI 引脚的竞争问题）。
  - 升级 MQTT 通讯为 WSS 协议，修复了连接证书校验失败的问题，并优化了 NTP 时间同步流程。
  - 增加 RS485 读前全清物理缓冲区功能，有效降低高频高负载下的通信报文重叠。
  - 支持以太网静态 IP 配置，增强了工业现场的部署灵活性。
- **构建体积优化**: 更新 `.dockerignore` 排除非运行时源码，生产环境 Docker 镜像体积显著减小。
- **依赖清理**: 统一同步主仓库与子包版本号，将冗余的 `.exe` 追踪记录从 Git 仓库中永久移除。

## [1.0.4] - 2026-02-19

### Added

- **架构升级 - 全面转向 MQTT**: 弃用了原有的不稳定 WebSocket 远程连接方案，完整实现了基于 MQTT 协议的跨地域远程调试传输层 (`MqttTransport`)。
- **网关自动发现与健康管理**:
  - 新增网关自动发现机制：通过监听 MQTT 通配符主题动态识别全局活跃网关。
  - 引入心跳监测系统：实时追踪网关负载与在线状态，超时（30秒）无响应自动标记离线。
- **SaaS 级网关管理器 (Gateway Manager)**:
  - **视觉升级**: 采用现代化 Table 布局重构对话框，支持查看 MAC、固件版本、IP 等多维信息。
  - **状态指示**: 为在线网关添加呼吸灯动效，增强实时感知。
  - **一键直连**: 支持在网关列表中直接点击图标回填配置并建立连接。
- **点表选择器 (Modbus Profile Picker)**: 新增独立的点表选择弹窗，支持从本地点表库快速搜索、预览并应用设备点表。
- **实时状态栏优化**: 重构顶部导航栏，在显眼位置展示 MQTT Broker 与网关的独立双状态连接指示。

### Changed

- **移除独立 WiFi 调试模式**: 正式取消原有的 WiFi Socket 直连模式。所有远程调试统一通过 MQTT 网关接入，大幅简化网络配置并提升内网穿透能力。
- **网关智能筛选**: 网关下拉列表现在支持根据输入的 Site ID 实时模糊过滤，优化多设备资产管理效率。
- **默认配置安全增强**: 将默认的 Site ID 和 Gateway ID 修改为空，防止新用户初始化时因产生干扰数据连接至公共测试设备。
- **图标体系迁移**: 全面集成 `lucide-vue-next` 图标库，替换了原有简陋的字符图标，显著提升视觉一致性。

### Fixed

- **幽灵网关修复**: 解决了由于 MQTT Retained 消息残留导致的页面刷新后出现停用网关记录的问题。
- **UI 布局缺陷**: 修复了浅色模式下操作按钮对比度低、图标被默认 Padding 挤压导致不可见等视觉 Bug。
- **组件完整性**: 补充了缺失的 `ModbusProfilePicker` 和 `GatewayManagerDialog` 组件，彻底解决构建阶段的类型引用错误。
- **地址偏移逻辑**: 优化了 Modbus 面板中 Base 0 / Base 1 地址基准切换时的自动校验提示。

## [1.0.3] - 2026-02-11

### Added

- 完整实现 Modbus 调试主流程，包括 Modbus RTU、本地串口和调试面板。
- 新增 Modbus TCP 适配器与 WebSocket 网关传输层，支持通过网关远程调试。
- 新增 ESP32-C3 网关固件工程（`esp32/AnyPortGateway`），用于现场部署 AnyPort Gateway。

### Changed

- 更新 README 文档，完善 Modbus 调试功能说明与架构描述。
- 在桌面端侧边栏中显示当前版本号，便于快速确认部署版本。

### Fixed

- 优化 Modbus 调试数据解析逻辑，确保结果视图与通信日志显示一致。

## [1.0.2] - 2026-02-08

### Added

- **移动端 UI 体验优化**:
  - 重构移动端布局，引入侧边抽屉导航（Drawer）替代底部 Tab 栏。
  - 新增顶部 AppBar，包含实时连接状态指示与页面标题。
  - 为“点表库”页面添加完整的响应式布局适配，提升手机端编辑体验。
  - 引入页面切换平滑动画（Page Transitions）。

### Fixed

- **Modbus 悬浮窗修复**: 修复了报文结构解析和通信日志悬浮窗在部分布局下被截断的问题，并优化了动画流畅度，确保在 Windows 桌面端也能完美显示。

## [1.0.1] - 2026-02-08

### Added

- **Docker 支持**: 添加 Dockerfile，支持基于 Nginx 的容器化部署。
- **CI/CD**: 添加 GitHub Actions 工作流，实现 Tag 推送时自动构建并发布镜像到 GHCR。

### Fixed

- **类型定义**: 修复 `WebSerialTransport.ts` 和 `device.types.ts` 中的 TypeScript 错误，确保项目顺利构建。

## [1.0.0] - 2026-02-05

### Added

- **多协议架构**: 初始化项目，支持 Modbus RTU 协议，预留 DL/T645、MQTT 扩展接口。
- **本地轮廓管理 (Profile Manager)**:
  - 实现设备配置（轮廓）的本地持久化存储（基于 IndexedDB）。
  - 新增“轮廓库”页面，支持配置的保存、编辑、导入/导出。
  - 轮廓包含：通讯参数、点表定义、寄存器映射等。
- **Modbus 功能增强**:
  - **日志解析**: RX 报文 hover 自动解析功能，实时显示 Slave ID、功能码、数据内容及 CRC 校验结果。
  - **操作反馈**: 集成全局 Toast 通知，实时反馈读写指令的执行状态。
  - **交互优化**: 优化了 Modbus 面板的响应式布局，调整了控制按钮的视觉优先级。
- **Web Serial API**: 集成浏览器原生串口通信能力，无需后端代理。
- **PWA 支持**: 配置 Vite PWA 插件，支持应用离线安装与使用。
- **工程化配置**:
  - 采用 Monorepo 结构 (`frontend` + `shared`)。
  - 配置 TypeScript, Vite, Pinia。
  - 添加 GitHub 标准化文件 (`README`, `LICENSE`, `.gitignore`)。

### Changed

- **UI/UX 改进**:
  - 移动端侧边栏头部视觉优化，增强层级感。
  - 登录/配置页面的布局调整，适配更多屏幕尺寸。
  - 响应式设计：实现桌面端与移动端的独立布局与交互优化。
- **README 更新**: 补充了详细的项目技术架构说明。

### Fixed

- **Vite 构建**: 修复 Monorepo 结构下 `shared` 包 TypeScript 文件无法被前端项目直接引用的问题。
- **安全上下文**: 增加对非安全上下文 (HTTP IP) 的检测，并提供明确的错误提示引导用户使用 Localhost 或 HTTPS。
