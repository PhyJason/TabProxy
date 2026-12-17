![三个标签轮廓，当前页高亮](./assets/line.png)

# TabProxy

TabProxy 是基于 Chromium Manifest V3 的代理管理扩展。用户可在当前标签页切换本地 HTTP 或 SOCKS5 代理。扩展通过 `chrome.proxy` API 应用固定代理或代理自动配置脚本（PAC）。

**[获取 Chromium 版 v2.3.0](https://github.com/PhyJason/TabProxy/releases/tag/v2.3.0)** · [查看安装步骤](#安装扩展)

<a name="2-界面截图与功能演示"></a>

<a name="ippure-实战效果与悬浮窗联动"></a>
<a name="主控弹窗夜间模式--日间模式"></a>

## 实际效果

[![TabProxy 深色弹窗上半部，当前标签已开启，下面可选四种模式](./assets/tabproxy-panel.jpg)](./assets/tabproxy-panel.jpg)

弹窗顶部显示当前站点和代理状态，下方提供四种模式。界面中的 VPN 开关控制浏览器代理，不会建立系统级 VPN 隧道。

## 典型场景

访问需要代理的文档站点时，可按 `Alt+Shift+P` 启用代理，在弹窗中核对当前域名和状态。仅需转发流量时选择「仅代理」。再次按下快捷键即可关闭。

<a name="1-使用方法"></a>

## 使用方法

### 安装扩展

1. 从[版本页](https://github.com/PhyJason/TabProxy/releases/tag/v2.3.0)下载 `TabProxy-v2.3.0-chromium.zip`，解压到固定目录。
2. 打开 `edge://extensions` 或 `chrome://extensions`，开启开发者模式，选择「加载已解压的扩展程序」，定位到含 `manifest.json` 的目录。
3. 确认愿意授予代理、隐私设置和所有网站访问权限。在普通网页打开扩展，应看到当前站点和开关。

### 3 步快速上手

1. 启动已有的 HTTP 或 SOCKS5 客户端，打开「设置 → 本地代理」，填入它实际监听的端口并保存。
2. 在目标页用悬浮开关或快捷键启用。新开子页可能继承选择，请检查弹窗列表。
3. 选择模式，切换页面后复核访问结果。需要时用「全部关闭」清除选择。

## 状态与限制

选择按标签记录，浏览器代理设置却是共享的。活动页启用时用固定代理，其他情况下可能按 PAC 域名规则分流，存在直连回退。后台请求和同域名页面不能保证隔离。开关状态不能证明真实出口或匿名性。

[本地测试](https://github.com/PhyJason/TabProxy/blob/main/test/tab-proxy.test.js)已通过。没有做真实网络和跨站隐私测试。

<details>
<summary>常用端口、预设与原理</summary>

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

### 自定义预设页 & 1 秒悬停说明

点击右上角 **`⚙️`** 或「自定义」卡片右侧 **`✎`** 进入二级设置页：
- **自定义预设初始全空**，且独立持久保存，切去其他模式再切回不会丢失。
- 鼠标在简化短标题上停留 **1 秒** 才出现高对比提示气泡，移开或点击立即取消，不挡操作。

<a name="3-四大模式与防泄露原理"></a>

## 四大模式与防泄露原理

- **仅代理** 只转发，便于先确认连通性。
- **普通模式** 增加远程解析与 WebRTC 设置。
- **Claude Mode** 还涉及页面时区、语言与字体探测，网站兼容性可能变化。
- **自定义** 分别保留协议、解析和隐私选项。

页面层处理涉及 Date、Intl、语言和字体探测，不改 HTTP Accept-Language。没有使用 chrome.debugger。

</details>

<a name="4-本地测试"></a>

## 本地测试

在仓库根目录用 Node.js 运行。

```powershell
Get-ChildItem src/*.js, test/*.js |
  ForEach-Object { node --check $_.FullName }
node test/tab-proxy.test.js
```

内置单元测试覆盖域名/PAC 路由、`fixed_servers` 与泛域名隔离、页面主世界沙盒指纹校验、4 模式及空自定义预设持久化、Service Worker 防死锁烟雾测试与开源权属元数据校验。

---

<a name="5-常见问题"></a>

## 常见问题

**如何隐藏或重新打开右下角悬浮窗？**
在悬浮窗展开菜单点 **隐藏** 即可收起；随时打开扩展右上角 **`⚙️` → 通用设置 → 勾选 `悬浮窗`**，当前打开的所有网页会立即自动恢复悬浮窗，无需刷新页面。

**为什么选了新加坡 / 香港 / 台湾节点，时区偏移仍然显示 `UTC+8`？**
香港、新加坡和台北均使用 UTC+8。时区名称不同，UTC 偏移量仍可能相同。

**为什么不同环境下的 Emoji 渲染结果存在差异？**
扩展保留系统原生 User-Agent。操作系统和字体环境仍会影响检测结果。

**扩展会联网上传任何本地数据吗？**
按原文档说明，除主动点击「测速」或首次开启代理时请求 `1.1.1.1/cdn-cgi/trace` / `www.google.com` / `github.com` / 所选 DoH 进行实时探测外，所有配置与标签页状态仅保存在本地 `chrome.storage`。此说明未经独立网络审计。

---

<a name="6-开源协议与版权"></a>

## 开源协议与版权

- 开源协议：[GNU General Public License v3.0 (`GPL-3.0-only`)](LICENSE)
- 版权声明：详见 [NOTICE](NOTICE) · `Copyright (c) 2026 PhyJason`
- 任何二次分发、修改或打包，必须保留原作者 `PhyJason` 版权署名及项目链接，并以 GPL-3.0 协议完整公开源码。
