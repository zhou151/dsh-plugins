# 阿里云错峰倍率（offpeak-models）

给 composer 的模型菜单加上「阿里云 Token Plan 倍率 + 错峰」信息，纯展示插件。

- **模型行**：在模型名右侧显示 Credits 倍率。有错峰价的模型，错峰倍率用绿色加叶子标记；例如 `Qwen4-Max  0.4×  🍃0.1×`。只知道折扣、不知道倍数口径的模型显示 `🍃4折`。没有错峰价的模型只显示灰色高峰倍率。
- **菜单倒计时**：在模型菜单第一层（「模型 / 推理强度」那两条下面）追加一条绿色状态行，每秒刷新：
  - 高峰时段：`错峰折扣` + `05:06:21 后进入`
  - 错峰时段：`错峰折扣中` + `02:13:09 后结束`
  - 第二行小字：`北京时间 22:00–08:00 · 错峰价按请求时间计`
- 时间固定按北京时间（`Asia/Shanghai`）算，跟你系统时区无关；只读取目录里的 provider / model id 和名称，不改当前选择、不发请求、不写会话。

## 安装

把本目录（`plugins/offpeak-models`）作为插件安装，或在 DSH 里说「把 `<仓库路径>/plugins/offpeak-models` 装成插件」，装完刷新页面。

## 改倍率表

数据表在 `client.js` 顶部，改完存盘、刷新页面（⌘R）即可：

```js
const PROVIDERS = ['bailian-tpp'] // 只对这个路由生效；留空 = 所有提供方（不推荐）
const SCHEDULE = { timeZone: 'Asia/Shanghai', start: '22:00', end: '08:00' }
const MODELS = {
  'qwen4-max': { rate: 0.4, offPeakRate: 0.1 },
  'qwen3.8-max': { offPeakDiscount: 0.4 },
  'qwen3.8-flash': { rate: 0.1, offPeakDiscount: 0.4 },
  'glm-5.3': { rate: 0.8 },
  // ...
}
```

| 字段 | 含义 |
| --- | --- |
| `rate` | 高峰时段倍率，只用于展示 |
| `offPeakRate` | 错峰时段倍率；配了就直接显示 `0.4× 0.1×` |
| `offPeakDiscount` | 错峰折扣系数，`0.4` = 按高峰价的 4 折计费；有 `rate` 时折后倍率按 `rate × 0.4` 算出来显示（`0.1× 0.04×`），折扣口径写进悬停提示 |

默认表按阿里云 Token Plan 公开口径填写（qwen3.8 系列夜间 4 折、deepseek-v4 系列 5 折），倍率数字取自 Qoder 模型选择器的展示。**你的套餐若不同，直接改这张表**——它只影响显示。

`PROVIDERS` 默认只认百炼路由 `bailian-tpp`：DeepSeek 官方路由也有同名的 `deepseek-v4*` 模型，放开过滤会把阿里云的价套到它们头上。换路由名时记得同步改这里。

> 注意：DSH 的浏览器半插件拿不到 `cordis.patch.yml` 里的 `config`（client 侧只按包名加载），所以这张表只能写在 `client.js` 里，改 YAML 不会生效。

## 限制

- 倒计时放在模型菜单的第一层；DSH 没有给「模型列表」那一层预留插槽，钻进去看列表时看不到倒计时（错峰倍率标记在列表里仍然显示）。
- 只按 model id 匹配，不读 provider 的定价接口；表里没有的模型不显示任何倍率。
- 时区用 `Intl` 的 `Asia/Shanghai`；极老的 WebView 不认这个时区时会退回浏览器本地时间（那种环境会比北京时间差几个小时）。
- 不改变计费、不阻止你在高峰时段选错峰模型，只提示。

## 兼容性

针对 DSH `0.2.2-rc.3`，依赖 `conversation.input.model.label` 与 `conversation.input.model.options` 两个插槽。