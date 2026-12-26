# 媒体与 Catalog

[返回文档索引](../INDEX.md)

平台通过全局内容寻址存储（CAS）在 `https://cdn.arsvine.com/cas/<sha256>.<ext>` 提供不可变公开图片、字体文件与重写后的字体样式表，并在 `https://cdn.arsvine.com/media/shared/` 提供跨站共享音频清单（`audio.json`）及未配置 Catalog 时的共享字体回退路径。播放器经 `@arsvine/sdk/media` 的 `audioCatalogUrl()` 与 `parseAudioCatalog()` 读取共享音频目录，按 Realm 播放顺序筛选曲目。

| 逻辑路径                                                    | 可见性    | 内容                                                         |
| ----------------------------------------------------------- | --------- | ------------------------------------------------------------ |
| `realm/images/...`                                          | `public`  | 按内容哈希命名的公开图片，经 `casUrl()` 解析                 |
| `shared/fonts/**/*.woff2`（及受支持字体二进制）             | `public`  | 字体二进制文件，经 `casUrl()` 映射为不可变全局 CAS URL       |
| `shared/fonts/realm-fonts-{critical,extended}.<hash>.css`   | `public`  | 将相对 `url(...)` 重写为绝对 CAS 字体 URL 后的首屏与延迟 CSS |
| `catalog/{home,works,collections,links,static-assets}.json` | `private` | 含源文件元数据的私有 Catalog 章节                            |

Realm 在运行时零 `node:fs`、零宿主机媒体盘挂载。每次请求经 `@arsvine/sdk/runtime` 的 `runtime.catalog.pointer()` 观察当前逻辑清单的 `revision`，在进程内缓存该 `revision` 对应的私有章节（`runtime.catalog.readPrivate`）与公开条目映射（`runtime.catalog.entries`），并将公开媒体键解析为 `https://cdn.arsvine.com/cas/<sha256>.<ext>`。

根布局 `src/app/layout.tsx` 经 `getStaticCatalogAssets()` 与 `resolveSiteFontUrls()` 从 `catalog/static-assets.json` 读取 `fontsCriticalCss`、`fontsExtendedCss` 和 `fontsFirstPaint` 对应的全局 CAS 不可变地址；在本地开发或静态 `next build` 未配置运行时网关时自动回退到 `siteConfig.fonts` 中的 `sharedFontUrl(...)` 默认地址。文章附件的交付路径见[文章与短帖](./CONTENT_AND_MDX.md#markdown-与附件)。

## 生成 CAS 上传包与发布

媒体源工作区包含 `public-root/realm/images/`、`public-root/shared/fonts/` 和 `_meta/realm/`（含必填的 `home.json`、`works.json`、`collections.json`、`links.json` 与 `static-asset-sources.json`）。元数据引用源文件，构建脚本生成不含 `version` 字段的逻辑清单与去重对象目录：

```sh
node scripts/fetch-google-fonts.mjs
pnpm assets:build --workspace /path/to/media-workspace --env production
```

字体构建与安全校验规则：

- 构建器先对 `public-root/shared/fonts/` 中受允许的字体文件（`.woff2`、`.woff`、`.ttf`、`.otf`）计算哈希并写入公开 CAS；
- 随后拆分 `shared/fonts/google-fonts.css`，将全部相对 `url(...)` 重写为对应的不可变 `https://cdn.arsvine.com/cas/<sha256>.<ext>` 地址后再计算样式表哈希并写入公开 CAS，同时把 `fontsCriticalCss`、`fontsExtendedCss`、`fontsFirstPaint` 写入 `catalog/static-assets.json`；
- 遍历时自动跳过点文件（如 `.gitignore`、`.DS_Store`）、`shared/fonts/manifest.json` 及既有 `shared/fonts/realm-fonts-*.css`，确保重复构建幂等；
- `shared/fonts/` 下的非受支持文件、样式表中缺失或越界的 `url(...)` 引用、缺失的 `_meta/realm/static-asset-sources.json` 以及任何重复 `logicalPath` 均会立即终止构建。

构建产物位于 `dist/cas-bundle/`：

- `dist/cas-bundle/objects/public/<ab>/<sha256>`：所有公开图片、字体二进制与重写后的字体样式表；
- `dist/cas-bundle/objects/private/<ab>/<sha256>`：5 个私有 Catalog 章节 JSON；
- `dist/cas-bundle/manifest.json`：符合 `@arsvine/sdk/media` `LogicalManifest` 契约的清单（`scope: "realm"`、`env`、`revision`、`entries`，不含 `version` 字段）。

Realm 不再保留直接写入宿主机目录的本地发布脚本。同步对象至宿主机全局 CAS 后，由获得授权的平台运维命令原子切换逻辑清单：

```sh
webctl publish-manifest realm production /path/to/dist/cas-bundle/manifest.json
```

发布完成后验证 `/api/health/ready`、页面生成的 `https://cdn.arsvine.com/cas/<sha256>.<ext>` 媒体与字体样式表地址以及共享音频 Range 请求。
