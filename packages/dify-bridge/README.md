# PageAgent Dify Bridge

`page-agent-bridge` 是一个轻量级 HTTP/WebSocket 微服务，用于把 Dify、业务后端或其他外部系统的 HTTP 调用转发给当前业务网页中的 PageAgent runtime。

它的核心链路是：

```text
Dify / 业务后端 HTTP 调用
        ↓
page-agent-bridge
        ↓ WebSocket
业务网页中的 PageAgent runtime
        ↓
当前业务页面
```

## Quick Start

以下流程用于内网小规模部署验证，默认推荐 `service token + runtime token` 模式。

### 1. 构建 bridge 镜像

在 PageAgent 仓库根目录执行：

```bash
docker build -f packages/dify-bridge/Dockerfile -t page-agent-bridge:local .
```

### 2. 准备环境变量

在 Dify 的 `docker` 目录下准备 `.env.page-agent-bridge`：

```env
PAGE_AGENT_BRIDGE_HOST=0.0.0.0
PAGE_AGENT_BRIDGE_PORT=8787

# Dify / 业务后端调用 /api/page-agent/execute 时使用。
PAGE_AGENT_BRIDGE_SERVICE_TOKEN=replace-with-long-random-service-token

# 浏览器 PageAgent runtime 连接 /ws 和调用 /v1/chat/completions 时使用。
# 如果不配置该项，runtime 会复用 PAGE_AGENT_BRIDGE_SERVICE_TOKEN。
PAGE_AGENT_RUNTIME_TOKEN=replace-with-long-random-runtime-token

# 如果使用 bridge 的 LLM proxy，需要配置以下变量。
LLM_BASE_URL=https://your-openai-compatible-base-url/v1
LLM_API_KEY=your-api-key
LLM_MODEL_NAME=your-model-name
# 阿里通义千问是dashscope
LLM_PROVIDER=dashscope
LLM_DISABLE_THINKING=true

PAGE_AGENT_EXECUTE_DEFAULT_TIMEOUT_SECONDS=180
PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS=300
PAGE_AGENT_STATIC_CACHE_SECONDS=0
```

### 3. 启动 bridge 容器

在 Dify 的 `docker` 目录下执行：

```bash
docker compose -f docker-compose.page-agent-bridge.yaml up -d
```

检查服务状态：

```bash
curl http://127.0.0.1:8787/health
```

应看到：

```json
{
  "ok": true,
  "service": "page-agent-dify-bridge",
  "runtime_auth_mode": "runtime_token",
  "static_runtime_configured": true
}
```

### 4. 在业务网页加载 PageAgent runtime

演示阶段可以使用 `inject_page_agent_runtime_local.js` 注入 runtime：

```text
1. 打开业务网页并完成登录。
2. 按 F12 打开 Chrome DevTools。
3. 进入 Console。
4. 打开 inject_page_agent_runtime_local.js，修改 CONFIG 中的地址、sessionId 和 token。
5. 将整个脚本复制到 Console 执行。
```

执行成功后，用 service token 查看当前 session：

```bash
curl -H "Authorization: Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>" \
  http://127.0.0.1:8787/api/page-agent/sessions
```

### 5. 从 Dify 或 curl 调用 execute

```bash
curl -X POST "http://127.0.0.1:8787/api/page-agent/execute" \
  -H "Authorization: Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "session_id": "pa_user001_xxx",
    "instruction": "读取当前网页标题，并简要说明当前页面是什么系统页面。",
    "risk_level": "read_only",
    "timeout_seconds": 180,
    "return_history": false
  }'
```

Dify 容器内调用时，URL 使用：

```text
http://page-agent-bridge:8787/api/page-agent/execute
```

---

## 一、职责边界

### bridge 负责什么

bridge 只负责轻量协议转换和转发：

```text
HTTP → WebSocket
WebSocket → HTTP
浏览器 runtime 注册
静态 runtime 文件托管
可选 LLM proxy
基础 token 鉴权
基础 timeout 控制
```

### bridge 不负责什么

bridge 不负责业务级 session 管理，也不负责完整多用户策略：

```text
不负责判断当前用户是谁；
不负责决定一个用户允许几个页面；
不负责判断哪个页面是当前活动页面；
不负责多个标签页之间的选择；
不负责业务权限；
不负责任务队列；
不负责高风险操作二次确认；
不负责跨容器 session 共享；
不负责 Redis / 多副本调度。
```

推荐：

