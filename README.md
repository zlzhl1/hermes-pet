# Hermes Pet

**用一段透明 WebM，在 Windows 桌面上养一只可以拖动、点播动作的宠物。** 接入 Hermes Desktop 后，多只宠物可以同时活动，各自保留位置、外观和互动状态。角色作者可以把专属动作、菜单和面板写成独立插件，让不同角色共享同一套窗口、播放和物理引擎。

Hermes Pet is a Windows desktop pet engine with a standalone WebM player and a source integration for Hermes Desktop. Bring your own character assets.

[快速开始](#快速开始) · [制作角色包](#制作角色包) · [编写角色插件](#编写角色插件) · [集成到桌面端](#集成到桌面端) · [开发与测试](#开发与测试) · [常见问题](#常见问题)

## 选择运行方式

| 你想做什么 | 独立播放器 | 已适配的 Hermes Desktop |
| --- | --- | --- |
| 预览透明角色、拖动、调整大小、右键切动作、托盘召回 | 支持 | 支持 |
| 同时运行多个角色，分别隐藏、移除和恢复 | 读取配置中的第一只 | 支持多实例 |
| 跨屏抛掷、弹弓、碰撞、接住反馈、投喂 | 基础拖动 | 由桌宠引擎与宿主共同提供 |
| 按角色定制动作策略、右键菜单和互动面板 | 读取素材配置 | 支持角色插件 API v1 |
| 对话、语音、工作状态联动 | 可选打开本机宿主的查看器 | 需要宿主服务和相应配置 |
| 检查新版本、安装和回退角色 | 手动更换本地包 | 由宿主管理版本和发布源 |

**本仓库提供引擎源码、独立播放器和最小配置示例。** 运行独立播放器无需安装 Hermes，也无需模型密钥。角色视频、个人配置、模型账号和完整的 Hermes Desktop 应用需另行准备。

## 快速开始

在 Windows 上准备 Git、Node.js 和 npm。[项目清单](package.json)要求 Node.js 22.16 或更高版本，开发建议使用 Node.js 26。以下命令使用 PowerShell。

```powershell
git clone https://github.com/zlzhl1/hermes-pet.git
Set-Location hermes-pet
npm.cmd ci
```

首次安装或启动时需要下载 Electron。准备好你有权使用的角色包后，把下面的路径换成自己的配置文件。

```powershell
$pet = 'D:\Pets\MyPet\config.jsonc'
npm.cmd start -- "$pet"
```

启动时会自动构建播放器。拖动角色可移动窗口，右键可切换动作和尺寸。找不到角色时，单击系统托盘图标召回。退出请使用托盘右键菜单。位置和尺寸保存在本机应用数据目录。

### 只有一个视频也可以试

使用[仓库中的示例](examples/role/config.jsonc)，把下面第一行换成自己的透明视频路径。

```powershell
$video = 'D:\Videos\idle.webm'
New-Item -ItemType Directory -Force -Path .\examples\role\webm | Out-Null
Copy-Item -LiteralPath $video -Destination .\examples\role\webm\idle.webm
$pet = '.\examples\role\config.jsonc'
npm.cmd start -- "$pet"
```

## 制作角色包

一个最小角色只需要配置和待机视频。推荐使用 **16∶9、VP9 编码、带透明通道的 WebM**。也可以从兼容的 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 角色配置开始。

```text
MyPet/
├── config.jsonc
└── webm/
    ├── idle.webm
    └── wave.webm
```

下面的角色会在空闲时播放 `idle.webm`，并把 `wave.webm` 配为点击动作。动作名与文件名对应，省略扩展名。

```jsonc
{
  "animations": {
    "idle": ["idle"],
    "clicks": ["wave"]
  },
  "pets": [{
    "id": "first",
    "name": "小伙伴",
    "size": 462,
    "display": "desktop",
    "position": { "corner": "top-right", "marginX": 24, "marginY": 100 }
  }]
}
```

`size` 控制播放画框的宽度。即便宽度相同，人物在不同视频中占画面的比例也会影响观感。制作一组动作时，尽量统一画布、脚底位置和透明留白。

## 编写角色插件

普通角色包用配置描述“有哪些动作”。当角色需要自己决定“什么时候做哪个动作”，或需要专属菜单、相册和互动面板时，可以在支持 API v1 的宿主里加载角色脚本。

下面的插件给上一节的角色增加一个「挥手」菜单。点击后，角色会在下一次自动选动作时挥手一次，随后继续使用引擎的默认策略。

```js
globalThis.createPetPlugin = (pet, saved) => {
  let queued = false
  return (event, value) => {
    if (event === 'menu' && pet.clips.includes('wave')) {
      return { menu: [{ label: '挥手', command: 'wave' }] }
    }
    if (event === 'command' && value === 'wave') queued = true
    if (event === 'next' && queued) {
      queued = false
      return { clip: 'wave' }
    }
    return {}
  }
}
```

每个实例都有自己的 QuickJS 上下文。脚本通过 JSON 接收事件，可请求播放已安装的动作，或让宿主绘制菜单、文字和面板。脚本没有直接访问 Node.js、DOM、网络和 Electron IPC 的接口。处理事件失败时，当前实例回到通用播放逻辑。

| 事件 | 用途 |
| --- | --- |
| `mount`、`tick` | 恢复状态、处理定时提醒 |
| `next`、`started` | 根据上一个动作、朝向和固定状态选择下一段，记录实际播放 |
| `select`、`map` | 筛选候选动作，或把动作映射到当前服装 |
| `menu`、`command` | 提供菜单，响应用户操作 |

返回 `storage` 字符串可以保存当前实例的状态，下次创建插件时从 `saved` 读取。不同版本沿用同一份状态，升级和回退时要兼容旧格式。完整约定见[角色插件接口](docs/integration.md#versioned-role-plugins)和[运行时实现](desktop/electron/video-pet-plugin.ts)。

**如何独立更新？** 角色脚本和素材可以按角色单独发版。宿主决定从哪里获取版本、如何校验安装包、何时切换和回退。已有接口覆盖的动作策略、菜单和面板可以随角色更新。涉及新窗口能力、物理行为或新增宿主接口时，需要更新引擎并重新构建桌面端。

## 集成到桌面端

完整集成需要一个可以修改源码的 Electron 宿主。原版 Hermes 的插件管理器无法直接安装整套桌宠引擎。建议先在独立播放器里验证素材，再按[宿主集成指南](docs/integration.md)接入下列模块。

| 模块 | 职责与入口 |
| --- | --- |
| 角色库 | [VideoPetLibrary](desktop/electron/video-pet-library.ts) 导入角色包，按档案保存实例、设置和媒体索引 |
| 原生窗口 | [窗口管理器](desktop/electron/video-pet-windows.ts) 管理透明窗口、跨屏运动、托盘与角色切换 |
| 进程通信 | [预加载桥接](desktop/electron/video-pet-bridge.ts) 提供受限接口，主进程验证消息来源 |
| 播放与交互 | [React 播放器](desktop/src/components/pet/video-pet-player.tsx) 负责播放和动作衔接，[桌面浮层](desktop/src/app/pet-overlay) 承载交互 |
| 角色逻辑 | [插件播放器](desktop/src/components/pet/video-pet-plugin-player.ts) 调用角色脚本，[面板](desktop/src/components/pet/video-pet-plugin-panel.ts) 渲染菜单之外的交互内容 |

宿主通过 `bundledRoles()` 声明角色，通过 `roleProgram(key, version)` 提供指定版本的脚本。更新完成后调用 `syncRole(role, false)` 刷新角色。用户已移除的角色保持移除状态，只有明确请求恢复时才传入 `true`。

对话、语音和工作状态需要接入宿主的会话、模型与权限服务。兼容 HTTP 服务应按需启用并限制在本机。Cordis 扩展具有不同的执行权限，请只安装可信扩展。

## 开发与测试

在仓库根目录执行以下命令。

```powershell
npm.cmd run verify
```

| 命令 | 验证范围 |
| --- | --- |
| `npm.cmd run build` | 生成 `dist/core.cjs` 和 `dist/windows.mjs`，构建并嵌入网页播放器 |
| `npm.cmd run typecheck` | 检查 Electron 模块和 TypeScript 工具代码 |
| `npm.cmd test` | 运行核心与主进程 Vitest 测试 |
| `npm.cmd run verify` | 依次执行以上三步 |

若改动涉及播放，沿用快速开始中的 `$pet`，运行两项本机检查。

```powershell
npm.cmd start -- "$pet" --check
npm.cmd start -- "$pet" --verify-pet
```

第一条报告导入结果、片段数和缺失文件。第二条启动 Electron 窗口，成功解码一帧后退出。React 界面和多窗口行为需要在已集成的宿主内另测，建议覆盖双角色同时运行、拖动与接住、更新回退、重启和删除后不再自动添加。

## 常见问题

**启动时提示找不到视频怎么办？**

传入 `config.jsonc` 的文件路径，确认同级有 `webm` 文件夹，待机动作名与文件名相符。先运行 `--check`，再用 `--verify-pet` 排查实际解码问题。

**为什么改了配置里的尺寸，独立播放器看起来没变？**

播放器优先读取已保存的宽度。右键打开「大小」重新选择，位置和宽度记录在 `%APPDATA%\HermesPet\position.json`。

**为什么配置里写了多只宠物，却只出现一只？**

独立播放器只预览第一只。要同时运行多只、加载角色脚本或使用宿主对话，需要接入支持这些能力的桌面端。

## 参与开发与授权

欢迎提交可复现的问题和带回归测试的改进。请注明运行方式、Windows 版本和复现步骤，避免公开个人档案、临时查看器链接、密钥和未经授权的素材。

[贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [版本记录](CHANGELOG.md)

Hermes Pet 是独立维护的社区项目。透明桌宠的配置、运动和交互参考并改编自 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet/tree/v0.4.13)，桌面端集成使用了 [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) 的相关代码。感谢原作者与贡献者。

本项目新增代码采用 [Apache-2.0](LICENSE)。上游代码保留原 MIT 许可与署名，详见 [NOTICE](NOTICE) 和[第三方声明](THIRD_PARTY_NOTICES.md)。角色形象、视频、字体、音效等素材有各自的使用条件，发布角色包前请分别确认授权。
