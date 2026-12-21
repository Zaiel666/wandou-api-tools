# 豌豆工作站 3.0.0

**从 2.0 升级请保留旧版，选择全新的空文件夹。即使旧客户端提示“覆盖原目录”，也请勿覆盖或卸载旧版。**

## Windows 64 位下载

- [安装版 · 双击运行安装程序](https://github.com/Zaiel666/wandou-api-tools/releases/download/v3.0.0/wandou-studio-setup-3.0.0.exe)
- [免安装版 · 完整解压到空文件夹](https://github.com/Zaiel666/wandou-api-tools/releases/download/v3.0.0/wandou-ai-tools-windows-x64.zip)，运行“豌豆工作站.exe”。

安装包未做 Windows 代码签名。可用下方同名 .sha256 文件核对下载内容。

## 保留旧项目

1. 在 2.0 保存项目、备份数据。需要带到 3.0 的画布，在旧版点“导出项目”，记下文件位置。
2. 退出旧版，独立安装 3.0。两版使用各自的项目目录，不会自动搬迁旧库。
3. 打开 3.0 节点画布，点“导入项目”，选择导出的 .wandou-project.json。检查原图、连线及提示词，保存后重开确认。外部引用的素材和旧目录请保留。
4. 需要回到旧版时，从原安装目录启动 2.0。新版内的修改不会自动回写旧版。

## 本版变化

- 新建 AI 绘图节点默认选择 Nano Banana 3，保留导入项目已有的模型选择。实际生成取决于所选渠道与权限。
- 收窄绘图节点和左右留白，模型选择栏只显示名称。画布、桌面和任务栏使用新版图标。
- 会员生图、账单和开放接口已接入。支持的 2.0 客户端通过“更新说明”打开下载页，跨大版本不自动覆盖安装。

## 桌面端源码

本标签包含 Windows 客户端源码、静态资源和安装器源码。desktop-client 对应 Electron 的 resources/app.asar 内容，resources/app 和 resources/director 保持相对路径。运行请使用上方完整客户端，GitHub 自动生成的源码压缩包不含 Electron 运行时、线上服务配置和账号数据。
