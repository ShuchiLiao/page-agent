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

### 1. 下载 bridge 镜像

登录 https://hub.eztolink.net:5447，下载ai/page-agent-bridge:v1.1

### 2. 准备环境变量

在 Dify 的 `docker` 目录下准备 `.env.page-agent-bridge`：

```env
PAGE_AGENT_BRIDGE_HOST=0.0.0.0
PAGE_AGENT_BRIDGE_PORT=8787

# Dify / 业务后端调用 /api/page-agent/execute 时使用。
PAGE_AGENT_BRIDGE_SERVICE_TOKEN=replace-with-long-random-service-token

# 浏览器 PageAgent runtime 连接 /ws 和调用 /v1/chat/completions 时使用。
# 如果不配置该项，runtime 会复用PAGE_AGENT_BRIDGE_SERVICE_TOKEN。 
PAGE_AGENT_RUNTIME_TOKEN=replace-with-long-random-runtime-token

# 如果使用 bridge 的 LLM proxy，需要配置以下变量。
# 示例：本地 Qwen OpenAI-compatible 服务。
LLM_BASE_URL=http://192.168.10.11:8001/v1
LLM_API_KEY=
LLM_MODEL_NAME=Qwen3.5-35B-A3B

# 本地 Qwen 建议使用 qwen provider，提高工具调用稳定性。
LLM_PROVIDER=qwen
LLM_DISABLE_THINKING=true
LLM_TOOL_CHOICE=auto

# 可选。
# 建议先用 4096 或 8192；不配置则由请求或上游模型服务默认值决定。
LLM_MAX_TOKENS=4096

PAGE_AGENT_EXECUTE_DEFAULT_TIMEOUT_SECONDS=180
PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS=300

# Cache page agent runtime的时长，调试阶段可设置为0
PAGE_AGENT_STATIC_CACHE_SECONDS=0

PAGE_AGENT_RUNTIME_FILE_NAME=page-agent.demo.js
PAGE_AGENT_RUNTIME_ALIAS_FILE_NAME=page-agent.runtime.js
```



### 3. 启动 bridge 容器
在 Dify 的 `docker` 目录下准备 docker-compose.page-agent-bridge.yaml文件如下：
```code
name: page-agent-bridge-stack
services:
  page-agent-bridge:
    image: page-agent-bridge:v1.1
    container_name: page-agent-bridge
    env_file:
      - .env.page-agent-bridge
    ports:
      - "8787:8787"
    restart: unless-stopped
    networks:
      - dify_network
    healthcheck:
      test:
        [
          "CMD-SHELL",
          "node -e \"fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""
        ]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s

networks:
  dify_network:
    external: true
    name: docker_default
```


在 Dify 的 `docker` 目录下执行：

1. 启动dify 容器
```bash
docker compose up -d
```
2. 启动page agent bridge 容器
```bash
docker compose -f docker-compose.page-agent-bridge.yaml up -d
```

3.检查page agent bridge服务状态：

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

### 4. 在业务网页加载 Page Agent runtime

需要前端完成注入静态runtime文件，参考“七、静态 runtime 文件”


### 5. 从 Dify 或 curl 调用 execute

```bash
curl -X POST "http://127.0.0.1:8787/api/page-agent/execute" \
  -H "Authorization: Bearer <PAGE_AGENT_BRIDGE_SERVICE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "session_id": "test-session-01",
    "instruction": "读取当前网页标题，并简要说明当前页面是什么系统页面。",
    "risk_level": "low",
    "timeout_seconds": 180,
    "return_history": false
  }'
```
如：
```bash
curl -X POST "http://127.0.0.1:8787/api/page-agent/execute" -H "Authorization: Bearer replace-with-long-random-service-token" -H "Content-Type: application/json" -d '{"session_id":"test-session-01","instruction":"读取当前网页标题，并简要说明当前页面是什么系统页面。","risk_level":"low","timeout_seconds":180,"return_history":false}'
```
Dify 容器内调用时，URL 使用：

