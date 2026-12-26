# 全系统地图

[返回文档组](./README.md)

公开请求经 Cloudflare Tunnel 到 VPS 的 Caddy。Realm 以插件形式运行 Next.js standalone，Ripple 由 Caddy 提供静态文件。不可变公开图片、字体与重写后的字体样式表统一经平台全局 CAS（`cdn.arsvine.com/cas/*`）分发，跨站共享音频与字体回退目录位于 `cdn.arsvine.com/media/shared/*`。

Console 通过 Auth 登录并经同源 BFF 调用 API。API 事务写入 Core PostgreSQL。Content 用独立数据库账号读取已发布视图。Realm 在运行时不持有独立服务令牌，也不挂载宿主机媒体盘，文章、短帖、附件流、TOTP、限流、遥测及私有 Catalog 均经 `@arsvine/sdk/runtime` 通过平台运行时网关代理获取；保护正文与私有附件在 Realm 校验访问凭证后由网关代为向 Content 鉴权读取。作品、经历与 Catalog 展示在 Content 失联时独立运行。

服务地址和身份契约由 `@arsvine/sdk` 管理。部署、域名路由和故障边界见 [Web 平台运维](https://github.com/Arsvine-Devs/platform/blob/main/ops/WEB.md)。Realm 的运行方式与媒体边界见 [运行与部署](../human/OPERATIONS.md) 和 [媒体与 Catalog](../human/ASSETS.md)。
