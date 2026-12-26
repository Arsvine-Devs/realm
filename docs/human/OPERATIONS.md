# Realm 运行与部署

[返回文档索引](../INDEX.md)

Realm 使用 Node 26、仓库锁定的 pnpm 和 Next.js App Router，并以 `site.yaml` 插件契约接入 Arsvine Platform。在开发环境运行 `pnpm dev`。使用 `pnpm build` 生成生产产物，`pnpm start` 在本地组装并启动同一份 standalone 产物；平台发布包通过 `arsvine-site pack` 按 `build.preset: next` 打包。

## 平台插件运行边界

生产产物由 `.next/standalone/`、`.next/static/` 和 `public/` 组成。平台按 `site.yaml` 分配只读运行槽位，并注入运行时网关套接字 `ARS_RUNTIME_SOCKET` 与状态目录 `ARS_STATE_DIR`。

Realm 在运行时不直连 PostgreSQL、不直连 Valkey、不直接挂载宿主机媒体目录，也不持有 OAuth2 客户端密钥。所有服务端能力统一经 `@arsvine/sdk/runtime` 走 UDS 调用平台运行时网关：

- 公开与受保护博客文章、短帖及附件流经 `runtime.content.*` 获取，由网关完成鉴权换票与 Range 透传。
- 限流、TOTP 校验与应用签名密钥 `ACCESS_GRANT_SECRET` 分别经 `runtime.rateLimit.check`、`runtime.totp.verify` 和 `runtime.secrets.get` 完成。
- 访客统计经 `/_a/mark.svg` 平台表层载体在边缘与网关侧统一计数，`GET /api/visitor-stats` 只读 `runtime.telemetry.summary()`。
- 私有 Catalog 章节与公开媒体清单经 `runtime.catalog.{pointer,entries,readPrivate}` 读取，公开图片解析为 `https://cdn.arsvine.com/cas/<sha256>.<ext>` 不可变地址，共享音频与共享字体通过 `@arsvine/sdk/media` 从 `cdn.arsvine.com` 解析。

本地或运维环境配置项见 [环境变量配置](CONFIGURATION.md) 与 [.env.example](../../.env.example)。

## 生产切换前准备 SOP

将生产流量切换至平台插件版 Realm 之前，按以下固定顺序完成历史访客基线迁移、全局 CAS 清单发布与旧数据库下线：

1. 在旧独立 Realm PostgreSQL 数据库中查询历史累计访客基线：

```sql
SELECT total_visitors FROM arsvine_visitor_totals WHERE id = TRUE;
```

2. 将查询得到的整数 `<count>` 一次性导入平台遥测基线：

```bash
webctl import-visitor-baseline realm production <count>
```

3. 在媒体工作区运行 `pnpm assets:build` 生成不含 `version` 字段的 CAS 上传包 `dist/cas-bundle/`，同步对象后通过平台命令发布 Realm 逻辑清单：

```bash
webctl publish-manifest realm production /path/to/dist/cas-bundle/manifest.json
```

4. 通过平台发布流程部署 Realm 插件发布包，并在切换后核验 `/api/health/ready`、`GET /api/visitor-stats`、受保护文章解锁、附件 Range 流与 CAS 图片加载。
5. 确认基线数值与站点功能全部正常后，下线并销毁独立的 Realm PostgreSQL 数据库。

## 发布与探针

- `GET /api/health/live` 表示应用进程可访问。
- `GET /api/health/ready` 通过 `runtime.catalog` 校验当前逻辑清单指针、条目清单以及全部 5 个私有 Catalog 章节。
- 文章和短帖读取已提交的发布状态。受保护正文需要有效 TOTP 授权，正文响应保持 `private, no-store`。

上线前确认三种语言路由、公开博客 HTML、保护正文的未授权响应、RSS、内容写入后的公开可见性、CAS 媒体文件与访客统计。媒体构建与发布细节见 [媒体与 Catalog](ASSETS.md)。
