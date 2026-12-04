# 豌豆 AI 账户服务

本目录包含邮箱验证、账户资料、会话管理、模型目录、管理员人工入账、会员生图与消费记录的网页、Worker 和数据库迁移。Windows 客户端可从会员中心打开已部署的网页。

## 本地测试

使用 Node.js 24 运行以下命令。测试使用隔离 SQLite、测试邮箱和合成图片。

```sh
node --test cloudflare/tests/registration.test.mjs cloudflare/tests/member-billing.test.mjs
node netlify/gateway-check.mjs
```

## 部署自己的环境

1. 在 Cloudflare 准备 D1 和队列。复制 `cloudflare/wrangler.example.json` 为 `cloudflare/wrangler.json`，替换示例资源名、数据库 ID、网站地址和邮箱。通过 Wrangler 对自己的数据库执行 `d1 migrations apply`，再部署 Worker。
2. 使用 Worker Secrets 配置 `PASSWORD_PEPPER`、`OTP_SECRET`、`QQ_MAIL_AUTH_CODE`、`GATEWAY_SECRET` 和 `MEMBER_WALLET_WRAP_KEY`。加密密钥使用 32 字节安全随机值的十六进制表示，并独立保管。更换加密密钥时，原有密文需要重新配置。
3. 将 `netlify` 作为代理站点的项目目录，设置 `PUBLIC_SITE_URL`、`ACCOUNTS_WORKER_ORIGIN` 和与 Worker 相同的 `GATEWAY_SECRET`。两个地址使用完整 HTTPS 源地址，结尾省略斜线。配置咨询入口时，将经授权的二维码图片放到 `cloudflare/public/assets/wechat-recharge-consultation.png`。
4. 在 `/admin` 用配置的邮箱完成管理员验证。启用会员生图时，先确认渠道适用的模型和费用，再将 `MEMBER_WALLET_ENABLED` 设为 `1`。从管理员后台加密保存专用 ZayAPI 密钥，单独提交一张 1K 测试图验证。验证通过后，填写每张算力和每日上限，并开启账户生图与人工入账。

自动在线收款暂缓。人工入账按确认后的交易号记录，任务成功扣除预留算力，失败释放预留算力。通过网页生成的原图保留 7 天。
