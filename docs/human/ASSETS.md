# 媒体与 Catalog

[返回文档索引](../INDEX.md)

平台在 `cdn.arsvine.com/media/` 提供正式站的公开字体、图片和音频。预览的图片和字体使用各自的公开媒体入口。播放器读取平台发布的共享清单 `https://cdn.arsvine.com/media/shared/audio.json`，按 Realm 的播放顺序选择曲目，播放时浏览器直接向 CDN 请求音频。

| 路径                                       | 内容                              |
| ------------------------------------------ | --------------------------------- |
| `media/public/realm/images/`               | 按内容哈希命名的图片              |
| `media/public/shared/fonts/`               | WOFF2、首屏与延迟加载的哈希样式表 |
| `media/private/realm/catalog/current.json` | 当前版本指针                      |
| `media/private/realm/catalog/versions/`    | 含源文件元数据的私有版本目录      |

Realm 在处理请求时读取版本指针，在进程内复用当前版本的 Catalog。页面使用公开媒体源解析 `objectKey`。图片在发布时生成并由浏览器直接读取。文章附件的交付路径见[文章与短帖](./CONTENT_AND_MDX.md#markdown-与附件)。

## 生成和发布

媒体源工作区包含 `public-root/realm/images/`、`public-root/shared/fonts/` 和 `_meta/realm/`。元数据引用源文件，构建将引用转换成文件键和尺寸。把字体生成脚本输出的 `google-fonts.css` 与字体家族目录放进 `public-root/shared/fonts/`。构建输出带哈希的 Dosis 首屏样式表和延迟加载的扩展样式表。发布前用生成清单中的文件名核对 Realm 的字体配置。

```sh
node scripts/fetch-google-fonts.mjs
pnpm assets:build --workspace /path/to/media-workspace
pnpm assets:publish /path/to/local-media-slot
```

生成程序写入 `dist/media/` 和版本清单。发布先校验并写入公开媒体和私有 Catalog，再原子替换私有指针。已存在的版本文件必须与发布候选的字节一致。Realm 的下一次请求会读取切换后的版本。

在本地目录演练，再通过授权的运维流程发布。验证图片、字体和音频范围请求，核对页面生成的 CDN 地址。
