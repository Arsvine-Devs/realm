# 媒体与 Catalog

[返回文档索引](../INDEX.md)

平台通过全局内容寻址存储（CAS）在 `https://cdn.arsvine.com/cas/<sha256>.<ext>` 提供不可变公开图片与媒体资源，并在 `https://cdn.arsvine.com/media/shared/` 提供跨站共享音频清单（`audio.json`）与共享字体资产。播放器经 `@arsvine/sdk/media` 的 `audioCatalogUrl()` 与 `parseAudioCatalog()` 读取共享音频目录，按 Realm 播放顺序筛选曲目。

| 逻辑路径                                                    | 可见性    | 内容                                         |
| ----------------------------------------------------------- | --------- | -------------------------------------------- |
| `realm/images/...`                                          | `public`  | 按内容哈希命名的公开图片，经 `casUrl()` 解析 |
| `shared/fonts/realm-fonts-{critical,extended}.<hash>.css`   | `public`  | 首屏与延迟加载的字体样式表                   |
| `catalog/{home,works,collections,links,static-assets}.json` | `private` | 含源文件元数据的私有 Catalog 章节            |

Realm 在运行时零 `node:fs`、零宿主机媒体盘挂载。每次请求经 `@arsvine/sdk/runtime` 的 `runtime.catalog.pointer()` 观察当前逻辑清单的 `revision`，在进程内缓存该 `revision` 对应的私有章节（`runtime.catalog.readPrivate`）与公开条目映射（`runtime.catalog.entries`），并将公开媒体键解析为 `https://cdn.arsvine.com/cas/<sha256>.<ext>`。文章附件的交付路径见[文章与短帖](./CONTENT_AND_MDX.md#markdown-与附件)。

## 生成 CAS 上传包与发布

媒体源工作区包含 `public-root/realm/images/`、`public-root/shared/fonts/` 和 `_meta/realm/`（含 `home.json`、`works.json`、`collections.json`、`links.json` 及可选 `static-asset-sources.json`）。元数据引用源文件，构建脚本生成不含 `version` 字段的逻辑清单与去重对象目录：

```sh
node scripts/fetch-google-fonts.mjs
pnpm assets:build --workspace /path/to/media-workspace --env production
```

构建产物位于 `dist/cas-bundle/`：

- `dist/cas-bundle/objects/public/<ab>/<sha256>`：所有公开图片与字体对象；
- `dist/cas-bundle/objects/private/<ab>/<sha256>`：5 个私有 Catalog 章节 JSON；
- `dist/cas-bundle/manifest.json`：符合 `@arsvine/sdk/media` `LogicalManifest` 契约的清单（`scope: "realm"`、`env`、`revision`、`entries`，不含 `version` 字段）。

Realm 不再保留直接写入宿主机目录的本地发布脚本。同步对象至宿主机全局 CAS 后，由获得授权的平台运维命令原子切换逻辑清单：

```sh
webctl publish-manifest realm production /path/to/dist/cas-bundle/manifest.json
```

发布完成后验证 `/api/health/ready`、页面生成的 `https://cdn.arsvine.com/cas/<sha256>.<ext>` 地址以及共享音频 Range 请求。
