// 标准 A2A 1.0 客户端。发现卡和 JSON-RPC 只能指向指定的本机实例，避免将 Bearer 跟随重定向。
import { ClientFactory, DefaultAgentCardResolver, JsonRpcTransportFactory } from '@a2a-js/sdk/client'
import { SendMessageRequest, Task, ListTasksRequest, ListTasksResponse } from '@a2a-js/sdk'
import { randomUUID } from 'node:crypto'

export function localOrigin(origin) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) || new URL(origin).origin !== origin) throw Error('只连接本机 Studio')
  return origin
}
export async function a2a(origin, token) {
  localOrigin(origin)
  const scoped = (suffix, auth) => async (url, options = {}) => {
    if (String(url) !== origin + suffix) throw Error('Agent Card 接口地址不符')
    const headers = new Headers(options.headers)
    if (auth) headers.set('Authorization', 'Bearer ' + token)
    headers.set('A2A-Version', '1.0')
    return fetch(url, { ...options, headers, redirect: 'error', signal: AbortSignal.timeout(12_000) })
  }
  const factory = new ClientFactory({
    cardResolver: new DefaultAgentCardResolver({ fetchImpl: scoped('/.well-known/agent-card.json', false) }),
    transports: [new JsonRpcTransportFactory({ fetchImpl: scoped('/a2a/v1', true) })]
  })
  const client = await factory.createFromUrl(origin)
  return {
    async send(data, { taskId, contextId, messageId = randomUUID() } = {}) {
      const params = SendMessageRequest.fromJSON({ message: {
        messageId, role: 'ROLE_USER', taskId, contextId, parts: [{ mediaType: 'application/json', data }]
      } })
      return Task.toJSON(await client.sendMessage(params))
    },
    async claim(task) {
      const { orderId, inputHash } = task.metadata
      return this.send({ action: 'claim', orderId, inputHash },
        { taskId: task.id, contextId: task.contextId, messageId: 'claim-' + task.id })
    },
    async get(id) { return Task.toJSON(await client.getTask({ id })) },
    async list(options = {}) {
      // proto-JSON 省略默认值。调用方仍应能遍历空列表。
      return { tasks: [], totalSize: 0, nextPageToken: '', ...ListTasksResponse.toJSON(await client.listTasks(ListTasksRequest.fromJSON(options))) }
    },
    async cancel(id) { return Task.toJSON(await client.cancelTask({ id })) }
  }
}

export async function queryMarket(origin, token, data) {
  const response = await fetch(localOrigin(origin) + '/agent/search', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(data), redirect: 'error', signal: AbortSignal.timeout(4000)
  })
  if (!response.ok) throw Error('未取得市场数据，请检查授权或查询条件')
  return response.json()
}