```text
业务后端：
负责用户身份、sessionId 生成、session 和用户绑定、权限判断。

业务前端：
负责加载 PageAgent runtime、维护当前页面 session、把 sessionId 传给 Dify。

Dify：
负责理解用户意图、判断是否调用 PageAgent、构造 instruction、控制 risk_level。

page-agent-bridge：
负责接收 HTTP 请求，并把任务转发给对应 session_id 的浏览器 runtime。
```

---

## 二、整体架构

```text
业务前端
  ↓ 获取 pageAgentConfig
业务后端 /api/page-agent/session
  ↓ 返回 runtimeUrl / bridgeURL / sessionId / bridgeToken
业务前端加载 PageAgent runtime
  ↓ WebSocket
page-agent-bridge
  ↑ HTTP
Dify Chatflow / 业务后端
```

容器化后推荐结构：

```text
Dify 容器
  ↓ HTTP
page-agent-bridge 容器
  ↓ WebSocket
业务网页里的 PageAgent runtime
  ↓
当前业务页面
```

---

## 三、鉴权模式

### 1. 默认模式：service token 同时用于服务端和 runtime

内网 PoC 或小规模部署可以只配置一个 token：

```env
PAGE_AGENT_BRIDGE_SERVICE_TOKEN=replace-with-long-random-service-token
```

此时：

```text
Dify / 业务后端调用 /api/page-agent/execute：使用该 token。
浏览器 runtime 连接 /ws：也使用该 token。
浏览器 runtime 调 /v1/chat/completions：也使用该 token。
```

### 2. 模式2：service token + runtime token

如果希望把 Dify/业务后端的 token 和浏览器 runtime 的 token 分开，可以额外配置：

```env
PAGE_AGENT_BRIDGE_SERVICE_TOKEN=replace-with-long-random-service-token
PAGE_AGENT_RUNTIME_TOKEN=replace-with-long-random-runtime-token
```

此时：

```text
Dify / 业务后端：
使用 PAGE_AGENT_BRIDGE_SERVICE_TOKEN 调用 /api/page-agent/execute、/api/page-agent/sessions、/api/llm/config。

浏览器 runtime：
使用 PAGE_AGENT_RUNTIME_TOKEN 连接 /ws，并调用 /v1/chat/completions。
```

这样即使浏览器 runtime token 被看到，也不能直接调用 `/api/page-agent/execute` 或查看 `/api/page-agent/sessions`。

---

## 四、环境变量

### bridge 服务

```env
PAGE_AGENT_BRIDGE_HOST=0.0.0.0
PAGE_AGENT_BRIDGE_PORT=8787
PAGE_AGENT_BRIDGE_SERVICE_TOKEN=replace-with-long-random-service-token

# 可选。配置后，浏览器 runtime 使用该 token，而不是 service token。
PAGE_AGENT_RUNTIME_TOKEN=replace-with-long-random-runtime-token
```

### LLM proxy

```env
LLM_BASE_URL=https://your-openai-compatible-base-url/v1
LLM_API_KEY=your-api-key
LLM_MODEL_NAME=your-model-name
LLM_PROVIDER=openai
LLM_DISABLE_THINKING=true
```

浏览器 runtime 不直接持有 LLM API key。PageAgent runtime 调用 bridge 的：

```text
/v1/chat/completions
```

bridge 再转发给上游 LLM。

如果已有统一模型网关，也可以不使用 bridge 的 LLM proxy，而是让 PageAgent runtime 调业务后端或模型网关。

### execute timeout

```env
PAGE_AGENT_EXECUTE_DEFAULT_TIMEOUT_SECONDS=180
PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS=300
```

外部请求可以传 `timeout_seconds`，但不会超过 `PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS`。

### 静态 runtime

```env
PAGE_AGENT_STATIC_CACHE_SECONDS=0
PAGE_AGENT_RUNTIME_FILE_NAME=page-agent.demo.js
PAGE_AGENT_RUNTIME_ALIAS_FILE_NAME=page-agent.runtime.js
```

---

## 五、HTTP 接口

### 1. 健康检查

```http
GET /health
```

示例返回：

```json
{
  "ok": true,
  "service": "page-agent-dify-bridge",
  "sessions": 1,
  "pending_requests": 0,
  "execute_default_timeout_seconds": 180,
  "execute_max_timeout_seconds": 300,
  "llm_proxy_configured": true,
  "service_token_enabled": true,
  "runtime_token_enabled": true,
  "runtime_auth_mode": "runtime_token",
  "token_enabled": true,
  "static_runtime_configured": true,
  "static_runtime_url": "/static/page-agent.demo.js",
  "static_runtime_alias_url": "/static/page-agent.runtime.js",
  "time": "2026-05-24T00:00:00.000Z"
}
```

