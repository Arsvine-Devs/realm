# 故障排查

[返回文档索引](../INDEX.md)

本文按现象给出检查顺序和修复方向。先收集事实，再修改代码；不要把网络、环境或外部服务问题直接归因于应用。

## 通用检查

```bash
node --version
pnpm --version
git status --short
pnpm site:validate
pnpm archgate
pnpm typecheck
pnpm test
```

记录：

- 完整命令；
- 首个错误和 stack；
- route、locale、浏览器和 viewport；
- 是否 production、preview 或 local；
- 相关运行时能力是否已配置（不要打印凭据值）；
- 最近部署 build ID、content index 或 CAS manifest revision。

## 安装失败或 patch 未应用

现象：`pnpm install` 警告 patch 不匹配，或 Fiber clock 测试失败。

检查：

```bash
pnpm --version
pnpm vitest run tests/repo/react-three-fiber-timer-patch.test.ts
```

确认 `package.json` 精确锁定的 `@react-three/fiber` 版本与 `pnpm-workspace.yaml` 和 `patches/` 中的补丁文件名完全一致。不要用 caret 绕过失败。

依赖下载慢或失败时检查当前 shell 的 proxy 或 registry。只设置临时进程级代理，不提交代理配置。

## `pnpm dev` 无法启动

检查：

- Node 是否为 `26.x`；
- `PORT` 是否被占用；
- `.env.local` 是否有无效格式；
- 报错来自 Next compile 还是运行时网关传输配置（`ARS_RUNTIME_URL`）。

更换临时端口：

```powershell
$env:PORT=3001; pnpm dev
```

## 根路径进入错误语言

语言优先级：

```text
NEXT_LOCALE Cookie > Accept-Language > zh-CN
```

检查 `NEXT_LOCALE` Cookie 和 request `Accept-Language`。`GEO_COUNTRY` 不参与语言选择。访问 `/fr/...` 时 Proxy 会剥掉不支持的 locale-like segment，再加受支持 locale。

相关测试：

```bash
pnpm vitest run tests/repo/proxy.test.ts tests/app/i18n/config.test.ts
```

## Locale 切换后音乐或 HUD 被重置

检查全局 provider 是否仍在 `src/app/layout.tsx`，而不是 `[locale]/layout.tsx`；locale 控件是否调用 `switchLocale()`。

```bash
pnpm vitest run tests/app/locale-hot-switch.test.tsx
```

## 内部导航没有动画或停在遮罩层

检查：

- 是否直接调用了 `router.push()`；
- `navigateTo()` queue 是否被旧 animation callback 占用；
- source-based loading kind 是否被改成 target-based；
- transition cleanup 是否取消 WAAPI/GSAP/timer；
- wrapper inline opacity/clip-path 是否在完成后清理。

运行 navigation 测试，并分别复现 home -> content、content -> detail、detail -> detail、detail -> home。

## Hash 导航位置错误

确认：

- section ID 与 URL hash 一致；
- `LayoutAnchorsContext` 注册的是实际 scroll container；
- mobile section 有 `scroll-margin-top: var(--mobile-section-scroll-offset)`；
- 没有额外 JavaScript offset 与 CSS 重复补偿。

## 博客只显示 fallback 或语言不正确

检查 Content 返回的帖子元数据与变体：

- `availableLocales` 是否包含目标语言；
- `variants` key 是否一致；
- `originLocale` 是否为 `zh-CN`、`zh-TW` 或 `en`；
- 平台运行时网关的 `runtime.content` 槽位指向是否与当前环境一致。

UI locale 和 content-only locale 是两个概念；`ja`、`ru`、`fr` 不会切换 UI。

## 博客或推文没有外部内容

检查平台运行时网关 `ARS_RUNTIME_SOCKET`（或本地 `ARS_RUNTIME_URL`）是否在线，以及同环境 Content 服务的 `/health/ready`、`/v1/posts` 和 `/v1/tweets/months`。受保护文章由网关使用槽位独立身份向同环境 Auth 换票，不要在应用日志中输出 token。

开发推文压力模式：

```env
TWEETS_STRESS_TEST=1
```

生产环境禁止启用。

## Protected post 卡在 loading 或 auth

检查：

1. 平台运行时网关是否已为当前槽位提供 `ACCESS_GRANT_SECRET` 与 `totp` 能力。
2. 帖子元数据中的 `access.group` 是否已在平台 TOTP 分组登记。
3. `/api/grant-check`、`/api/protected-verify`、`/api/post-variant` 状态码。
4. 是否触发 `429` 和 `Retry-After`。
5. XState actor 是否被 article/locale change 正确取消。

不要把 fetch 移到 component effect，也不要加入 slug request-key ref。

