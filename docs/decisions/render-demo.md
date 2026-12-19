# Render 免费体验版

发布日期和实际网址以 Render 控制台为准。本文件记录运行方式和验收条件。

## 一次部署

1. 用有权访问私有仓库的账号打开 [Render 部署入口](https://render.com/deploy?repo=https://github.com/joey08121112-web/praxis/tree/render-demo)。如果 Render 没有 GitHub 权限，选择仅授权 `joey08121112-web/praxis`。保留仓库私有设置。
2. 在 Blueprint 页面确认分支 `render-demo`，配置文件 `render.yaml`。预览应只创建一个新加坡区域的 Free Web Service，无付费磁盘、数据库或模型。已有同名服务时先核对归属，避免替换其他应用。
3. 部署成功后，打开控制台给出的 HTTPS 地址。先用虚构资料和独立测试密码注册，再从「能力市场」选择示例商品。需要展示两个用户时，用另一个浏览器的独立会话登录买方。
4. 代码推送不会自动更新当前服务。要更新时，在 Render 中手动部署该分支的最新提交。可在服务的 Events 页面回滚到已验证的构建。每次重启都会使用空白数据库，回滚不会恢复账号或订单。演示结束后可在控制台暂停服务。

## 选择和边界

- 单实例 Node 24 同时提供页面和业务 API，复用 Studio 和 SQLite。发布能力需要由服务端经内部 MCP 交给 Inbox 留档。自动交付通过内部 A2A 完成。省去 Field 页面和单独的公网草稿箱，避免跳转到访客自己的本机地址。
- 只有 `scripts/render-demo.mjs` 在 Render 提供站点域名时才会对外监听。公网入口校验站点 Host、写入请求的同源 Origin 和业务路径。进程控制、Persome、外部客户端授权、模型追问等入口关闭。本机启动器及内部服务仍只监听回环地址。健康检查 `GET /healthz` 只反馈 Studio 和 Inbox 是否响应。
- 服务器每次启动创建空白临时目录，正常退出时清理。免费服务会休眠，首次唤醒可能较慢。账号、笔记、采访、草稿和订单会写入服务器，运行期间服务管理员有文件访问权。发布说明对其他账号可见，订单双方能查看问题与交付结果。只使用虚构内容，勿填真实信息、工作资料或常用密码。不要上传本机 `.run/`、环境文件、数据库或钱包材料。
- 本版保留规则采访、个人 Skill、示例市场与跨账号模拟交易。没有接入真实钱包，不广播交易。单实例全站每分钟最多 20 次注册请求、30 次购买或派单请求、1800 次业务 API 请求，同时最多两个购买或派单操作。适合小规模演示，仍有共享限额被耗尽和数据丢失的风险。正式上线前需另行设计用户验证、反滥用、数据保存与备份恢复。
- [Render 免费实例限制](https://render.com/docs/free)和[站点环境变量](https://render.com/docs/environment-variables)由平台维护。

## 验收

在仓库根目录执行 `npm ci --omit=dev` 和 `npm run demo:render`，本地默认打开地址为 `http://127.0.0.1:10000`。不需要设置平台环境变量。停止进程后数据清空。

```sh
node --test apps/studio/test/online-demo.test.mjs
node --test tests/e2e/online-demo.test.mjs
node scripts/smoke-render.mjs http://127.0.0.1:10000
```

最后一条也可指定已获准测试的演示站 HTTPS 根地址。它会创建随机测试账号，完成采访、示例商品购买和签收并退出登录。账号和模拟订单会保留到实例重启。只检查存活状态时，用 `GET /healthz` 即可，无需创建账号。