```text
http://page-agent-bridge:8787/api/page-agent/execute
```

---

## 详细介绍：

## 一、任务边界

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

容器化后结构：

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
# API key 可为空；为空时 bridge 不会向上游模型服务发送 Authorization header。
LLM_API_KEY=
LLM_MODEL_NAME=your-model-name
LLM_PROVIDER=openai
LLM_DISABLE_THINKING=false
LLM_TOOL_CHOICE=auto
# 可选。
# LLM_MAX_TOKENS=4096

# 本地 Qwen 示例
LLM_BASE_URL=http://192.168.10.11:8001/v1
LLM_API_KEY=
LLM_MODEL_NAME=Qwen3.5-35B-A3B
LLM_PROVIDER=qwen
LLM_DISABLE_THINKING=true
LLM_TOOL_CHOICE=auto
LLM_MAX_TOKENS=4096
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
  "time": "1800-01-01T00:00:00.000Z"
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
      "session_id": "test-session-01",
      "connected_at": "1800-01-01T00:00:00.000Z",
      "last_seen_at": "1800-01-01T00:00:00.000Z",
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
  "session_id": "test-session-01",
  "instruction": "读取当前网页标题，并简要说明当前页面是什么系统页面。",
  "risk_level": "low",
  "timeout_seconds": 180,
  "return_history": false
}
```

字段说明：

```text
session_id：目标浏览器 runtime 的 sessionId。必须由业务前端或业务后端提供。
instruction：要让 PageAgent 执行的自然语言任务。
risk_level：使用 low / high。bridge 只转发该字段。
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
  "session_id": "test-session-01"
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

### 前端示例 1：使用 bridge 的 LLM proxy

这种方式下，PageAgent runtime 的 LLM 请求会发到 bridge 的 `/v1/chat/completions`，bridge 再转发到 `.env` 中配置的 `LLM_BASE_URL`。

推荐先用配置对象描述 runtime 行为，再转换为 script URL：

```js
const pageAgentConfig = {
  // bridge 托管的 runtime 文件。
  // 生产环境建议由业务后端返回这个地址，不要在多个地方手写。
  runtimeUrl: 'http://服务器IP:8787/static/page-agent.runtime.js',

  // 连接 page-agent-bridge。
  bridge: true,
  bridgeURL: 'ws://服务器IP:8787/ws',
  bridgeHttpURL: 'http://服务器IP:8787',

  // 浏览器 runtime token。
  // 对应 .env.page-agent-bridge 中的 PAGE_AGENT_RUNTIME_TOKEN。
  // 不要使用 PAGE_AGENT_BRIDGE_SERVICE_TOKEN。
  bridgeToken: 'replace-with-long-random-runtime-token',

  // 每个业务页面/用户/标签页应使用稳定且可区分的 sessionId。
  // Dify 调 /api/page-agent/execute 时必须传同一个 session_id。
  sessionId: 'test-session-01',

  // 使用 bridge 的 LLM proxy。
  // 浏览器不会直连本地大模型地址，也不会持有真实 LLM API key。
  llmProxy: true,

  // 固定写 bridge-default。
  // bridge 会在服务端把它替换成 .env 里的 LLM_MODEL_NAME，例如 Qwen3.5-35B-A3B。
  model: 'bridge-default',

  // 隐藏 PageAgent 对话面板，只保留右下角运行胶囊。
  showPanel: false,
  showRuntimeControl: true,

  // "plain" 或 "magic-girl"
  uiStyle: 'plain',

  language: 'zh-CN',
}

const scriptUrl = new URL(pageAgentConfig.runtimeUrl)

scriptUrl.searchParams.set('bridge', String(pageAgentConfig.bridge))
scriptUrl.searchParams.set('bridgeURL', pageAgentConfig.bridgeURL)
scriptUrl.searchParams.set('bridgeHttpURL', pageAgentConfig.bridgeHttpURL)
scriptUrl.searchParams.set('bridgeToken', pageAgentConfig.bridgeToken)
scriptUrl.searchParams.set('sessionId', pageAgentConfig.sessionId)
scriptUrl.searchParams.set('llmProxy', String(pageAgentConfig.llmProxy))
scriptUrl.searchParams.set('model', pageAgentConfig.model)
scriptUrl.searchParams.set('showPanel', String(pageAgentConfig.showPanel))
scriptUrl.searchParams.set('showRuntimeControl', String(pageAgentConfig.showRuntimeControl))
scriptUrl.searchParams.set('uiStyle', pageAgentConfig.uiStyle)
scriptUrl.searchParams.set('lang', pageAgentConfig.language)

const script = document.createElement('script')
script.src = scriptUrl.toString()
script.crossOrigin = 'anonymous'
document.head.appendChild(script)
```
注意：使用 `llmProxy=true` 时，前端不要配置真实大模型地址、真实模型名称或真实 LLM API key。本地模型地址、模型名称、thinking/tool_choice 等兼容参数只应配置在 `.env.page-agent-bridge` 中。
注意：自动连接 bridge 时不要加 autoInit=false。只有你想手动 new window.PageAgent(...) 时，才使用 autoInit=false。