## Protected 正文出现在页面源代码

这是安全事故。立即停止发布或下线相关索引入口，确认 page 初始 `mdxSource` 为 `null`，metadata 已清理，并运行：

```bash
pnpm vitest run tests/features/blog/blog-protected-rsc-contract.test.ts
```

检查 CDN/ISR cache 后再恢复入口。

## Asset API 返回 `502`

`502` 表示经 `runtime.catalog` 读取或校验逻辑清单失败，不等于空 Catalog。检查：

- 平台运行时网关套接字 `ARS_RUNTIME_SOCKET` 是否就绪；
- `runtime.catalog.pointer()` 返回的活动 `revision`；
- 私有章节对象 `catalog/{home,works,collections,links,static-assets}.json` 是否存在于当前逻辑清单；
- 章节中引用的每个 `objectKey` 是否均在 `runtime.catalog.entries()` 中登记为 `visibility: "public"`。

不要把失败转换成假 `200 []`，否则 UI 会把基础设施故障当成无内容。

## 图片、音频或 manifest 请求失败

检查 `cdn.arsvine.com/cas/<sha256>.<ext>` 与 `cdn.arsvine.com/media/shared/audio.json` 响应头。共享音频播放需要正确的 Range 和 CORS 响应。

## 新资产发布后页面仍旧

检查顺序：

1. `dist/cas-bundle/` 中的公开与私有 CAS 对象是否已全部同步到全局 CAS。
2. `webctl publish-manifest realm <env> <manifest.json>` 是否已原子切换 `manifests/realm/<env>.json` 的 `revision`。
3. 数据中的 `catalogKey` 是否与 `catalog/static-assets.json` 一致。

不要手动删除旧 CAS 对象，由平台 `webctl gc` 按 24 小时宽限期统一回收。

## 字体 CJK tofu 或 Firefox 不加载

生产环境由 `catalog/static-assets.json` 中的 `fontsCriticalCss` / `fontsExtendedCss` / `fontsFirstPaint` 提供全局 CAS 地址（`https://cdn.arsvine.com/cas/<sha256>.css` 与 `.woff2`），未配置 Catalog 时回退到 `sharedFontUrl(...)`。检查页面 `<link>` 实际引用的样式表响应头：

```bash
curl -I https://cdn.arsvine.com/cas/<critical-css-sha256>.css
```

常见原因：

- Content-Type 错误；
- 样式表中的 `@font-face` `url(...)` 未通过 `pnpm assets:build` 重写为绝对 CAS 地址或对应 `.woff2` 对象未同步到全局 CAS；
- 把 Latin-only `--font-display` 用于 CJK 或 accented text；
- 误认为 variable font 相同 URL 是重复文件并手工拆分。

## WebGL 不显示或频繁闪烁

先检查 `<html>` performance capability：

```js
document.documentElement.dataset.performanceTier;
document.documentElement.dataset.performanceReason;
```

再检查：reduced motion、Save-Data、runtime FPS、lazy import error、`webglcontextlost`、canvas 是否因 transition 反复 unmount。

不要直接删除 performance gate。

## CustomCursor label 卡住

检查 route、scroll、blur、visibility、registered target leave 和 DOM unmount 是否统一调用 reset helper。不要直接写内部 ref。

如果 cursor 静止 CPU 仍高，检查 at-rest rAF 是否能停止，以及 hover 状态是否永久为 true。

## 音乐播放器切歌不播放

点击 track 必须设置明确 play intent，由 `audio.load()` -> `audio.play()` 消费。不要加"只有当前已播放才 autoplay"的 guard。

移动端首次进入不应自动打开播放器；desktop delay 与 mobile guard 要同时保留。

## 生产构建异常

检查 `pnpm build` 输出。需要完整重建时，清理此前失败生成的 `.next` 目录后再构建。

## `pnpm env:sync` 后配置缺失

同步脚本只保留环境契约登记的键。若某个配置消失，先检查它是否为：

- 仍由当前源码或脚本消费的变量；
- 拼写正确且已加入 `config/env-contracts.json`；
- 应登记为 source-only 的本地发布或测试输入。

通过 `pnpm envctl register ...` 登记新变量后再次运行 `pnpm env:sync`，并检查 Git diff。

## 升级为回归说明的条件

如果问题满足以下条件，应补充 [`AI GOTCHAS`](../ai/GOTCHAS.md)：

- 曾真实发生；
- 表面修复容易重新引入；
- 需要保留特定实现或测试；
- 仅靠通用最佳实践无法推导。

## 相关文档

- [`MAINTAINER.md`](./MAINTAINER.md)
- [`OPERATIONS.md`](./OPERATIONS.md)
- [`AI GOTCHAS`](../ai/GOTCHAS.md)