---

### 2. 查看当前浏览器 session

```http
GET /api/page-agent/sessions
Authorization: Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>
```

示例返回：

```json
{
  "success": true,
  "sessions": [
    {
      "session_id": "pa_user001_xxx",
      "connected_at": "2026-05-24T00:00:00.000Z",
      "last_seen_at": "2026-05-24T00:00:10.000Z",
      "connected": true
    }
  ]
}
```


---

### 3. 执行 PageAgent 任务

```http
POST /api/page-agent/execute
Authorization: Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>
Content-Type: application/json
```

请求体：

```json
{
  "session_id": "pa_user001_xxx",
  "instruction": "读取当前网页标题，并简要说明当前页面是什么系统页面。",
  "risk_level": "read_only",
  "timeout_seconds": 60,
  "return_history": false
}
```

字段说明：

```text
session_id：目标浏览器 runtime 的 sessionId。必须由业务前端或业务后端提供。
instruction：要让 PageAgent 执行的自然语言任务。
risk_level：建议使用 read_only / low_risk / high_risk。bridge 只转发该字段。
timeout_seconds：本次 HTTP 请求等待 PageAgent 返回结果的时间。bridge 会限制最大值。
return_history：是否返回 PageAgent 执行历史和原始结果。调试时可设为 true。
```

示例返回：

```json
{
  "success": true,
  "data": "当前网页标题是：设备监测 - 某某系统。",
  "error": null,
  "request_id": "uuid",
  "session_id": "pa_user001_xxx"
}
```

---



## 六、WebSocket 接口

```text
/ws?session_id=<sessionId>&token=<bridgeToken>
```

浏览器 runtime 会使用该接口注册当前页面 session。

鉴权规则：

```text
如果配置了 PAGE_AGENT_RUNTIME_TOKEN：
  token 必须等于 PAGE_AGENT_RUNTIME_TOKEN。

如果没有配置 PAGE_AGENT_RUNTIME_TOKEN，但配置了 PAGE_AGENT_BRIDGE_SERVICE_TOKEN：
  token 必须等于 PAGE_AGENT_BRIDGE_SERVICE_TOKEN。
```

---

## 七、静态 runtime 文件

bridge 托管：

```text
/static/page-agent.demo.js
/static/page-agent.runtime.js
```

推荐业务前端使用：

```text
/static/page-agent.runtime.js
```

注意：自动连接 bridge 时不要加 `autoInit=false`。

### 前端演示：使用 `inject_page_agent_runtime_local.js` 注入 runtime

如果暂时不能修改业务前端源码，可以先在 Chrome 中使用 `inject_page_agent_runtime_local.js` 演示注入。

使用步骤：

```text
1. 打开业务网页并完成登录。
2. 按 F12 打开 Chrome DevTools。
3. 进入 Console。
4. 修改 inject_page_agent_runtime_local.js 里的 CONFIG。
5. 将整个脚本复制到 Console 执行。
6. Console 输出 PageAgent runtime loaded 和 sessionId 后，即表示 runtime 已加载并连接 bridge。
```

`inject_page_agent_runtime_local.js` 支持两种 LLM 方式：

```text
useBridgeLlmProxy = true：
  PageAgent runtime 的 LLM 请求走 bridge 的 /v1/chat/completions。

useBridgeLlmProxy = false：
  PageAgent runtime 直接调用自有模型网关或业务后端 LLM proxy。
```

执行成功后，可以查看当前 session：

```bash
curl -H "Authorization: Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>" \
  http://127.0.0.1:8787/api/page-agent/sessions
```

该方式适合本地验证或临时演示。正式接入时，建议由业务前端在页面初始化时自动加载 page agent runtime，并把 `sessionId` 传给 Dify。

### 前端示例 1：使用 bridge 的 LLM proxy

这种方式下，PageAgent runtime 的 LLM 请求会发到 bridge 的：

```text
/v1/chat/completions
```

bridge 再转发到 `.env` 中配置的 `LLM_BASE_URL`。浏览器不直接持有真实 LLM API key。

