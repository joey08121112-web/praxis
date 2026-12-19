#!/usr/bin/env node
// 管理员在可信主机核对账号 ID 与本机注册后执行。网页账号没有绑定数据源的权限。
import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { openAccounts, AccountError } from '../apps/inbox/src/accounts.mjs'
import { registeredSource } from '../packages/personal-agent/persome.mjs'

async function chooseOwner(accounts) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new AccountError('请在本机终端中操作。')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = await prompt.question('输入你在本机 Praxis 注册的账号名，不要输入密码。按回车取消。\n> ')
    if (!answer.trim()) return
    const owner = accounts.bindingAccount(answer)
    const confirm = await prompt.question('将本机主 Persome 来源绑定到「' + owner.username + '」（账号末尾 ' +
      owner.id.slice(-8) + '）。请核对归属，输入「绑定」继续，其他输入取消。\n> ')
    if (confirm.trim() === '绑定') return owner.id
  } finally { prompt.close() }
}

let [id, name, ...extra] = process.argv.slice(2)
const interactive = id === '--interactive' && !name
if (!interactive && (!/^[0-9a-f-]{36}$/.test(id) || !name || extra.length)) {
  console.error('用法：node scripts/bind-persome.mjs <Praxis 账号 ID> <persome 或 persome-名称 或 --remove>')
  process.exitCode = 1
} else {
  const data = resolve(process.env.PRAXIS_DATA || fileURLToPath(new URL('../.run/inbox', import.meta.url)))
  let accounts
  try {
    accounts = openAccounts(data)
    if (interactive) {
      id = await chooseOwner(accounts)
      name = 'persome'
    }
    if (!id) {
      console.log('已取消，没有修改记忆绑定。')
      process.exitCode = 2
    } else if (name === '--remove') {
      accounts.unbindSource(id)
      console.log('已解除该账号的 Persome 绑定。')
    } else {
      const source = await registeredSource(name)
      const current = accounts.binding(id)
      if (current?.fingerprint !== source.fingerprint) accounts.bindSource(id, source)
      console.log('绑定已就绪。请在「我的记忆」开启 Persome，再点「连接本机 Codex」。此操作没有读取记忆或保存草稿。')
    }
  } catch (error) {
    console.error(error instanceof AccountError ? error.message : '操作失败，请核对本机注册、独立的 PERSOME_ROOT 和数据目录权限。')
    process.exitCode = 1
  } finally { accounts?.close() }
}
