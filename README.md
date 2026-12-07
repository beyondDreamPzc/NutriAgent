# 轻食策 NutriAgent — AI 膳食营养分析与个性化配餐 Agent

面向普通用户的移动端优先（Mobile-First）营养健康 AI Agent Web 应用，支持拍照/文字记一餐、中式外食营养纠偏、场景化智能配餐与实时运营数据监控。

## 核心能力

1. **多步可观测 Agent 工作流（5 步闭环）**：
   - `calculateUserTargets`：基于 Mifflin-St Jeor 公式与健康目标（科学减脂 / 增肌塑形 / 稳糖控 GI / 日常均衡）确定性计算每日热量与三大营养素预算。
   - `evaluateSafetyGuardrails`：识别孕产期、慢病用药、极端节食（如断食/低于安全热量下限）等高风险词条，触发柔和的医疗边界免责提示与热量底线保护。
   - `lookupFoodDatabase`：检索中国常见外卖、食堂、便利店食物营养参考库（28+ 高频中式菜品及饮品），为大模型提供数值锚定（Grounding），大幅降低热量估算幻觉。
   - `LLM 结构化拆解与建议`：支持 DeepSeek、通义千问、SiliconFlow、OpenAI、Google Gemini（含拍照识餐），并内置本地确定性兜底引擎。
   - `aggregateMealTotals + computeMealScore`：所有热量、供能比与评分由后端确定性代码汇总，杜绝大模型算术错误。
2. **场景化智能配餐 & 今日打卡**：
   - 支持「外卖点单 / 食堂打饭 / 便利店救急 / 快手自炊」四大高频场景，支持按今日剩余热量预算补齐下一餐，并生成一键复制的点单文本。
3. **PM 埋点与产品数据看板 (`/api/analytics`)**：
   - 服务端原生 `node:sqlite` 持久化存储：独立访客 Sessions、分析/配餐调用量、食物库锚定率、平均响应耗时、安全护栏触发率、用户好评率与负反馈标签，支持一键导出 Markdown 数据快照。

## 快速启动

### 1. 配置环境变量
```bash
cp .env.example .env
```
编辑 `.env`，填入你的大模型 API Key（支持任意 OpenAI 兼容接口或 Google Gemini）：
```env
PORT=3001
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=sk-你的密钥
LLM_MODEL=deepseek-chat
```

### 2. 开发模式运行
```bash
npm install
npm run dev
```
前端访问 `http://localhost:5173`，后端 API 运行在 `http://localhost:3001`。

### 3. 生产单端口部署（推荐用于发链接给他人使用）
```bash
npm run build
npm start
```
构建后，服务端会在 `http://localhost:3001` 同时托管前端静态资源与全部 `/api/*` 接口。
