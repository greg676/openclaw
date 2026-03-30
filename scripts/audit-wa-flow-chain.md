# WhatsApp Flow 全链路排查

## 三个流程概览

| 流程 | 命令 | n8n webhook | 用途 |
|------|------|-------------|------|
| flow-task | `/flow 任务描述` | flow-task | 登记任务到 Notion |
| git-sync | `/git-sync` | flow-task | 同步 Sleekflow 仓库 |
| /code /file | `/code` `/file` | wa-ingress | 执行 Cursor 代码任务 |

## 链路图

```
WhatsApp → OpenClaw (flow-task handler) → n8n webhook → [flow-task / wa-ingress]
     │                                              │
     ├─ /flow, /git-sync ──────────────────────────► flow-task (Notion / git-sync)
     │
     └─ /code, /file ───────────────────────────────► wa-ingress → cursor_execute
                                                              ↓
                                                    Execute Command (node cursor-exec-wrapper)
                                                              ↓
                                                    cursor agent --repo <repoDir>
```

## 已发现的问题

### 1. flow-task payload 与 wa_ingress 不兼容

- **flow-task 发送**: `repoDir`, `task`, `source.senderId`
- **wa_ingress 期望**: `repo`, `text`, `senderId`, `chatId`
- **影响**: cursor_execute 收到 `repo: undefined`，无法定位代码目录

### 2. n8n Docker 无法访问 workspace-sleekflow

- **n8n 容器挂载**: 仅 `~/.n8n` → `/home/node/.n8n`
- **repoDir**: `/Users/zgy/Documents/workspace-sleekflow` 在容器内不存在
- **影响**: Execute Command 运行 cursor 时，`--repo` 路径无效

### 3. Sleekflow 代码未同步

- **已修复**: 已执行 `git pull` 更新 Sleekflow

## 修复方案

### A. flow-task handler 兼容 wa_ingress

在 flow payload 中增加 `repo`, `text`, `senderId`, `chatId`，与 /code /file 格式一致。

### B. n8n 挂载 workspace（Execute Command 在容器内时必需）

n8n 容器内无法访问 host 路径。需挂载 workspace 并配置容器内路径。

**若使用 docker-compose**（`workspace-web3/n8n/docker-compose.n8n-postgres.yml`）：

- 已添加 volume: `"${HOME}/Documents/workspace-sleekflow:/workspace/sleekflow:rw"`
- 已添加 env: `N8N_SLEEKFLOW_PATH: /workspace/sleekflow`
- 执行 `docker compose -f docker-compose.n8n-postgres.yml up -d` 重建 n8n 容器

**若使用 docker run**：

```bash
docker stop n8n && docker rm n8n
docker run -d --name n8n \
  -p 5678:5678 \
  -v /Users/zgy/.n8n:/home/node/.n8n \
  -v /Users/zgy/Documents/workspace-sleekflow:/workspace/sleekflow:rw \
  -e N8N_SLEEKFLOW_PATH=/workspace/sleekflow \
  ... # 其他 DB 等参数
```

**更新 workflow 中的 git-sync 路径**：运行 `node scripts/n8n/update-git-sync-path.mjs`，将 Execute Command 节点中的 host 路径替换为 `${N8N_SLEEKFLOW_PATH:-/workspace/sleekflow}`。

### C. 使用 host 执行（替代方案）

若 cursor_execute 通过 HTTP 调用 host 上的 worker，worker 可直接用 host 路径，无需挂载。

### D. n8n 返回 Notion 链接

flow-task handler 已支持 notionStored、notionUrl。n8n workflow 需在响应中返回：

```json
{
  "command": "flow-task",
  "task": "明天下午13点和客户开会",
  "notionStored": true,
  "notionUrl": "https://www.notion.so/..."
}
```

则回复会显示：`✅ 已登记任务：明天下午13点和客户开会\nNotion: https://...`

#### 若仍显示「Notion未配置」

说明 **Build Client Response** 节点未正确从 **Create Notion Task** (HTTP Request) 的响应中提取 `url`。请修改该 Code 节点，确保：

1. **输入**：Build Client Response 必须接收 **Create Notion Task** 的输出（即 Notion API 的响应体）
2. **逻辑**：Notion API 创建页面后返回 `{ "object": "page", "url": "https://www.notion.so/..." }`，需从中取 `url`

**Build Client Response 节点参考代码**（`runOnceForAllItems` 模式，节点名按实际修改）：

```javascript
// 从 Create Notion Task 获取 Notion API 响应（含 url）
const notion = $('Create Notion Task').first().json;
const notionUrl = (notion && notion.url) ? String(notion.url).trim() : '';
// 从 Process Flow Task 或 Webhook 获取 task
const proc = $('Process Flow Task').first().json;
const task = proc.task || proc.text || '';
const messageId = proc.messageId || '';

return [{
  json: {
    ok: true,
    command: 'flow-task',
    task: task,
    notionStored: !!notionUrl,
    notionUrl: notionUrl,
    messageId: messageId
  }
}];
```

**注意**：`$('Create Notion Task')` 等需与 workflow 中节点名称一致。若 Create Notion Task 返回 401/404，需在 workflow 中加错误分支，失败时返回 `notionStored: false`。检查 Notion 凭证、database_id 是否已分享给 Integration。

**重要**：wa_ingress 使用 `responseMode: "onReceived"` 立即返回 202，不会包含 workflow 执行结果。若需 Notion 链接，flow-task 和 git-sync 必须指向**专用 flow-task webhook**（存储 Notion 并返回完整 JSON），而非 wa-ingress。在 `openclaw.json` 中配置：

```json
"env": {
  "vars": {
    "OPENCLAW_AGENT_HOOK_WEBHOOK_URL": "http://127.0.0.1:5678/webhook/flow-task"
  }
}
```

配置后需重启 gateway（Mac 应用）使环境变量生效。

## 全链路验证

运行 `./scripts/verify-wa-flow-chain.sh` 可验证：

1. Build dist
2. run-node（无 pnpm PATH）
3. Gateway 可达
4. n8n 两个 webhook 可达（flow-task + wa-ingress）
5. flow-task-router 配置
6. message send dry-run
7. E2E 三流程（flow-task、git-sync、/code）

单独测试某流程：`OPENCLAW_GIT_SYNC_TIMEOUT_MS=25000 node --import tsx scripts/test-wa-three-flows-e2e.ts [flow-task|git-sync|code|all]`
