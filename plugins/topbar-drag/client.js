/**
 * 浏览器半：在 macOS 桌面端把顶栏的空白处变成窗口拖动区。
 *
 * DSH 已经给顶栏的根元素标了 `data-window-drag`，但其中一些包裹层
 * （标题右侧的操作区、插件页头部等）显式写了 `-webkit-app-region: no-drag`，
 * 于是这些包裹层里的按钮间隙和背景拖不动窗口。这里只把这些非交互的
 * 子元素恢复成 drag；按钮、链接、输入框、标签页以及原本的
 * `data-window-drag-exclude` / `[inert]` 区域仍走原来的 no-drag。
 *
 * 只作用于 macOS（html[data-platform='darwin']）且只在已有的
 * `[data-window-drag]` 顶栏行里生效，正文和弹层不受影响。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-topbar-drag',
  factory() {
    /** apply 时注入一次；插件卸载时移除。 */
    const STYLE_ID = 'local-topbar-drag-styles'

    /**
     * 交互元素及其后代保持可点。与 ui-web base.css 的交互元素列表一致，
     * 额外排除插件自己的 data-copy-version 点击区。
     */
    const INTERACTIVE = [
      'button',
      'a',
      'input',
      'select',
      'textarea',
      'summary',
      'label',
      'dialog',
      '[contenteditable]:not([contenteditable="false"])',
      '[tabindex]',
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[role="menu"]',
      '[role="listbox"]',
      '[role="tooltip"]',
      '[role="button"]',
      '[role="link"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="menuitemcheckbox"]',
      '[role="menuitemradio"]',
      '[role="option"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      '[role="slider"]',
      '[role="combobox"]',
      '[role="textbox"]',
      '[role="searchbox"]',
      '[role="spinbutton"]',
      '[role="treeitem"]',
      '[role="gridcell"]',
    ].join(', ')

    /**
     * `#root` 只在选择器里加一点特异性，压过各包的 CSS Modules 规则；
     * 不靠 !important，也不改动宿主自己的任何选择器。
     */
    const CSS = `
html[data-platform='darwin'] #root [data-window-drag] :not(
  ${INTERACTIVE},
  :where([data-window-drag]) :is(${INTERACTIVE}) *,
  [data-window-drag-exclude],
  [data-window-drag-exclude] *,
  [data-window-drag-recall],
  [data-window-drag-recall] *,
  [data-copy-version],
  [data-copy-version] *,
  [inert],
  [inert] *
) {
  -webkit-app-region: drag;
}

/* The current session title is plain text inside a context-menu trigger
   (span[tabindex]); let the text itself drag while the row keeps no-drag. */
html[data-platform='darwin'] #root header[data-window-drag] nav > span[tabindex] > span {
  -webkit-app-region: drag;
}

/* dsh-tool-todo-plus appends two full-viewport pointer-events:none layers to
   body. The host's body > :not(#root) no-drag rule makes those layers subtract
   the whole window from the draggable region (Chromium applies drag/no-drag
   rects in document order). Neutralize only those known overlay ids; real
   portals and menus keep their no-drag. */
html[data-platform='darwin'] body > #dsh-todo-plus-overlay {
  -webkit-app-region: initial !important;
}
`

    return {
      apply(ctx) {
        ctx.effect(() => {
          // 插件热更新时旧效果可能还没清理；直接替换同 id 的样式，避免旧规则残留。
          document.getElementById(STYLE_ID)?.remove()
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'topbar-drag: styles')
      },
    }
  },
})
