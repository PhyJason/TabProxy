# TabProxy

> **轻量级标签页级代理 & 防泄露浏览器扩展（Chromium MV3 / Firefox MV2）**
> 专为 **FlClash / Clash Verge / v2rayN / sing-box** 及任意本地 `SOCKS5` / `HTTP` 代理端口打造：浏览器默认直连，只对需要代理的标签页按需开启。

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-emerald.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-2.3.0-blue.svg)](https://github.com/PhyJason/TabProxy/releases)
[![Author](https://img.shields.io/badge/author-PhyJason-black.svg)](https://github.com/PhyJason/TabProxy)

> **免费开源 · 防倒卖声明**
> 本项目由 **PhyJason** 独立开发并以 **GPL-3.0-only** 协议永久免费开源。
> 唯一官方发布页：<https://github.com/PhyJason/TabProxy>
> **如果你是通过闲鱼、淘宝或任何付费渠道购买到本扩展，请立即申请退款并举报倒卖商家！**

---

## 1. 使用方法

### 安装扩展

1. 前往 [Releases](https://github.com/PhyJason/TabProxy/releases) 下载最新的 `TabProxy-v2.3.0-chromium.zip` 并解压到本地文件夹（或 `git clone https://github.com/PhyJason/TabProxy.git`）。
2. 打开 Microsoft Edge 访问 `edge://extensions`（或 Chrome 访问 `chrome://extensions`）。
3. 打开右上角 **开发人员模式**，点击 **加载解压缩的扩展**，选择解压后的根目录即可。

### 3 步快速上手

1. **启动本地代理客户端**：确认 FlClash 等代理工具已运行（默认混合端口 `127.0.0.1:7890`）。
2. **一键开关单页代理**：打开目标网页，点击右下角悬浮胶囊 **`VPN 关` → `VPN 开`**（或点击扩展图标 / 按 `Alt+Shift+P`）。
   - 该标签页打开的子链接会自动继承代理。
   - 切换到其他未开启代理的标签页，流量立刻保持或切回直连，互不干扰。
3. **按需切换模式**：首页直接选择 **`Claude Mode`**、**`仅代理`**、**`普通模式`** 或 **`自定义`**；常用功能短标题支持鼠标静止悬停 **1 秒** 弹出详细解释。

### 通用本地代理端口配置

**本扩展不绑定 FlClash 私有接口**，只要本地提供标准的 `SOCKS5` 或 `HTTP` 代理端口均可使用（在设置页 `⚙️ → 本地代理` 填入端口点保存即可）：

| 代理客户端 | 常见默认地址与端口 | 推荐协议 |
| :--- | :--- | :--- |
| **FlClash / Clash / Mihomo** | `127.0.0.1:7890` | `SOCKS5`（混合端口） |
| **Clash Verge Rev** | `127.0.0.1:7897` | `SOCKS5`（混合端口） |
| **v2rayN** | `127.0.0.1:10808`（混合）/ `10809`（HTTP） | `SOCKS5` |
| **sing-box / Hiddify / NekoBox** | `127.0.0.1:2080` / `12334` | `SOCKS5` |
| **Shadowsocks / SSH `-D` 隧道** | `127.0.0.1:1080` | `SOCKS5` |

---

## 2. 界面截图与功能演示

### IPPure 实战效果与悬浮窗联动

在未开启代理的页面直连访问，点击右下角悬浮窗开启代理并选择 **Claude Mode (Private Max)** 后，通过 `fixed_servers` 全量 SOCKS5 接管活动标签页，同步伪装系统时区、`Intl` 区域、语言与 Canvas 中文字体探测；即使保持中文页面显示，实测区域指纹风险分仍稳定降至 **3/100 低风险 · 你不是「Claude 中国用户」 · 仅剩 Windows UA 的 Emoji 渲染风格 +3**：

![IPPure check with TabProxy Claude Mode (3/100 low risk)](docs/images/ippure-check.png)

### 主控弹窗（夜间模式 & 日间模式）

- 首页严格精简为 **VPN 主开关 · 四模式选择 · 连通测速 · 已代理标签页（默认预览前 2 行，3 条及以上可平滑折叠展开）**。
- 右上角支持一键切换 **日间 / 夜间模式**，网页右下角悬浮窗同步换肤。

| 夜间模式（首页） | 日间模式（展开列表） |
| :---: | :---: |
| ![Popup Home Dark](docs/images/popup-home-dark.png) | ![Popup Home Light](docs/images/popup-home-light.png) |

### 自定义预设页 & 1 秒悬停说明

点击右上角 **`⚙️`** 或「自定义」卡片右侧 **`✎`** 进入二级设置页：
- **自定义预设初始全空**，且独立持久保存，切去其他模式再切回不会丢失。
- 鼠标在简化短标题上停留 **1 秒** 才出现高对比提示气泡，移开或点击立即取消，不挡操作。

![Popup Settings and 1s Hover Tooltip](docs/images/popup-settings.png)

---

## 3. 四大模式与防泄露原理

| 模式 | 协议 & DNS | WebRTC 防泄露 | 时区 / 偏移伪装 | JS & Intl 语言伪装 | Canvas 中文字体防护 | 适用场景 |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Claude Mode (`Private Max`)** | `SOCKS5` 远程解析 | 开启 | 开启（自动匹配出口） | 开启（保留中文网页显示） | 开启 | Claude / 高风控检测站点 |
| **仅代理 (`纯转发`)** | `SOCKS5` | 关闭 | 关闭 | 关闭 | 关闭 | 仅需走代理、要求最高页面兼容 |
| **普通模式 (`DNS + WebRTC`)** | `SOCKS5` 远程解析 | 开启 | 关闭 | 关闭 | 关闭 | 日常浏览、防 DNS/WebRTC 泄露 |
| **自定义** | 独立配置 | 独立配置 | 独立配置 | 独立配置 | 独立配置 | 个人长期留存偏好组合 |

- **只改前端指纹，不破坏中文阅读**：扩展仅在浏览器页面主世界（`MAIN` world `document_start`）拦截 `Date`、`Intl.*`、`navigator.language(s)` 与 Canvas / `FontFaceSet` 的 CJK 字体宽探针；**不修改 HTTP `Accept-Language` 请求头，也不改动网页 CSS 渲染字体**，中文网站依然正常显示中文。
- **不依赖 `chrome.debugger`**：不会在浏览器顶部弹出黄色“正在调试此浏览器”警告条。

---

## 4. 本地测试

```powershell
node --check src/core.js src/spoof-main.js src/background.js src/content.js src/popup.js test/tab-proxy.test.js
node test/tab-proxy.test.js
```

内置单元测试覆盖域名/PAC 路由、`fixed_servers` 与泛域名隔离、页面主世界沙盒指纹校验、4 模式及空自定义预设持久化、Service Worker 防死锁烟雾测试与开源权属元数据校验。

---

## 5. 常见问题

**Q：如何隐藏或重新打开右下角悬浮窗？**
在悬浮窗展开菜单点 **隐藏** 即可收起；随时打开扩展右上角 **`⚙️` → 通用设置 → 勾选 `悬浮窗`**，当前打开的所有网页会立即自动恢复悬浮窗，无需刷新页面。

**Q：为什么选了新加坡 / 香港 / 台湾节点，时区偏移仍然显示 `UTC+8`？**
香港（`Asia/Hong_Kong`）、新加坡（`Asia/Singapore`）、台北（`Asia/Taipei`）本身就是 `UTC+8` 时区，自动匹配时会与本地偏移相同。如果希望时区偏移也与国内区分开，可在 **`⚙️` 自定义** 里手动指定 `Asia/Tokyo`（UTC+9）或 `America/Los_Angeles`（UTC-8）。

**Q：为什么区域检测的 `Emoji 渲染风格 (+3)` 没有抹掉？**
该弱信号由 Windows User-Agent 推断。强行篡改操作系统 UA 容易导致部分网站登录异常或安全校验报错，因此刻意保留原生 Windows UA（其余 5 项高权重信号均已处理）。

**Q：扩展会联网上传任何本地数据吗？**
不会。除主动点击「测速」或首次开启代理时请求 `1.1.1.1/cdn-cgi/trace` / `www.google.com` / `github.com` / 所选 DoH 进行实时探测外，所有配置与标签页状态仅保存在本地 `chrome.storage`，零统计、零遥测、零第三方上报。

---

## 6. 开源协议与版权

- 开源协议：[GNU General Public License v3.0 (`GPL-3.0-only`)](LICENSE)
- 版权声明：详见 [NOTICE](NOTICE) · `Copyright (c) 2026 PhyJason`
- 任何二次分发、修改或打包，必须保留原作者 `PhyJason` 版权署名及项目链接，并以 GPL-3.0 协议完整公开源码。
