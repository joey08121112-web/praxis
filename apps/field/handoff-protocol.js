'use strict'
// Praxis 草稿箱 → Field 跨窗口交接协议。
// 收发两端各持一份字节相同的副本，canonical 原件在本文件，测试保证一致。
// 副本位置：apps/field/handoff-protocol.js、apps/inbox/web/handoff-protocol.js
// 协议细节与演进方向见 docs/decisions/why-local-window-handoff.md
;(function (global) {
  const PROTOCOL = 'praxis.request.v1'
  // 正式端口：Field 18761 / 草稿箱 18762。测试启动器在临时副本中替换这两个常量。
  const FIELD_ORIGIN = 'http://127.0.0.1:18761'
  const INBOX_ORIGIN = 'http://127.0.0.1:18762'
  const WINDOW_MS = 120000

  let cancelSend = () => {}

  global.PraxisHandoff = {
    PROTOCOL,
    FIELD_ORIGIN,
    INBOX_ORIGIN,
    WINDOW_MS,

    // ---------- 发送端（草稿箱） ----------
    // draft：当前展示的草稿对象；deps 注入宿主页钩子 { current, $, message, api }。
    sendToField(draft, deps) {
      const { current, $, message, api } = deps
      if (draft !== current() || !draft.check.canRequestExport || !$('confirm').checked) return
      const id = crypto.randomUUID()
      const target = window.open(FIELD_ORIGIN + '/#praxis=' + id, '_blank')
      if (!target) return message('请允许本机弹出新窗口，或导出文件手动导入。')
      const deadline = Date.now() + WINDOW_MS
      let port
      let ended = false
      let sent = false
      const timer = setTimeout(() => finish(sent ? '尚未收到回执，请先查看 Field。' : '接收已超时，会话已取消。'), WINDOW_MS)
      const finish = status => {
        if (ended) return
        ended = true
        clearTimeout(timer)
        window.removeEventListener('message', receive)
        if (port) port.close()
        cancelSend = () => {}
        $('confirm').checked = false
        $('sendField').disabled = true
        $('download').disabled = true
        if (status) message(status)
      }
      async function receive(e) {
        if (e.origin !== FIELD_ORIGIN || e.source !== target || e.data?.type !== PROTOCOL ||
            e.data.id !== id || e.ports.length !== 1 || Date.now() >= deadline) return
        window.removeEventListener('message', receive)
        port = e.ports[0]
        try {
          const { draftId, revision } = draft
          const { markdown } = await onlyExport(draft, api)
          if (ended) return
          if (Date.now() >= deadline || draft !== current() || !$('confirm').checked ||
              markdown !== draft.preview || target.closed) throw Error('核对已失效，请刷新草稿。')
          port.onmessage = event => finish(event.data === 'imported'
            ? 'Field 已接收四句。请在作者页逐句核对，尚未登记或上架。'
            : 'Field 未导入，请查看作者页提示。')
          port.postMessage({ markdown })
          sent = true
        } catch (error) {
          port.postMessage({ refused: true })
          finish(error.message)
        }
      }
      cancelSend = finish
      $('sendField').disabled = true
      window.addEventListener('message', receive)
      message('等待在 Field 作者页接收。取消勾选可停止尚未发送的内容。')
    },

    cancel() { cancelSend() },

    // ---------- 接收端（Field 作者页） ----------
    // 页面加载时调用：读取地址栏一次性编号并立即清除，返回是否存在待接收请求。
    consumeHandoffId() {
      const match = /^#praxis=([0-9a-f-]{36})$/.exec(location.hash)?.[1]
      if (match) history.replaceState(null, '', '/')
      const had = !!match
      this._id = match || this._id
      return had
    },

    hasPendingHandoff() {
      return !!this._id
    },

    // 登出或清空作者页状态时调用。
    resetHandoff() {
      this._id = null
    },

    // 在容器中创建「接收草稿箱的四句」按钮。
    // deps: { button, api, assert, $, readSource, reset, raw, snapshot }
    mountReceiveButton(container, deps) {
      if (!this.hasPendingHandoff() || !window.opener) return null
      const { button, api, assert, $, readSource, reset, raw, snapshot } = deps
      const receive = button(container, '接收草稿箱的四句', async () => {
        const initial = snapshot(), account = initial.address
        const unchanged = () => raw.isConnected &&
          snapshot().rev === initial.rev && !raw.value &&
          snapshot().role === 'author' && snapshot().address === account &&
          snapshot().tab === '经验提炼'
        assert(!raw.value, '当前草稿已有内容。请先保存并清空，原文与勾选已保留。')
        const active = await api('/hub/account')
        assert(unchanged() && active.role === 'author' && active.address === account, '作者或内容已改变，请重新核对。')
        const id = this._id
        this._id = null
        assert(id && window.opener && !window.opener.closed, '请从草稿箱重新发起。')
        receive.disabled = true
        const { port1, port2 } = new MessageChannel()
        let timer
        try {
          const response = new Promise((resolve, reject) => {
            port1.onmessage = e => resolve(e.data)
            timer = setTimeout(() => reject(Error('接收超时，请回到草稿箱重新发起。')), 8000)
          })
          window.opener.postMessage({ type: PROTOCOL, id }, INBOX_ORIGIN, [port2])
          window.opener = null
          const data = await response
          assert(typeof data?.markdown === 'string' && Object.keys(data).length === 1, '草稿版本或授权已失效，请回到草稿箱刷新。')
          const md = data.markdown
          assert(md.length < 256 && templateRe.test(md), '仅接收报名超时模板的四条判断。')
          const result = await readSource(new File([md], 'praxis.md', { type: 'text/markdown' }))
          assert(unchanged() && result.parts.length === 4, '页面或内容已改变，未替换现有草稿。')
          reset()
          raw.value = result.text
          $('fileHint').textContent = '已接收草稿箱的四句 · 仅在当前页。请核对来源，点击「选择原句」。'
          receive.remove()
          port1.postMessage('imported')
          return '尚未授权提炼或出售。同一经历请先选择原来源。'
        } catch (error) {
          port1.postMessage({ refused: true })
          throw error
        } finally {
          clearTimeout(timer)
          port1.close()
        }
      })
      receive.id = 'receiveDraft'
      return receive
    }
  }

  // 只有与预览逐字一致的四句才允许跨窗口传输。
  function onlyExport(draft, api) {
    return api('export', { draftId: draft.draftId, revision: draft.revision, confirmed: true })
  }

  const templateRe = /^不能可靠去重时先查原报名状态。\n能可靠去重时最多补试[12]次。\n回查超时停止并转人工。\n买家禁止补试就停止。\n$/
})(globalThis)
