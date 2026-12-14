# Hermes Pet

**Windows 透明视频桌宠，支持独立播放和 Hermes Desktop 源码集成。**

Hermes Pet plays transparent WebM characters on Windows. Run the local player with a role pack you own, or integrate the native window host and React components into a compatible Hermes Desktop build. This community project is independent of Nous Research and [dsh-pet](https://github.com/PC2005-cloud/dsh-pet).

## 选择使用方式

| 功能 | 独立播放器 | 已适配的 Hermes Desktop |
| --- | --- | --- |
| WebM 透明视频、拖动、右键切动作、调整大小、托盘召回 | 支持 | 支持 |
| 多角色、屏幕间抛掷、弹弓、气泡和互动投喂 | — | 由宿主集成 |
| 模型对话、工作状态、语音、快捷键和扩展 | 可选连接本地查看器 | 需要宿主服务和相应配置 |
| 运行环境 | Node.js 和 Electron | 复用宿主 Electron |

本仓库发布源码。独立播放器可直接从源码运行。完整集成需要修改宿主，原版 Hermes 的插件管理器还不能直接加载整套桌宠。无需在原版 Hermes 目录中覆盖文件。

## Windows 快速开始

准备 Git、Node.js 26 和 npm。使用你有权使用的本地角色包。下面的 PowerShell 命令在仓库根目录执行。

```powershell
git clone https://github.com/zlzhl1/hermes-pet.git
Set-Location hermes-pet
npm.cmd ci
npm.cmd start -- "D:\Pets\MyPet\config.jsonc"
```

第一次安装依赖需要下载 Electron。角色包需包含 `config.jsonc` 和同级的 `webm/` 目录，可使用兼容的 dsh-pet 角色配置。仓库不附带角色素材。也可从 [最小示例](examples/role/config.jsonc) 开始，在示例旁新建 `webm` 文件夹，放入自己的 `idle.webm`。建议使用 16:9 带透明通道的 VP9 WebM。

右键切换动作或大小。拖出屏幕后，单击托盘图标召回。右键托盘菜单退出。独立播放器读取配置中的第一只宠物，位置和大小保存在用户的应用数据目录。默认离线运行，不要求填写模型密钥。

## 开发与验证

```powershell
npm.cmd run verify
npm.cmd start -- "D:\Pets\MyPet\config.jsonc" --verify-pet
```

前一条会构建核心库、网页播放器和 Electron 窗口模块，检查类型并运行主进程与核心测试。后一条验证独立窗口能解码一帧，成功后退出。React 界面依赖宿主的组件和状态，需在适配后的 Hermes Desktop 内单独构建和验收。

- [宿主集成与目录说明](docs/integration.md)
- [参与开发](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [版本记录](CHANGELOG.md)

## 来源与授权

本项目参考并改编 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的透明视频桌宠行为，使用 [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) 的桌面端代码。感谢原作者和贡献者。

zlzhl1 的新增代码采用 [Apache-2.0](LICENSE)。上游代码保留原 MIT 许可和署名，见 [NOTICE](NOTICE) 与 [第三方声明](THIRD_PARTY_NOTICES.md)。软件授权不包含外部角色、动画、字体和音效。
