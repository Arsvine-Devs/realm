# 环境变量配置

[返回文档索引](../INDEX.md) | [运行与部署](OPERATIONS.md)

生产运行时能力由 Arsvine Platform 根据 [site.yaml](../../site.yaml) 自动配置，业务站不再手工填写数据库、Valkey、OAuth2 凭据、TOTP 配置或宿主机媒体路径。应用侧可配置项登记在 [环境契约](../../config/env-contracts.json) 与 [.env.example](../../.env.example)。

## 平台自动注入变量

| 用途           | 变量                                    | 说明                                               |
| -------------- | --------------------------------------- | -------------------------------------------------- |
| 运行时网关传输 | `ARS_RUNTIME_SOCKET`、`ARS_RUNTIME_URL` | 生产为 UDS 套接字，本地网关调试为本机 loopback URL |
| 站点状态与拓扑 | `ARS_STATE_DIR`、`ARS_WEB_ORIGINS`      | 平台分配的站点状态目录与已注册站点公开 origin 映射 |

当 `ARS_RUNTIME_SOCKET`、`ARS_RUNTIME_URL` 或 `ARS_STATE_DIR` 存在时，Realm 自动信任平台反代写入的 `X-Ars-Edge`、`X-Forwarded-For` 与 `X-Real-IP` 请求头；未注入平台运行时环境时默认不信任转发头。

## 应用登记变量

| 用途         | 变量                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| 本地监听端口 | `PORT`                                                                                                         |
| CSP 诊断模式 | `REALM_CSP_SCRIPT_REPORT_ONLY`                                                                                 |
| 短帖压测开关 | `TWEETS_STRESS_TEST`、`TWEETS_STRESS_YEARS`、`TWEETS_STRESS_MONTHS_PER_YEAR`、`TWEETS_STRESS_TWEETS_PER_MONTH` |
| 产物体积分析 | `ANALYZE`                                                                                                      |

固定核心服务地址（Auth、Content、CDN、Console、API、Status）由 `@arsvine/sdk/topology` 与 [站点契约](../../config/site-config.mjs) 统一拥有。应用密钥 `ACCESS_GRANT_SECRET`、TOTP 分组、限流、遥测基线及私有 Catalog 均由平台运行时网关托管。

使用 `pnpm envctl query --key PORT` 查看登记字段说明。新增应用环境变量时更新契约及示例，再运行 `pnpm env:check`。

## 切换前配置核对

生产切换前须先执行历史访客基线导入与 CAS 逻辑清单发布：

1. 查询旧独立库：`SELECT total_visitors FROM arsvine_visitor_totals WHERE id = TRUE;`
2. 导入平台基线：`webctl import-visitor-baseline realm production <count>`
3. 发布 Realm CAS 清单：`webctl publish-manifest realm production /path/to/dist/cas-bundle/manifest.json`
4. 部署 Realm 插件版本并下线独立 Realm PostgreSQL 数据库。
