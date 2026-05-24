# PageAgent Dify Bridge

`page-agent-bridge` 是一个轻量级 HTTP/WebSocket 微服务，用于把 Dify、业务后端或其他外部系统的 HTTP 调用转发给当前业务网页中的 PageAgent runtime。

它的核心链路是：

```text
外部 HTTP 调用
        ↓
page-agent-bridge
        ↓ WebSocket
业务网页中的 PageAgent runtime
        ↓
当前业务页面
```

bridge 同时负责：

```text
1. 托管打包后的 PageAgent runtime 静态文件；
2. 代理 PageAgent 的 LLM 请求；
3. 维护 session_id 到浏览器 WebSocket 的临时映射；
4. 把浏览器 runtime 返回的执行结果转成 HTTP response。
```

---

## 一、职责边界

### bridge 负责什么

bridge 只负责“协议转换”和“轻量转发”：

```text
HTTP → WebSocket
WebSocket → HTTP
浏览器 runtime 注册
LLM proxy
静态 runtime 文件托管
基础鉴权
基础超时控制
```

### bridge 不负责什么

bridge 不负责业务级 session 管理，也不负责多用户策略：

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
负责用户身份、sessionId 生成、runtime JWT 签发、session 和用户绑定。

业务前端：
负责加载 PageAgent runtime、维护当前页面 session、把 sessionId 传给 Dify。

Dify：
负责理解用户意图、判断是否调用 PageAgent、构造 instruction、控制 risk_level。

page-agent-bridge：
负责接收 HTTP 请求，并把任务转发给对应 session_id 的浏览器 runtime。
```

当前 bridge 的定位是：**轻量微服务 adapter，不是完整 session manager**。

---

## 二、整体架构

```text
业务前端
  ↓ 请求
业务后端 /api/page-agent/session
  ↓ 返回 runtimeUrl / bridgeURL / sessionId / runtime JWT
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

## 三、环境变量

### bridge 服务鉴权

```env
PAGE_AGENT_BRIDGE_SERVICE_TOKEN=replace-with-long-random-service-token
```

用于 Dify 或业务后端调用：

```text
/api/page-agent/execute
/api/page-agent/sessions
/api/llm/config
```

浏览器 runtime 不应持有该 token。


---

### runtime JWT 校验

```env
PAGE_AGENT_RUNTIME_JWT_SECRET=replace-with-long-random-runtime-jwt-secret
PAGE_AGENT_RUNTIME_JWT_ISSUER=page-agent-business-backend
PAGE_AGENT_RUNTIME_JWT_AUDIENCE=page-agent-bridge
```

业务后端使用同一个 `PAGE_AGENT_RUNTIME_JWT_SECRET` 签发短期 JWT。

JWT payload 推荐：

```json
{
  "sub": "user001",
  "sid": "pa_user001_uuid",
  "scope": "page-agent:ws page-agent:llm"
}
```

其中：

```text
sub：当前业务用户 ID；
sid：当前页面的 PageAgent sessionId；
scope：允许连接 /ws 和调用 /v1/chat/completions。
```

---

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

如果使用 DashScope / Qwen OpenAI-compatible 接口，可配置：

```env
LLM_PROVIDER=dashscope
LLM_DISABLE_THINKING=true
```

bridge 会对 DashScope 的 `tool_choice` 和 `enable_thinking` 做兼容处理。

---

### execute timeout

```env
PAGE_AGENT_EXECUTE_DEFAULT_TIMEOUT_SECONDS=180
PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS=300
```

外部请求可以传 `timeout_seconds`，但不会超过 `PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS`。

---

### 静态 runtime

```env
PAGE_AGENT_STATIC_DIR=/app/public
PAGE_AGENT_RUNTIME_FILE_NAME=page-agent.demo.js
PAGE_AGENT_RUNTIME_ALIAS_FILE_NAME=page-agent.runtime.js
PAGE_AGENT_STATIC_CACHE_SECONDS=0
```

开发阶段建议 `PAGE_AGENT_STATIC_CACHE_SECONDS=0`，避免浏览器缓存旧 runtime。生产环境可以改成较长缓存时间。

---

## 四、HTTP 接口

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
  "runtime_jwt_enabled": true,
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

该接口主要用于调试和排查，不建议暴露给普通用户。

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
session_id：
目标浏览器 runtime 的 sessionId。必须由业务前端或业务后端提供。

instruction：
要让 PageAgent 执行的自然语言任务。

risk_level：
建议使用 read_only / low_risk / high_risk。
当前 bridge 只转发该字段，具体风险控制应由 Dify 或前端业务逻辑决定。

