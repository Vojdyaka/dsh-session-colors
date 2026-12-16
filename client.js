/**
 * Client half of the chat-colors bundle.
 *
 * - Registers a colored dot in `sidebar.session.row.leading` for colored chats
 *   whose row is idle (the row itself replaces that cell with its status dot
 *   while a session is running, waiting, unread, or failed).
 * - Tints the running spinner of a colored chat with a per-row CSS rule keyed
 *   on the row's `data-row-key` attribute. Only `ongoing` is tinted; all other
 *   status dots keep their semantic DSH colors.
 * - Adds "Цвет" with a color submenu to the Session context menu ("..." button
 *   and right-click), using the public ctx.contextMenus service. The submenu
 *   offers ten preset colors plus a custom '#rrggbb' color dialog.
 * - Persists the map through the host route /api/session-colors.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-colors',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    // Presets keep stable names so existing session-colors.json files stay valid.
    const PRESETS = [
      { key: 'red', hex: '#ef4444', order: 1 },
      { key: 'orange', hex: '#f97316', order: 2 },
      { key: 'yellow', hex: '#eab308', order: 3 },
      { key: 'green', hex: '#1a8a4b', order: 4 },
      { key: 'teal', hex: '#14b8a6', order: 5 },
      { key: 'sky', hex: '#0ea5e9', order: 6 },
      { key: 'blue', hex: '#3b82f6', order: 7 },
      { key: 'purple', hex: '#8b5cf6', order: 8 },
      { key: 'pink', hex: '#ec4899', order: 9 },
      { key: 'gray', hex: '#6b7280', order: 10 },
    ]
    const PRESET_MAP = Object.fromEntries(PRESETS.map((preset) => [preset.key, preset]))
    const CUSTOM_ICON_KEY = 'session-colors:custom'
    const HEX_COLOR = /^#[0-9a-f]{6}$/i
    const ROUTE = '/api/session-colors'
    const NS = 'session-colors'

    const normalizeHex = (value) => {
      if (typeof value !== 'string') return null
      const trimmed = value.trim()
      return HEX_COLOR.test(trimmed) ? trimmed.toLowerCase() : null
    }
    const isPreset = (value) => typeof value === 'string' && Object.hasOwn(PRESET_MAP, value)
    const isColor = (value) => isPreset(value) || normalizeHex(value) !== null
    const colorHex = (value) => isPreset(value) ? PRESET_MAP[value].hex : normalizeHex(value)
    const dictionaries = {
      en: {
        color: 'Color',
        red: 'Red',
        orange: 'Orange',
        yellow: 'Yellow',
        green: 'Dark green',
        teal: 'Teal',
        sky: 'Sky blue',
        blue: 'Blue',
        purple: 'Purple',
        pink: 'Pink',
        gray: 'Gray',
        custom: 'Custom color…',
        customTitle: 'Custom chat color',
        customApply: 'Apply',
        customCancel: 'Cancel',
        customInvalid: 'Enter a color as #RRGGBB',
        none: 'No color',
        saveFailed: 'Could not save the chat color',
      },
      ru: {
        color: 'Цвет',
        red: 'Красный',
        orange: 'Оранжевый',
        yellow: 'Жёлтый',
        green: 'Тёмно-зелёный',
        teal: 'Бирюзовый',
        sky: 'Голубой',
        blue: 'Синий',
        purple: 'Фиолетовый',
        pink: 'Розовый',
        gray: 'Серый',
        custom: 'Свой цвет…',
        customTitle: 'Свой цвет чата',
        customApply: 'Применить',
        customCancel: 'Отмена',
        customInvalid: 'Введите цвет в формате #RRGGBB',
        none: 'Без цвета',
        saveFailed: 'Не удалось сохранить цвет чата',
      },
    }

    // ---------- shared color store ----------
    let colors = Object.freeze({})
    const listeners = new Set()
    const subscribe = (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
    const getColors = () => colors
    const publish = (next) => {
      colors = Object.freeze(next)
      for (const listener of Array.from(listeners)) listener()
    }

    function readColor(sessionId) {
      const value = colors[sessionId]
      if (isPreset(value)) return value
      return normalizeHex(value)
    }

    function normalizeColor(value) {
      if (value === null) return null
      if (isPreset(value)) return value
      return normalizeHex(value)
    }

    async function loadColors() {
      try {
        const response = await fetch(ROUTE, { cache: 'no-store', credentials: 'same-origin' })
        if (!response.ok) return
        const data = await response.json()
        const source = data && typeof data === 'object' && data.colors && typeof data.colors === 'object'
          ? data.colors
          : {}
        const clean = {}
        for (const [sessionId, color] of Object.entries(source)) {
          if (typeof sessionId === 'string' && sessionId.length > 0 && isColor(color)) {
            clean[sessionId] = isPreset(color) ? color : normalizeHex(color)
          }
        }
        publish(clean)
      } catch (error) {
        console.error('[session-colors] load failed', error)
      }
    }

    async function saveColor(sessionId, color) {
      const normalized = normalizeColor(color)
      const previous = { ...colors }
      const next = { ...colors }
      if (normalized === null) delete next[sessionId]
      else next[sessionId] = normalized
      publish(next)
      try {
        const response = await fetch(ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ sessionId, color: normalized }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
      } catch (error) {
        // Roll back only if this attempt is still the latest choice for the chat,
        // so a slower failed request cannot overwrite a newer successful one.
        const optimistic = normalized === null ? undefined : normalized
        if (colors[sessionId] === optimistic) {
          const reverted = { ...colors }
          if (previous[sessionId] === undefined) delete reverted[sessionId]
          else reverted[sessionId] = previous[sessionId]
          publish(reverted)
        }
        console.error('[session-colors] save failed', error)
        throw error
      }
    }

    function useSessionColor(sessionId) {
      const snapshot = React.useSyncExternalStore(subscribe, getColors, getColors)
      const value = snapshot[sessionId]
      if (isPreset(value)) return value
      return normalizeHex(value)
    }

    // ---------- components ----------
    function ColorDot({ sessionId }) {
      const color = useSessionColor(sessionId)
      const hex = color === null ? null : colorHex(color)
      if (hex === null) return null
      return h('span', {
        'aria-hidden': 'true',
        style: {
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 10, height: 10, flex: 'none',
        },
      }, h('span', {
        style: { display: 'block', width: 6, height: 6, borderRadius: '50%', background: hex },
      }))
    }

    function menuIcon(color) {
      return function SessionColorMenuIcon() {
        return h('span', {
          'aria-hidden': 'true',
          style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 16, height: 16 },
        }, h('span', {
          style: { display: 'block', width: 8, height: 8, borderRadius: '50%', background: colorHex(color) },
        }))
      }
    }

    function NoColorIcon() {
      return h('span', {
        'aria-hidden': 'true',
        style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 16, height: 16 },
      }, h('span', {
        style: {
          display: 'block', width: 8, height: 8, boxSizing: 'border-box', borderRadius: '50%',
          border: '1.5px solid var(--dsw-alias-border-l2)',
        },
      }))
    }

    function CustomColorIcon(props) {
      const requested = props && props.icon && typeof props.icon.src === 'string'
        ? normalizeHex(props.icon.src)
        : null
      return h('span', {
        'aria-hidden': 'true',
        style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 16, height: 16 },
      }, h('span', {
        style: {
          display: 'block', width: 8, height: 8, borderRadius: '50%',
          background: requested || 'conic-gradient(#ef4444, #f97316, #eab308, #22c55e, #3b82f6, #8b5cf6, #ef4444)',
        },
      }))
    }

    // DSH's native `row.pinned` marker lives in the row's resting-details cell.
    // The CSS-module hash changes between builds, but the local class name
    // `pinIndicator` and the role="img" stay part of the rendered marker.
    function isPinnedRow(row) {
      return Boolean(row.querySelector(':scope > span > [role="img"][class*="pinIndicator"]'))
    }

    // Color assignments are stored in a plain object. Its insertion order is
    // the order in which chats were first colored (recoloring keeps the slot).
    // Use that order for the unpinned colored queue below the pinned block.
    function getColorRanks(map) {
      const ranks = new Map()
      for (const sessionId of Object.keys(map)) {
        if (isColor(map[sessionId])) ranks.set(sessionId, ranks.size + 1)
      }
      return ranks
    }

    function buildStyleText(map) {
      // The sidebar renders session rows inside HoverCard wrapper spans. Making
      // the list/group containers flex columns lets CSS `order` move colored
      // unpinned chats below the pinned block without moving React-owned DOM
      // nodes. Pinned and blank rows keep the native order (0).
      const rules = [
        '[role="tree"]:has(> span > [data-row-key^="session:"]) { display: flex; flex-direction: column; }',
        '[role="tree"] div[style*="--dsh-workspace-indent"] { display: flex; flex-direction: column; }',
        // Uncolored unpinned rows go after the colored unpinned queue.
        '[role="tree"] span:has(> [data-row-key^="session:"]) { order: 20000000; }',
        // A colored chat must never enter or reorder the native pinned block.
        '[role="tree"] span:has(> [data-row-key^="session:"] [role="img"][class*="pinIndicator"]) { order: 0; }',
        // The blank/new-session row has no trailing status spans and stays on top.
        '[role="tree"] span:has(> [data-row-key^="session:"]):not(:has(> [data-row-key] > span:nth-child(3))) { order: 0; }',
        '[role="tree"] [data-row-key^="overflow:"] { order: 999999999; }',
      ]
      let rank = 0
      for (const [sessionId, color] of Object.entries(map)) {
        const hex = colorHex(color)
        if (hex === null) continue
        rank += 1
        const rowKey = JSON.stringify(`session:${sessionId}`)
        rules.push(`[data-row-key=${rowKey}] [data-state="ongoing"] { color: ${hex} !important; }`)
        // Only unpinned rows take the colored-queue order; a pinned row keeps
        // its native position in the leading block.
        rules.push(`[role="tree"] span:has(> [data-row-key=${rowKey}]:not(:has([role="img"][class*="pinIndicator"]))) { order: ${rank} !important; }`)
      }
      return rules.join('\n')
    }

    // ---------- immediate row ordering ----------
    // The stylesheet alone depends on Chromium re-evaluating :has() after a
    // freshly-created color rule is injected. Setting the order directly on the
    // non-React-owned HoverCard wrapper makes a newly colored unpinned chat
    // move to the colored queue on the same tick, and keeps it there when
    // React adds or rewrites rows.
    const BASE_ORDER = 20000000
    const BLANK_ORDER = 0
    const PINNED_ORDER = 0
    let orderFrame = null

    function syncRowOrder() {
      if (typeof document === 'undefined') return
      const ranks = getColorRanks(colors)
      const treeRows = document.querySelectorAll('[role="tree"] [data-row-key^="session:"]')
      for (const row of treeRows) {
        const wrapper = row.parentElement
        if (!wrapper || wrapper.tagName !== 'SPAN') continue
        const key = row.getAttribute('data-row-key') || ''
        const sessionId = key.slice('session:'.length)
        if (isPinnedRow(row)) {
          wrapper.style.setProperty('order', String(PINNED_ORDER), 'important')
        } else if (!row.querySelector(':scope > span:nth-child(3)')) {
          wrapper.style.setProperty('order', String(BLANK_ORDER), 'important')
        } else if (ranks.has(sessionId)) {
          wrapper.style.setProperty('order', String(ranks.get(sessionId)), 'important')
        } else {
          wrapper.style.setProperty('order', String(BASE_ORDER), 'important')
        }
      }
    }

    function scheduleRowOrder() {
      if (orderFrame !== null) return
      if (typeof requestAnimationFrame !== 'function') {
        syncRowOrder()
        return
      }
      orderFrame = requestAnimationFrame(() => {
        orderFrame = null
        syncRowOrder()
      })
    }

    // ---------- custom color dialog ----------
    function openCustomColorDialog(sessionId, current, t) {
      if (typeof document === 'undefined' || !document.body) return
      const stale = document.querySelector('[data-dsh-session-colors-dialog]')
      if (stale) stale.remove()

      const overlay = document.createElement('div')
      overlay.setAttribute('data-dsh-session-colors-dialog', '')
      overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-mask-1, rgba(0,0,0,.45));'

      const panel = document.createElement('div')
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-modal', 'true')
      panel.style.cssText = 'box-sizing:border-box;width:300px;padding:16px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2, #3f3f3f);background:var(--dsw-alias-bg-layer-2, #242424);color:var(--dsw-alias-label-primary, #e8e8e8);box-shadow:0 12px 32px rgba(0,0,0,.35);font:13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;'

      const title = document.createElement('div')
      title.textContent = t('customTitle')
      title.style.cssText = 'font-weight:600;margin-bottom:12px;'

      const row = document.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;gap:8px;'

      const picker = document.createElement('input')
      picker.type = 'color'
      picker.value = colorHex(current) || '#3b82f6'
      picker.setAttribute('aria-label', t('customTitle'))
      picker.style.cssText = 'width:40px;height:32px;padding:0;border:1px solid var(--dsw-alias-border-l2, #3f3f3f);border-radius:8px;background:transparent;cursor:pointer;flex:none;'

      const text = document.createElement('input')
      text.type = 'text'
      text.value = picker.value
      text.placeholder = '#RRGGBB'
      text.maxLength = 7
      text.spellcheck = false
      text.style.cssText = 'flex:1;min-width:0;height:32px;box-sizing:border-box;padding:0 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2, #3f3f3f);background:var(--dsw-alias-bg-layer-1, #1a1a1a);color:inherit;font:inherit;'

      const error = document.createElement('div')
      error.setAttribute('role', 'alert')
      error.style.cssText = 'min-height:16px;margin-top:6px;font-size:12px;color:var(--dsw-alias-state-error-primary, #ef4444);'

      const buttons = document.createElement('div')
      buttons.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:4px;'

      const cancel = document.createElement('button')
      cancel.type = 'button'
      cancel.textContent = t('customCancel')
      cancel.style.cssText = 'border:1px solid var(--dsw-alias-border-l2, #3f3f3f);background:transparent;color:inherit;border-radius:8px;padding:5px 12px;cursor:pointer;font:inherit;'

      const applyButton = document.createElement('button')
      applyButton.type = 'button'
      applyButton.textContent = t('customApply')
      applyButton.style.cssText = 'border:none;background:var(--dsw-alias-brand-primary, #3b82f6);color:var(--dsw-alias-label-on-color, #fff);border-radius:8px;padding:5px 12px;cursor:pointer;font:inherit;'

      const parseInput = () => {
        let value = text.value.trim()
        if (!value.startsWith('#')) value = `#${value}`
        return normalizeHex(value)
      }

      const close = () => {
        overlay.removeEventListener('keydown', onKeydown)
        overlay.remove()
      }

      const apply = () => {
        const hex = parseInput()
        if (hex === null) {
          error.textContent = t('customInvalid')
          text.focus()
          return
        }
        error.textContent = ''
        applyButton.disabled = true
        saveColor(sessionId, hex).then(close, () => {
          error.textContent = t('saveFailed')
          applyButton.disabled = false
        })
      }

      const onKeydown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        } else if (event.key === 'Enter' && event.target !== cancel) {
          event.preventDefault()
          apply()
        }
      }

      picker.addEventListener('input', () => {
        text.value = picker.value
        error.textContent = ''
      })
      text.addEventListener('input', () => {
        const hex = parseInput()
        if (hex !== null) {
          picker.value = hex
          error.textContent = ''
        }
      })
      cancel.addEventListener('click', close)
      applyButton.addEventListener('click', apply)
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close()
      })
      overlay.addEventListener('keydown', onKeydown)

      row.append(picker, text)
      buttons.append(cancel, applyButton)
      panel.append(title, row, error, buttons)
      overlay.append(panel)
      document.body.append(overlay)
      text.focus()
      text.select()
    }

    // ---------- plugin entry ----------
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, dictionaries), 'session-colors: locale')
      const t = ctx.locale.bind(NS)

      ctx.effect(() => {
        const style = document.createElement('style')
        style.setAttribute('data-dsh-session-colors', '')
        document.head.appendChild(style)
        const render = () => {
          style.textContent = buildStyleText(getColors())
          syncRowOrder()
        }
        render()
        const unsubscribe = subscribe(render)
        const observer = new MutationObserver((records) => {
          for (const record of records) {
            const target = record.target
            const element = target && target.nodeType === 1 ? target : target && target.parentElement
            if (element && element.closest && element.closest('[role="tree"]')) {
              scheduleRowOrder()
              return
            }
            for (const node of record.addedNodes) {
              if (node && node.nodeType === 1
                && (node.matches?.('[role="tree"]') || node.querySelector?.('[role="tree"]'))) {
                scheduleRowOrder()
                return
              }
            }
          }
        })
        observer.observe(document.body, { childList: true, subtree: true })
        scheduleRowOrder()
        return () => {
          unsubscribe()
          observer.disconnect()
          if (orderFrame !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(orderFrame)
            orderFrame = null
          }
          style.remove()
        }
      }, 'session-colors: style')

      ctx.slots.inject('sidebar.session.row.leading', () => ctx.slots.register({
        name: 'sidebar.session.row.leading',
        id: 'session-colors-dot',
        order: 5,
      }, ColorDot))

      for (const preset of PRESETS) {
        ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: `session-colors:${preset.key}`,
        }, menuIcon(preset.key)))
      }
      ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
        name: 'contextMenu.icon',
        key: CUSTOM_ICON_KEY,
      }, CustomColorIcon))
      ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
        name: 'contextMenu.icon',
        key: 'session-colors:none',
      }, NoColorIcon))

      ctx.effect(() => ctx.contextMenus.register({
        id: 'session-colors',
        target: 'session',
        order: 260,
        resolve(target) {
          const current = readColor(target.sessionId)
          const presetAction = (preset) => ({
            id: preset.key,
            label: t(preset.key),
            icon: { key: `session-colors:${preset.key}` },
            failureLabel: t('saveFailed'),
            run: () => saveColor(target.sessionId, preset.key),
          })
          const currentIcon = current === null
            ? { key: 'session-colors:none' }
            : isPreset(current)
              ? { key: `session-colors:${current}` }
              : { key: CUSTOM_ICON_KEY, src: current }
          const currentLabel = current === null
            ? t('color')
            : `${t('color')}: ${isPreset(current) ? t(current) : current}`
          const children = PRESETS.map(presetAction)
          children.push({
            id: 'custom',
            label: t('custom'),
            icon: {
              key: CUSTOM_ICON_KEY,
              ...(current !== null && !isPreset(current) ? { src: current } : {}),
            },
            separatorBefore: true,
            failureLabel: t('saveFailed'),
            run: () => {
              openCustomColorDialog(target.sessionId, current, t)
            },
          })
          children.push({
            id: 'none',
            label: t('none'),
            icon: { key: 'session-colors:none' },
            separatorBefore: true,
            disabled: current === null,
            failureLabel: t('saveFailed'),
            run: () => saveColor(target.sessionId, null),
          })
          return [{
            id: 'color',
            label: currentLabel,
            icon: currentIcon,
            children,
          }]
        },
      }), 'session-colors: menu')

      ctx.effect(() => {
        void loadColors()
      }, 'session-colors: load')
    }

    return {
      inject: ['slots', 'locale', 'contextMenus'],
      apply,
    }
  },
})
