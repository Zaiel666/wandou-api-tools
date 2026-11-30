# 安装版（推荐）

[**下载 Windows 安装版**](https://github.com/Zaiel666/wandou-api-tools/releases/download/v2.0.36/wandou-ai-tools-setup-2.0.36.exe)

适合首次安装和升级。已有用户先保存并退出软件，安装时选择原程序目录。

# 免安装版

[**下载 Windows 免安装版 ZIP**](https://github.com/Zaiel666/wandou-api-tools/releases/download/v2.0.36/wandou-ai-tools-windows-x64.zip)

解压到新目录后运行“豌豆AI工具.exe”。旧版升级推荐上面的安装版。

## 本次更新

- 生成质量与内容复杂度并排显示，画板、SVG 和 GIF 的选项菜单统一样式。
- 修正 AI 润色按钮左下角的灰色装饰块，保留颜色变化。
- 分辨率菜单显示 1K、2K、4K；为 GPT Image 2.5/2.6 的 Sunburst、Flare 型号按官方尺寸约束发送高像素请求。4K 横图请求 3840×2160，竖图 2160×3840，方图 2880×2880；服务商实际返回尺寸以图片为准。
- 图片下载超时覆盖响应正文，避免收到响应头后长时间卡住；原图获取和尺寸处理失败会分别提示，重试尺寸处理不重新发送生图请求。

## 更新与校验

v2.0.34 及以上通过 desktop-safe-v1 安全通道检查更新；v2.0.33 及更早请使用安装版手动升级。本次保持旧 GitHub Latest 不变，避免旧更新器接收不兼容升级。

一般用户只需下载上面两种版本中的一种。下面的 SHA-256 校验文件、更新清单用于校验和自动更新；GitHub 自动生成的 Source code 为源码，通常无需下载。

安装包尚无发行者代码签名。本轮以隔离配置和合成图片检查，没有调用收费生图接口；不代表全部服务商或网络环境均已覆盖。
