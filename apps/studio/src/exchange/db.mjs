// 用户工作区和 A2A 网关各自连接同一个交易库。只有用户工作区能在同一事务写私有版本。
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { initContract } from './settlement.mjs'

export function attachExchange(db, dir) {
  const file = join(dir, 'exchange.sqlite')
  const st = lstatSync(file, { throwIfNoEntry: false })
  if (st && (!st.isFile() || st.uid !== process.getuid() || st.nlink !== 1 || st.mode & 0o077)) throw Error('交易库文件权限异常')
  db.prepare('ATTACH DATABASE ? AS venue').run(file)
  db.exec('PRAGMA venue.secure_delete=ON; PRAGMA venue.synchronous=FULL;')
  // SQLite 多文件提交需要磁盘主库与回滚日志。网关只写 venue，个人操作同时写两个库。
  for (const schema of ['main', 'venue']) {
    const mode = db.prepare('PRAGMA ' + schema + '.journal_mode').get().journal_mode
    if (!['delete', 'truncate', 'persist', 'memory'].includes(mode)) throw Error('请使用 SQLite 回滚日志')
  }
}

export function openGateway(dir) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON;')
  attachExchange(db, dir)
  db.exec(`
    CREATE TABLE IF NOT EXISTS venue.offers (
      id TEXT PRIMARY KEY, seller TEXT NOT NULL, passport TEXT UNIQUE NOT NULL, terms TEXT NOT NULL, listed TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS venue.by_seller ON offers(seller);
    CREATE TABLE IF NOT EXISTS venue.tasks (
      id TEXT PRIMARY KEY, context TEXT UNIQUE NOT NULL, buyer TEXT NOT NULL, client TEXT NOT NULL,
      seller TEXT NOT NULL, item TEXT NOT NULL, passport TEXT NOT NULL, expires INTEGER NOT NULL,
      quote TEXT NOT NULL, canceled INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS venue.by_client ON tasks(buyer,client,expires);
    CREATE INDEX IF NOT EXISTS venue.by_expiry ON tasks(expires);
    CREATE TABLE IF NOT EXISTS venue.orders (
      id TEXT PRIMARY KEY, task TEXT UNIQUE NOT NULL REFERENCES tasks(id), buyer TEXT NOT NULL,
      seller TEXT NOT NULL, item TEXT NOT NULL, status TEXT NOT NULL, updated TEXT NOT NULL,
      body TEXT NOT NULL, CHECK (seller != buyer), CHECK(status IN ('escrow','delivered','completed','refunded'))
    );
    CREATE INDEX IF NOT EXISTS venue.purchases ON orders(buyer,updated);
    CREATE INDEX IF NOT EXISTS venue.sales ON orders(seller,updated);
    CREATE INDEX IF NOT EXISTS venue.by_item ON orders(item,status);
    CREATE TABLE IF NOT EXISTS venue.messages (
      principal TEXT NOT NULL, message TEXT NOT NULL, request TEXT NOT NULL, task TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      PRIMARY KEY (principal,message)
    );
    CREATE INDEX IF NOT EXISTS venue.by_task ON messages(task);
  `)
  atomic(db, () => initContract(db))
  return db
}

export function atomic(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    if (value?.then) throw Error('交易事务只允许同步操作')
    db.exec('COMMIT')
    return value
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
