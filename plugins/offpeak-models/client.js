/**
 * 浏览器半：模型菜单里的「错峰」信息。
 *
 * - 模型行：阿里云 Token Plan 模型的 Credits 倍率，错峰价用绿色 + 叶子标记；
 *   只公布高峰倍率的模型（如 glm-5.3）只显示高峰倍率，不冒充错峰。
 * - 根菜单底部：一条常驻状态行，显示「05:06:21 后进入错峰折扣」或
 *   「错峰折扣中 · 02:13:09 后结束」，时间按北京时间计算，每秒刷新。
 * - 插件只读目录里的 provider / model id 与名称，不发请求、不改选择、
 *   不碰宿主 DOM；样式只用 --dsw-alias-* 主题 token，浅色/深色自动跟随。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-offpeak-models',
  factory(require) {
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement

    /** 本插件拥有的 locale 命名空间。 */
    const NS = 'offpeakModels'

    /** 样式表 id：apply 时注入一次，插件卸载时移除。 */
    const STYLE_ID = 'dshop-offpeak-styles'

    /* ------------------------------------------------------------------
     * 数据表：阿里云 Token Plan（百炼）模型的 Credits 倍率与错峰价。
     *
     * 只按 model id 匹配；改完存盘、刷新页面（⌘R）生效。
     *   rate            高峰时段倍率，纯展示用数字
     *   offPeakRate     错峰时段倍率；给了它就按「0.4× → 0.1×」显示
     *   offPeakDiscount 错峰折扣系数，0.4 = 按高峰价的 4 折计费（相对高峰倍率）
     * 给了 rate + offPeakDiscount 时，错峰倍率按 rate × 折扣算出来显示成倍率
     * （0.5 × 0.5 -> 0.25×），折扣口径写在 title 里；只有折扣、没有 rate 的
     * 才退回显示「夜间4折」。给了 offPeakRate 的直接用你填的数字。
     *
     * 没有配到的模型不显示倍率；没有错峰价的模型（如 glm-5.3）只显示高峰倍率。
     * 默认只对 bailian-tpp 生效：DeepSeek 官方路由也有同名 deepseek-v4* 模型，
     * 不限定提供方会把阿里云的价套到别人头上。换路由名时记得改这里。
     * ------------------------------------------------------------------ */
    const PROVIDERS = ['bailian-tpp'] // 留空 = 所有提供方（不推荐）
    const SCHEDULE = { timeZone: 'Asia/Shanghai', start: '22:00', end: '08:00' }
    const MODELS = {
      'qwen4-max': { rate: 0.4, offPeakRate: 0.1 },
      'qwen3.8-max': { offPeakDiscount: 0.4 },
      'qwen3.8-flash': { rate: 0.1, offPeakDiscount: 0.4 },
      'deepseek-v4.1-flash-1017': { rate: 0.1, offPeakDiscount: 0.5 },
      'deepseek-v4-pro': { rate: 0.5, offPeakDiscount: 0.5 },
      'glm-5.3': { rate: 0.8 },
      'glm-5.3-flash': { rate: 0.1 },
      'kimi-k3.1-pro': { rate: 1 },
      sonus: { rate: 8 },
      cantus: { rate: 4 },
    }
    /* ------------------------------ 数据表结束 ------------------------------ */

    const DAY = 86400

    /**
     * 把 'HH:MM' 解析成当天的秒数。
     * @param {string} text - 形如 '22:00' 的时刻。
     * @param {number} fallback - 解析失败时的兜底秒数。
     * @returns {number} 0~86399。
     */
    function clockSeconds(text, fallback) {
      const match = /^(\d{1,2}):(\d{2})$/.exec(String(text === undefined ? '' : text).trim())
      if (match === null) return fallback
      const hours = Number(match[1])
      const minutes = Number(match[2])
      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return fallback
      if (hours > 23 || minutes > 59) return fallback
      return hours * 3600 + minutes * 60
    }

    const START = clockSeconds(SCHEDULE.start, 22 * 3600)
    const END = clockSeconds(SCHEDULE.end, 8 * 3600)

    /**
     * 取指定时区当天已经过去的秒数；时区不可用时退回浏览器本地时间。
     * @param {Date} date - 时刻。
     * @returns {number} 0~86399。
     */
    function zonedSecond(date) {
      let hours = date.getHours()
      let minutes = date.getMinutes()
      let seconds = date.getSeconds()
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: SCHEDULE.timeZone,
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }).formatToParts(date)
        for (const part of parts) {
          if (part.type === 'hour') hours = Number(part.value) % 24
          else if (part.type === 'minute') minutes = Number(part.value)
          else if (part.type === 'second') seconds = Number(part.value)
        }
      } catch {
        /* 老的 Intl 不认这个时区时按本地时间算 */
      }
      if (![hours, minutes, seconds].every(Number.isFinite)) return 0
      return ((hours % 24) * 3600 + minutes * 60 + seconds) % DAY
    }

    /**
     * 判断某个时刻是否落在错峰时段；起止相同视为没有错峰。
     * @param {number} second - 当天秒数。
     * @returns {'peak'|'offpeak'} 时段。
     */
    function phaseOf(second) {
      if (START === END) return 'peak'
      const inside = START < END
        ? second >= START && second < END
        : second >= START || second < END
      return inside ? 'offpeak' : 'peak'
    }

    /**
     * 距离下一个时段边界的秒数：高峰算到错峰开始，错峰算到错峰结束。
     * @param {number} second - 当天秒数。
     * @returns {number} 1~86400。
     */
    function secondsToBoundary(second) {
      const target = phaseOf(second) === 'offpeak' ? END : START
      const delta = (target - second + DAY) % DAY
      return delta === 0 ? DAY : delta
    }

    /**
     * 把秒数格式化成 HH:MM:SS。
     * @param {number} total - 剩余秒数。
     * @returns {string} 定宽时间串。
     */
    function formatDuration(total) {
      const value = Math.max(0, Math.round(total))
      const pad = number => String(number).padStart(2, '0')
      return pad(Math.floor(value / 3600)) + ':' + pad(Math.floor((value % 3600) / 60)) + ':' + pad(value % 60)
    }

    /**
     * 倍率文案，例如 0.1 -> '0.1×'、8 -> '8×'。
     * @param {number} value - 倍率。
     * @returns {string} 展示用文本。
     */
    function formatMultiplier(value) {
      const rounded = Number(Number(value).toFixed(3))
      return String(rounded) + '×'
    }

    /**
     * 折扣文案：0.4 -> 中文 '4折'（付四成），英文 '60% off'（省六成）。
     * @param {number} value - 折扣系数。
     * @param {boolean} chinese - 是否用中文口径。
     * @returns {string} 展示用文本。
     */
    function formatDiscount(value, chinese) {
      if (chinese) {
        const zhe = Number((Number(value) * 10).toFixed(1))
        return String(zhe) + '折'
      }
      return Math.round((1 - Number(value)) * 100) + '% off'
    }

    /**
     * 找到某个模型的配置；提供方不在白名单里就当没配置。
     * @param {string} providerId - 目录里的提供方 id。
     * @param {string} modelId - 目录里的模型 id。
     * @returns {object|null} 配置项。
     */
    function entryOf(providerId, modelId) {
      if (PROVIDERS.length > 0 && PROVIDERS.indexOf(providerId) === -1) return null
      if (typeof modelId !== 'string') return null
      return Object.prototype.hasOwnProperty.call(MODELS, modelId) ? MODELS[modelId] : null
    }

    /**
     * 推导错峰价：显式倍率优先，否则用高峰倍率乘折扣；两者都不全时只给折扣。
     * @param {object|null} entry - 模型配置。
     * @returns {{rate?: number, discount?: number}|null} 错峰价，没有错峰价时为 null。
     */
    function offPeakOf(entry) {
      if (entry === null || entry === undefined) return null
      if (entry.offPeakRate !== undefined) return { rate: Number(entry.offPeakRate) }
      if (entry.offPeakDiscount === undefined) return null
      if (entry.rate !== undefined) return { rate: Number(entry.rate) * Number(entry.offPeakDiscount), discount: Number(entry.offPeakDiscount) }
      return { discount: Number(entry.offPeakDiscount) }
    }

    /**
     * 是否公布过错峰价（没有错峰价的模型不参与错峰提示）。
     * @param {object|null} entry - 模型配置。
     * @returns {boolean} 是否适用错峰。
     */
    function hasOffPeak(entry) {
      return offPeakOf(entry) !== null
    }

    /** 数据表里参与错峰的模型 id，倒计时行的元信息用。 */
    const OFFPEAK_MODELS = Object.keys(MODELS).filter(id => hasOffPeak(MODELS[id]))

    /** 叶子小图标：错峰标记。 */
    function Leaf(props) {
      return h('svg', {
        className: props && props.className ? props.className : 'dshop-leaf',
        viewBox: '0 0 12 12',
        'aria-hidden': true,
      },
      h('path', { d: 'M11 1C11 6.5 6.5 11 1 11 1 5.5 5.5 1 11 1Z', fill: 'currentColor' }),
      h('path', { d: 'M2 10C4.2 7.4 6.6 4.8 9.4 2.6', fill: 'none', stroke: 'var(--dshop-leaf-vein,#fff)', strokeWidth: '0.9', strokeLinecap: 'round', opacity: '0.55' }))
    }

    /** 时钟小图标：错峰倒数。 */
    function Clock() {
      return h('svg', { className: 'dshop-clock', viewBox: '0 0 16 16', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 6.1, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, opacity: '0.9' }),
        h('path', { d: 'M8 4.7V8l2.4 1.5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    /** 中文字典。 */
    const ZH = {
      'row.title': '错峰折扣',
      'row.active': '错峰折扣中',
      'row.meta': '北京时间 {range} · 错峰价按请求时间计',
      'row.aria': '{title}，{time} {suffix}。北京时间 {range}，错峰价按请求时间计',
      'count.until': '后进入',
      'count.left': '后结束',
      'rate.peak': '高峰时段倍率',
      'rate.off': '错峰时段（{range}）倍率',
      'rate.discount': '错峰时段（{range}）按 {discount} 收费',
    }

    /** 英文字典。 */
    const EN = {
      'row.title': 'Off-peak discount',
      'row.active': 'Off-peak discount active',
      'row.meta': '{range} Beijing time · off-peak price applies to when the request is sent',
      'row.aria': '{title}, {time} {suffix}. Off-peak window {range} Beijing time; pricing applies to when the request is sent',
      'count.until': 'to go',
      'count.left': 'left',
      'rate.peak': 'Peak-hour rate',
      'rate.off': 'Off-peak rate ({range})',
      'rate.discount': 'Off-peak ({range}): {discount} of the peak rate',
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const localeFace = ctx.locale
        const chinese = () => {
          try {
            const snapshot = localeFace && typeof localeFace.getLocale === 'function' ? localeFace.getLocale() : null
            if (snapshot && typeof snapshot.active === 'string') return snapshot.active.toLowerCase().indexOf('zh') === 0
          } catch {
            /* 读不到 locale 就按文档语言猜 */
          }
          const language = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang)
            || (typeof navigator !== 'undefined' && navigator.language)
            || ''
          return String(language).toLowerCase().indexOf('zh') === 0
        }

        /**
         * 取当前语言的文案并替换占位符。
         * @param {string} key - 字典键。
         * @param {object} [params] - 占位符替换值。
         * @returns {string} 文案。
         */
        function tr(key, params) {
          const en = EN[key] === undefined ? key : EN[key]
          const zh = ZH[key] === undefined ? key : ZH[key]
          let text = chinese() ? zh : en
          if (localeFace && typeof localeFace.resolveText === 'function') {
            try {
              text = localeFace.resolveText({ en, zh })
            } catch {
              /* 保留上面的语言判断结果 */
            }
          }
          if (params) {
            for (const name of Object.keys(params)) {
              text = text.split('{' + name + '}').join(String(params[name]))
            }
          }
          return text
        }

        /**
         * 宿主给出的模型角标文案（字符串或按语言 id 的字典）。
         * @param {object} badge - 目录角标。
         * @returns {string} 文案。
         */
        function badgeText(badge) {
          if (!badge || badge.text === undefined || badge.text === null) return ''
          if (typeof badge.text === 'string') return badge.text
          if (localeFace && typeof localeFace.resolveText === 'function') {
            try {
              return localeFace.resolveText(badge.text)
            } catch {
              /* 落回下面的兜底 */
            }
          }
          return String(badge.text.zh || badge.text.en || '')
        }

        const windowText = SCHEDULE.start + '–' + SCHEDULE.end

        /**
         * 单个模型行的标签：名称 + 目录角标 + 倍率 / 错峰价。
         * @param {object} props - 宿主给的 owner props。
         * @returns {object} React 节点。
         */
        function ModelLabel(props) {
          const provider = props && props.provider ? props.provider : null
          const model = props && props.model ? props.model : null
          const placement = props && props.placement
          const name = model && typeof model.name === 'string' && model.name !== '' ? model.name : (model && model.id ? model.id : '')
          const entry = entryOf(provider ? provider.id : '', model ? model.id : '')
          const badge = badgeText(model ? model.badge : null)
          const tone = model && model.badge && model.badge.tone ? model.badge.tone : 'neutral'

          // 宿主约定：trigger 里角标在名称前，菜单里在名称后。
          const badgeNode = badge === '' ? null : h('span', { className: 'dshop-badge is-' + tone }, badge)
          const nameNode = h('span', { className: 'dshop-name', title: name }, name)
          const head = h('span', { className: 'dshop-head' },
            placement === 'trigger' ? badgeNode : null,
            nameNode,
            placement === 'trigger' ? null : badgeNode)

          if (placement !== 'option' || entry === null) {
            return h('span', { className: 'dshop-label' }, head)
          }

          const rates = []
          if (entry.rate !== undefined) {
            rates.push(h('span', { key: 'rate', className: 'dshop-rate is-peak', title: tr('rate.peak') }, formatMultiplier(entry.rate)))
          }
          const off = offPeakOf(entry)
          if (off !== null) {
            const discount = off.discount === undefined ? null : formatDiscount(off.discount, chinese())
            const title = discount === null
              ? tr('rate.off', { range: windowText })
              : tr('rate.discount', { range: windowText, discount: discount })
            rates.push(h('span', { key: 'off', className: 'dshop-rate is-off', title },
              h(Leaf, { className: 'dshop-leaf' }),
              off.rate === undefined ? discount : formatMultiplier(off.rate)))
          }

          return h('span', { className: 'dshop-label is-option' }, head, rates.length === 0 ? null : h('span', { className: 'dshop-rates' }, rates))
        }

        /**
         * 根菜单底部的错峰状态行：现在是高峰还是错峰，以及还剩多久。
         * @returns {object|null} React 节点。
         */
        function Countdown() {
          const [now, setNow] = useState(() => Date.now())

          useEffect(() => {
            const timer = setInterval(() => setNow(Date.now()), 1000)
            return () => clearInterval(timer)
          }, [])

          if (OFFPEAK_MODELS.length === 0) return null

          const second = zonedSecond(new Date(now))
          const active = phaseOf(second) === 'offpeak'
          const remaining = formatDuration(secondsToBoundary(second))
          const title = active ? tr('row.active') : tr('row.title')
          const suffix = active ? tr('count.left') : tr('count.until')
          const meta = tr('row.meta', { range: windowText })
          // 宿主菜单是 role="menu"，group 是它允许的子角色；这一行不可聚焦，
          // 键盘导航只查 button[role=menuitem*]，所以箭头键会跳过它。
          return h('div', {
            className: 'dshop-row' + (active ? ' is-active' : ''),
            role: 'group',
            'aria-label': tr('row.aria', { title, time: remaining, suffix, range: windowText }),
          },
          h('span', { className: 'dshop-row-icon', 'aria-hidden': true }, active ? h(Leaf, { className: 'dshop-row-leaf' }) : h(Clock, null)),
          h('span', { className: 'dshop-row-main' },
            h('span', { className: 'dshop-row-line' },
              h('span', { className: 'dshop-row-title' }, title),
              h('span', { className: 'dshop-count' },
                h('span', { className: 'dshop-count-time' }, remaining),
                h('span', { className: 'dshop-count-suffix' }, suffix))),
            h('span', { className: 'dshop-row-meta' }, meta)))
        }

        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'offpeak-models: dictionaries')

        ctx.effect(() => {
          if (document.getElementById(STYLE_ID) !== null) return () => {}
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.textContent = cssText()
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'offpeak-models: styles')

        ctx.slots.inject('conversation.input.model.label', () => ctx.slots.register({
          name: 'conversation.input.model.label',
          locale: NS,
        }, ModelLabel))

        ctx.slots.inject('conversation.input.model.options', () => ctx.slots.register({
          name: 'conversation.input.model.options',
          id: 'offpeak-countdown',
          order: 20,
          locale: NS,
        }, Countdown))
      },
    }

    /**
     * 样式：全部走宿主主题 token；绿色只用于错峰信息本身。
     * 宿主给所有元素加了 corner-shape: superellipse(1.5)，这里不需要正圆。
     */
    function cssText() {
      return [
        '.dshop-label{--dshop-ink:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary));display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;white-space:nowrap}',
        '.dshop-label.is-option{width:100%}',
        '.dshop-head{display:inline-flex;align-items:center;gap:4px;min-width:0;flex:0 1 auto;overflow:hidden}',
        '.dshop-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.dshop-badge{flex:none;padding:0 5px;border-radius:5px;font-size:10px;line-height:15px;font-weight:600;letter-spacing:0}',
        '.dshop-badge.is-neutral{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-tertiary)}',
        '.dshop-badge.is-info{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent);color:var(--dsw-alias-state-business-primary)}',
        '.dshop-badge.is-success{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);color:var(--dsw-alias-state-success-primary)}',
        '.dshop-badge.is-warning{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 16%,transparent);color:var(--dsw-alias-state-warn-label)}',
        '.dshop-rates{display:inline-flex;align-items:center;gap:5px;flex:none;margin-left:auto;padding-left:8px}',
        '.dshop-rate{font-size:11px;line-height:15px;font-variant-numeric:tabular-nums;white-space:nowrap}',
        '.dshop-rate.is-peak{color:var(--dsw-alias-label-secondary)}',
        '.dshop-rate.is-off{display:inline-flex;align-items:center;gap:2px;color:var(--dshop-ink);font-weight:600}',
        '.dshop-leaf{width:11px;height:11px;flex:none;color:inherit}',
        '.dshop-row{--dshop-ink:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary));display:flex;align-items:flex-start;gap:7px;margin:3px 2px 2px;padding:7px 8px;border-radius:var(--dsw-radius-md);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dshop-ink)}',
        '.dshop-row.is-active{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 16%,transparent)}',
        '.dshop-row-icon{display:grid;place-items:center;width:16px;height:16px;margin-top:1px;flex:none}',
        '.dshop-clock{width:14px;height:14px}',
        '.dshop-row-leaf{width:13px;height:13px;color:inherit}',
        '.dshop-row-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}',
        '.dshop-row-line{display:flex;align-items:baseline;gap:8px;min-width:0}',
        '.dshop-row-title{font-size:12px;line-height:16px;font-weight:650}',
        '.dshop-count{display:inline-flex;align-items:baseline;gap:4px;margin-left:auto;flex:none;font-size:12px;line-height:16px;font-weight:600;font-variant-numeric:tabular-nums}',
        '.dshop-count-time{letter-spacing:.02em}',
        '.dshop-count-suffix{font-size:11px;font-weight:500;opacity:.85}',
        '.dshop-row-meta{font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary)}',
      ].join('\n')
    }
  },
})