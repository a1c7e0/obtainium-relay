# obtainium-relay

通用的 **Obtainium 更新源中继与国内下载加速服务**。

它解决两个核心问题：
1. **复杂发版仓库的 Obtainium 适配**：像 `ente-io/ente` 这样的 Monorepo，所有产品（Photos、Auth、Desktop、Server）共用同一个 Releases 列表，tag 形如 `photos-v1.x.y`、`auth-v4.x.y`，Obtainium 默认的 GitHub 源容易抓错版本。`obtainium-relay` 为每个 App 维护独立配置文件，并生成极简、稳定的 `feed.html` 和标准 `obtainium.json` / 一键导入链接。
2. **国内网络下载加速**：支持两种可按全局或单 App 切换的加速方式：
   - **GitHub Proxy URL 重组（`proxy`）**：利用现有代理前缀/模板实时改写下载地址，零存储成本。
   - **S3 兼容对象存储镜像 + 自动清理（`mirror`）**：自动把最新 APK 拉取上传至 Cloudflare R2 / MinIO / 阿里云 OSS / AWS S3，并按 `retention.maxFiles`（`>= N`）自动清理历史旧包，保护存储配额。

---

## 工作原理

```text
apps/*.yaml + config/site.yaml
        │
        ▼
  Source Resolver (GitHub Releases / Custom Adapter)
        │
        ▼
  Delivery Engine
    ├── proxy  ──▶ 使用模板重组 APK URL (如 https://gh-proxy.com/{url})
    └── mirror ──▶ HeadObject 检查去重 -> 上传至 S3/R2 -> 按 maxFiles 自动清理旧文件
        │
        ▼
  Static Site Generator (dist/)
    ├── index.html                    # 导航页与一键导入入口
    ├── obtainium-all.json            # 全量 Obtainium 批量导出配置
    ├── catalog.json                  # 结构化目录 JSON
    └── apps/<slug>/
        ├── feed.html                 # 供 Obtainium HTML Source 抓取的极简更新页
        ├── obtainium.json            # 单 App 的 Obtainium 导入配置
        ├── metadata.json             # 解析后的版本与资源元数据
        └── index.html                # 单 App 详情页（含一键导入按钮）
```

> **关于 Obtainium 的机制**：Obtainium 支持将任意极简网页作为 **HTML Source**，并通过内置的 JSON 配置（`obtainium.json`、`obtainium://app/...` 或 `obtainium-all.json`）批量导入规则。你的朋友只需要点击一次导入链接，之后 Obtainium 就会定时请求你的 `feed.html`，并通过你的镜像或 Proxy 下载 APK。

---

## 目录结构

```text
obtainium-relay/
├── config/site.yaml            # 全局站点、Proxy 模板、S3 存储与清理策略配置
├── apps/                       # 放置当前启用的 App YAML 配置（一 App 一文件）
├── examples/apps/              # 示例配置（ente-photos / ente-auth / obtainium）
├── adapters/                   # 极端复杂仓库的自定义 TS Adapter
│   └── example-custom.ts
├── schemas/                    # JSON Schema（供编辑器与 LLM 校验）
├── src/                        # 核心通用引擎（配置、源解析、加速、生成、CLI）
├── tests/                      # Vitest 单元测试
├── wrangler.toml               # Cloudflare Workers Static Assets 部署配置
├── .github/workflows/sync.yml  # GitHub Actions 定时同步 + 部署
├── AGENTS.md                   # 面向 AI Agent 的配置与部署指南
└── ADAPTER_GUIDE.md            # 面向 LLM 的新仓库接入规范
```

---

## 快速开始（模板用法）

建议直接点击 GitHub 上的 **Use this template** 创建你自己的实例仓库，然后：

### 1. 启用要追踪的 App

从 `examples/apps/` 复制你需要的配置到 `apps/`（或按 [ADAPTER_GUIDE.md](./ADAPTER_GUIDE.md) 新建）：

```bash
cp examples/apps/ente-photos.yaml apps/
cp examples/apps/ente-auth.yaml apps/
```

### 2. 安装依赖与校验配置

```bash
npm install
npm run validate
```

### 2. 配置环境

复制 `.env.example` 为 `.env`（或直接在 GitHub Actions Secrets / Variables 中配置）：

- `SITE_BASE_URL`：静态站点托管后的公网根路径，例如 `https://yourname.github.io/obtainium-relay` 或自定义域名 `https://apps.example.com`。
- `GITHUB_TOKEN`（可选）：提高 GitHub API 限额。
- 如果使用 `mirror` 模式，还需要配置：`S3_BUCKET`、`S3_ENDPOINT`、`S3_REGION`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`、`S3_PUBLIC_BASE_URL`。

### 3. 本地试运行（Dry Run）与同步

```bash
# 仅测试解析与构建静态页，不上传/删除 S3 文件
npm run sync -- --dry-run

# 只同步某一个 App
npm run sync -- --app ente-photos --dry-run

# 正式同步（含 S3 上传与旧文件清理）
npm run sync
```

生成结果位于 `dist/` 目录，可部署到 **GitHub Pages**、**Cloudflare Workers Static Assets / Pages**、对象存储静态托管或自建 Nginx。

使用已登录的 Cloudflare Wrangler 一键部署到自定义域名（配置见 `wrangler.toml`）：

```bash
npx wrangler deploy
```

---

## 给朋友使用的方法

站点上线后，直接把站点首页 URL 发给朋友：
1. 手机先安装 [Obtainium](https://github.com/ImranR98/Obtainium)（也可以在你的站点里直接下载加速版 Obtainium APK）。
2. 在你的页面点击对应 App 的 **Add to Obtainium** 按钮（或下载 `obtainium-all.json` 在 Obtainium 内导入）。
3. 导入完成后，Obtainium 会自动通过你的 `feed.html` 检查新版并走加速链路下载安装。

---

## 让 LLM 接入更多仓库

直接把 [ADAPTER_GUIDE.md](./ADAPTER_GUIDE.md) 提供给 LLM，让它为目标仓库生成 `apps/<slug>.yaml`（必要时生成 `adapters/<slug>.ts`），然后运行 `npm run validate` 和 `npm run sync -- --app <slug> --dry-run` 验证即可，无需修改核心代码。

---

## 开发与测试

```bash
npm run typecheck
npm test
npm run validate
```