timeout_seconds：
本次 HTTP 请求等待 PageAgent 返回结果的时间。bridge 会限制最大值。

return_history：
是否返回 PageAgent 执行历史和原始结果。调试时可设为 true。
```

成功返回：

```json
{
  "success": true,
  "data": "当前网页标题是：设备监测 - 某某系统。",
  "error": null,
  "request_id": "uuid",
  "session_id": "pa_user001_xxx"
}
```

常见错误：

```json
{
  "success": false,
  "code": "MISSING_INSTRUCTION",
  "error": "Missing required field: instruction"
}
```

```json
{
  "success": false,
  "code": "PAGE_AGENT_SESSION_NOT_CONNECTED",
  "error": "No browser PageAgent session connected for session_id=pa_user001_xxx",
  "session_id": "pa_user001_xxx",
  "hint": "Load PageAgent runtime with bridge=true and the same sessionId first."
}
```

```json
{
  "success": false,
  "code": "PAGE_AGENT_EXECUTE_FAILED",
  "error": "PageAgent execution timed out after 60000ms",
  "request_id": "uuid",
  "session_id": "pa_user001_xxx"
}
```

---

### 4. LLM proxy

```http
POST /v1/chat/completions
Authorization: Bearer <runtime JWT>
Content-Type: application/json
```

该接口主要由浏览器中的 PageAgent runtime 自动调用。普通外部系统一般不需要直接调用它。

---

## 五、WebSocket 接口

```text
/ws?session_id=<sessionId>&token=<runtime JWT>
```

浏览器 runtime 使用该接口注册当前页面 session。

要求：

```text
1. token 必须是业务后端签发的 runtime JWT；
2. JWT 中的 sid 必须等于 URL 中的 session_id；
3. JWT scope 必须包含 page-agent:ws；
4. 如果要使用 LLM proxy，还必须包含 page-agent:llm。
```

---

## 六、静态 runtime 文件

bridge 托管：

```text
/static/page-agent.demo.js
/static/page-agent.runtime.js
```

推荐业务前端使用：

```text
/static/page-agent.runtime.js
```

本地开发示例：

```js
const params = new URLSearchParams({
  bridge: 'true',
  bridgeURL: 'ws://127.0.0.1:8787/ws',
  bridgeToken: '<runtime JWT>',
  sessionId: '<sessionId>',
  bridgeHttpURL: 'http://127.0.0.1:8787',
  llmProxy: 'true',
  showPanel: 'false',
  uiStyle: 'plain',
  lang: 'zh-CN',
  model: 'bridge-default'
})

const script = document.createElement('script')
script.src = `http://127.0.0.1:8787/static/page-agent.runtime.js?${params.toString()}`
document.head.appendChild(script)
```

注意：自动连接 bridge 时不要加 `autoInit=false`。

---

## 七、Dify 调用方式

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

## 八、运行方式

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

## 九、常见问题

### 1. Dify 返回 session not connected

说明目标浏览器页面没有连接 bridge，或者 Dify 传入的 `session_id` 不对。

检查：

```bash
curl -H "Authorization: Bearer <service token>" \
  http://127.0.0.1:8787/api/page-agent/sessions
```

---

### 2. runtime WebSocket 被拒绝

常见原因：

```text
runtime JWT 签名 secret 不一致；
JWT issuer / audience 不一致；
JWT sid 和 URL session_id 不一致；
JWT scope 缺少 page-agent:ws。
```

---

### 3. PageAgent 调 LLM 失败

检查：

```bash
curl http://127.0.0.1:8787/health
```

确认：

```json
{
  "llm_proxy_configured": true
}
```

如果是 false，说明 `LLM_BASE_URL`、`LLM_API_KEY` 或 `LLM_MODEL_NAME` 没有配置完整。

---

### 4. 浏览器不能加载 runtime

检查：

```bash
curl -I http://127.0.0.1:8787/static/page-agent.runtime.js
```

如果业务网页是 HTTPS，而 bridge 是 HTTP，可能会被浏览器 mixed content 策略拦截。生产环境应使用 HTTPS/WSS。

---

## 十、设计原则

当前 bridge 的定位是：

```text
轻量微服务 adapter，而不是完整 session manager。
```

多用户、多标签页、并发任务、页面选择、用户权限和风险确认应由业务系统和 Dify 编排层处理。

bridge 只保证：

```text
1. session_id 能映射到当前连接的浏览器 runtime；
2. HTTP execute 能转发到对应 WebSocket；
3. 有 timeout；
4. 能返回明确的成功或失败结果；
5. 不暴露 LLM API key 给浏览器。
```
