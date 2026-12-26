# 安全与受保护内容

[返回文档索引](../INDEX.md)

本文说明受保护文章、TOTP、签名 Cookie、访客统计、限流、可信代理、平台运行时网关、外链和内部重定向的安全边界。

## 威胁模型

需要防止：

- protected MDX 在授权前进入 HTML、RSC 或静态数据；
- 伪造或过期访问 Cookie；
- TOTP 暴力尝试；
- 通过转发头绕过限流；
- `javascript:` / `data:` 外链 XSS；
- 未验证 slug 或 locale 进入内部导航；
- 自动化请求污染访客统计。

## Protected post 流程

```mermaid
sequenceDiagram
  participant B as Browser
  participant P as App Router page
  participant G as grant-check
  participant V as protected-verify
  participant C as Signed Cookie
  participant R as post-variant

  B->>P: GET /locale/blog/slug
  P-->>B: Sanitized metadata, mdxSource=null
  B->>G: GET group
  alt Valid grant
    G-->>B: granted=true
  else No grant
    G-->>B: granted=false
    B->>V: POST group + TOTP + next
    V->>C: Set HttpOnly signed cookie
    V-->>B: safe redirectTo
  end
  B->>R: GET slug + content locale
  R->>C: Verify group, expiry and HMAC
  R-->>B: Serialized MDX or 403
```

核心不变量：protected body 在授权前不存在于页面静态输出中。

## TOTP 与签名密钥托管

`site.yaml` 声明 `resources.totp: true` 与 `secrets: ACCESS_GRANT_SECRET`：

- Realm 不在环境变量或本地文件中保存 TOTP 密钥；`/api/protected-verify` 通过 `runtime.totp.verify(group, code)` 交由平台运行时网关完成校验。
- 访问 Cookie 签名密钥 `ACCESS_GRANT_SECRET` 通过 `runtime.secrets.get('ACCESS_GRANT_SECRET')` 按需获取，严禁写入内容仓库、客户端变量、日志或文档示例。
- 网关故障或密钥不可用时严格 fail-closed 返回 `503`，不签发 Cookie。

## 访问 Cookie

Cookie 名为 `arsvine_post_access`，payload 包含 group、expiry 和 HMAC signature。默认 TTL 为 1 小时。

属性：

```text
Path=/
HttpOnly
SameSite=Lax
Max-Age=3600
Secure              仅 production
```

服务端使用 `timingSafeEqual` 校验签名，并同时验证 group 与 expiry。Cookie 是访问 grant，不包含文章正文。

## XState 取消语义

grant check 和 variant load 必须保留在 `blogPostState.ts` 的 invoked actor 中。离开 `authChecking` 或 `loadingVariant` 时，XState 通过 `AbortSignal` 取消旧请求。

`ARTICLE_CHANGED` 必须：

- `reenter: true`；
- 完整替换 article context；
- 重置错误；
- 重新计算 `authState`；
- 恢复新文章的 `displayedContentLocale`。

不要加入按 slug/locale request key 的去重 ref。首次 effect 可以通过完整 memoized input identity 跳过，但后续真实输入变化必须进入 actor cancellation 流程。

## 限流

`/api/protected-verify` 按客户端地址和文章分组计数，每组每分钟最多验证 5 次；`/api/hitokoto` 与 `/api/visitor-stats` 按客户端地址限流。

限流统一调用 `runtime.rateLimit.check(bucket, limit, windowMs)`，由平台运行时网关在 Valkey 中原子执行并按槽位隔离键前缀。仅当本地开发未配置运行时网关抛出 `NotProvisionedError` 时退回进程内滑动窗口计数；网关返回运行时故障时 fail-closed 返回 `503`。

## 访客统计

访客计数统一由同域平台表层载体 `/_a/mark.svg` 与网关遥测完成。Realm 不直接连接 PostgreSQL，不写入任何访客 Cookie，`GET /api/visitor-stats` 仅通过 `runtime.telemetry.summary()` 读取叠加历史基线后的统计结果并返回 `private, no-store`。

本地开发未配置平台运行时网关时返回禁用态，不阻断页面展示；运行时网关异常时返回 `503`，不伪造生产计数。

## 客户端地址与可信代理

- 平台受管运行时：检测到 `ARS_RUNTIME_SOCKET`、`ARS_RUNTIME_URL` 或 `ARS_STATE_DIR` 时，通过 `@arsvine/sdk/runtime` 的 `readRequestContext()` 读取受控反代覆写的 `X-Ars-Edge`、`X-Forwarded-For` 与 `X-Real-IP`。
- 非受管环境：未检测到平台运行时环境变量时忽略来访者携带的转发头，限流键退回 `unknown`，防止调用方伪造 IP 绕过限流。

## 受保护内容代理

生产 Realm 不向浏览器暴露 Content service token，也不在应用进程内直接持有 Auth 客户端密钥。服务端校验访客签名 Cookie 后，通过 `runtime.content.getVariant` 与 `runtime.content.streamAsset` 经 UDS 由平台运行时网关以槽位独立身份向同环境 Content 服务代理读取。

## 外链与 MDX 链接

作品外链通过 `new URL()` 解析，只允许指定 protocol，并按解析后的 hostname 区分 GitHub/Bilibili variant。不要使用 `includes('github.com')`。

MDX 链接使用专用规则：允许安全绝对 URL、`mailto:`、relative path 和 fragment；危险或协议相对输入降级为纯文本。

## 内部导航与 redirect

- Blog slug 只允许单个安全 segment。
- locale 必须来自合约 allowlist。
- 不安全的相邻文章目标退回 `/${locale}/content#blog`。
- `protected-verify` 的 `next` 必须通过 `normalizeNextPath()`，拒绝外部和 protocol-relative redirect。

## 安全验证清单

1. 未授权访问 protected page 时 HTML/RSC 不含 body。
2. 未授权 `/api/post-variant` 返回 `403`。
3. 错误 TOTP 触发结构化错误与限流。
4. 正确 TOTP 设置 HttpOnly Cookie，随后正文可加载。
5. 过期、错误 group 或篡改 Cookie 无效。
6. Content proxy、external redirect 和 dangerous link 均按边界验证。
7. 生产 Cookie 包含 `Secure`。

相关测试集中在：

```text
tests/features/blog/
tests/shared/content-api.test.ts
tests/shared/lib/safe-external-href.test.ts
tests/features/blog/mdx-href.test.ts
```

## 相关文档

- [`CONTENT_AND_MDX.md`](./CONTENT_AND_MDX.md)
- [`API-REF.md`](../ai/API-REF.md)
- [`AI GOTCHAS`](../ai/GOTCHAS.md)