```js
const pageAgentConfig = {
  runtimeUrl: 'http://127.0.0.1:8787/static/page-agent.runtime.js',
  bridgeURL: 'ws://127.0.0.1:8787/ws',
  bridgeHttpURL: 'http://127.0.0.1:8787',
  sessionId: 'pa_user001_xxx',

  // 如果配置了 PAGE_AGENT_RUNTIME_TOKEN，这里填 runtime token；
  // 如果没有配置 PAGE_AGENT_RUNTIME_TOKEN，这里填 service token。
  bridgeToken: '<PAGE_AGENT_RUNTIME_TOKEN 或 PAGE_AGENT_BRIDGE_SERVICE_TOKEN>',
}

const params = new URLSearchParams({
  bridge: 'true',
  bridgeURL: pageAgentConfig.bridgeURL,
  bridgeToken: pageAgentConfig.bridgeToken,
  sessionId: pageAgentConfig.sessionId,
  bridgeHttpURL: pageAgentConfig.bridgeHttpURL,

  // 关键：使用 bridge 的 LLM proxy。
  llmProxy: 'true',
  model: 'bridge-default',

  // uiStyle 默认 plain，可选 magic-girl。
  showPanel: 'false',
  uiStyle: 'plain',
  lang: 'zh-CN',
})

const script = document.createElement('script')
script.src = `${pageAgentConfig.runtimeUrl}?${params.toString()}`
script.async = true
document.head.appendChild(script)

window.__PAGE_AGENT_SESSION_ID__ = pageAgentConfig.sessionId
```

### 前端示例 2：使用自有模型网关或业务后端 LLM proxy

这种方式下，bridge 只负责 `/ws`、`/api/page-agent/execute` 和静态 runtime 文件，不参与 LLM 请求。

要求自有模型网关或业务后端代理接口兼容 OpenAI Chat Completions，并且浏览器能够访问该地址。

```js
const pageAgentConfig = {
  runtimeUrl: 'http://127.0.0.1:8787/static/page-agent.runtime.js',
  bridgeURL: 'ws://127.0.0.1:8787/ws',
  sessionId: 'pa_user001_xxx',

  // 只用于连接 bridge 的 /ws。
  bridgeToken: '<PAGE_AGENT_RUNTIME_TOKEN 或 PAGE_AGENT_BRIDGE_SERVICE_TOKEN>',

  // 自有模型网关或业务后端 LLM proxy。
  llmBaseURL: 'http://llm-gateway.internal/v1',
  llmApiKey: '<LLM_GATEWAY_RUNTIME_TOKEN>',
  llmModel: 'qwen-plus',
}

const params = new URLSearchParams({
  bridge: 'true',
  bridgeURL: pageAgentConfig.bridgeURL,
  bridgeToken: pageAgentConfig.bridgeToken,
  sessionId: pageAgentConfig.sessionId,

  // 关键：不使用 bridge 的 LLM proxy。
  llmProxy: 'false',

  // PageAgent runtime 直接调用自有模型网关。
  baseURL: pageAgentConfig.llmBaseURL,
  apiKey: pageAgentConfig.llmApiKey,
  model: pageAgentConfig.llmModel,

  // uiStyle 默认 plain，可选 magic-girl。
  showPanel: 'false',
  uiStyle: 'plain',
  lang: 'zh-CN',
})

const script = document.createElement('script')
script.src = `${pageAgentConfig.runtimeUrl}?${params.toString()}`
script.async = true
document.head.appendChild(script)

window.__PAGE_AGENT_SESSION_ID__ = pageAgentConfig.sessionId
```

---

## 八、Dify 调用方式

Dify HTTP 节点 URL：

```text
http://page-agent-bridge:8787/api/page-agent/execute
```

Headers：

```json
{
  "Authorization": "Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>",
  "Content-Type": "application/json"
}
```

Body：

```json
{
  "session_id": "{{page_agent_session_id}}",
  "instruction": "{{instruction}}",
  "risk_level": "read_only",
  "timeout_seconds": 60,
  "return_history": false
}
```

其中 `page_agent_session_id` 应由业务前端嵌入 Dify chatbot 时传入，或由 Dify 调业务后端查询。

---

## 九、运行方式

构建镜像：

```bash
docker build -f packages/dify-bridge/Dockerfile -t page-agent-bridge:local .
```

使用 compose 启动：

```bash
docker compose -f docker-compose.page-agent-bridge.yaml up -d
```

查看日志：

```bash
docker logs -f page-agent-bridge
```

检查健康状态：

```bash
curl http://127.0.0.1:8787/health
```

---