### 前端示例 2：使用自有模型网关或业务后端 LLM proxy

这种方式下，bridge 只负责 `/ws`、`/api/page-agent/execute` 和静态 runtime 文件，不参与 LLM 请求。

要求自有模型网关或业务后端代理接口兼容 OpenAI Chat Completions，并且浏览器能够访问该地址。

```js
const pageAgentConfig = {
  runtimeUrl: 'http://服务器IP:8787/static/page-agent.runtime.js',

  bridge: true,
  bridgeURL: 'ws://服务器IP:8787/ws',
  bridgeToken: '<PAGE_AGENT_RUNTIME_TOKEN 或 PAGE_AGENT_BRIDGE_SERVICE_TOKEN>',
  sessionId: 'test-session-01',

  llmProxy: false,
  model: 'your-model-name',
  baseURL: 'https://your-model-gateway.example.com/v1',
  apiKey: '<browser-visible-token-or-temporary-token>',

  showPanel: false,
  showRuntimeControl: true,
  uiStyle: 'magic-girl',
  language: 'zh-CN',
}

const scriptUrl = new URL(pageAgentConfig.runtimeUrl)
scriptUrl.searchParams.set('bridge', String(pageAgentConfig.bridge))
scriptUrl.searchParams.set('bridgeURL', pageAgentConfig.bridgeURL)
scriptUrl.searchParams.set('bridgeToken', pageAgentConfig.bridgeToken)
scriptUrl.searchParams.set('sessionId', pageAgentConfig.sessionId)
scriptUrl.searchParams.set('llmProxy', String(pageAgentConfig.llmProxy))
scriptUrl.searchParams.set('model', pageAgentConfig.model)
scriptUrl.searchParams.set('baseURL', pageAgentConfig.baseURL)
scriptUrl.searchParams.set('apiKey', pageAgentConfig.apiKey)
scriptUrl.searchParams.set('showPanel', String(pageAgentConfig.showPanel))
scriptUrl.searchParams.set('showRuntimeControl', String(pageAgentConfig.showRuntimeControl))
scriptUrl.searchParams.set('uiStyle', pageAgentConfig.uiStyle)
scriptUrl.searchParams.set('lang', pageAgentConfig.language)

const script = document.createElement('script')
script.src = scriptUrl.toString()
script.crossOrigin = 'anonymous'
document.head.appendChild(script)
```
---
只有在浏览器确实能够安全访问自有模型网关，且不会暴露敏感 API key 时，才使用 `llmProxy=false`。对于本地 Qwen 部署，推荐优先使用前端示例 1，通过 bridge 代理 LLM 请求。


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
  "risk_level": "low",
  "timeout_seconds": 180,
  "return_history": false
}
```

其中 `page_agent_session_id` 应由业务前端嵌入 Dify chatbot 时传入，或由 Dify 调业务后端查询。

---

