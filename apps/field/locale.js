'use strict'
;(()=>{
 const dictionary={
 '从文件选择':'Choose a local file','文件只在本机读取。请删除姓名、联系方式、客户资料和未授权内容。':'Read locally. Remove names, contact details, customer information and unauthorized text.',
 '手动填写单次案例':'Manually enter one case','采用本人填写的判断':'Use my own statements','无法可靠去重时':'Without reliable deduplication','确认可靠去重后的补试上限':'Retry limit with reliable deduplication','查询失败和买方禁止补试的例外':'Lookup failure and zero-retry exceptions','已本地导入':'Imported locally','尚未授权':'Consent pending','请核对后逐句选择，未选片段不参与提炼。':'Review and select only the authorized statements.',
 '刷新订单记录':'Refresh orders','本机复验 ME 报告':'Verify ME report locally','A 单私密导入码 · 仅在本机解密':'Private A code for local decryption','任务、条款、领取和交付摘要一致':'Task, terms, claim and report verified',
 '模拟节点 · 测试数据':'Simulated node · test data','本机记录不一致，暂停操作':'Local mismatch. Stop and check.','签名或广播结果待核实，请勿重发':'Signature or broadcast uncertain. Do not resend.','正在向节点核对':'Checking chain records','本次查链未确认，请勿重发':'Unconfirmed. Do not resend.','交易及合约状态已核对':'Transaction and contract state checked',
 '尚无关联的交易记录。请先在可信买方终端导入并核对。':'No linked transaction. Import and verify in the trusted buyer terminal.','本地模拟订单 · 与 ME 交易分开统计':'Simulated orders · separate from ME','核对时间':'Checked','链上版本':'On-chain version','交易记录所列网络费':'Listed fee','剩余托管':'Remaining escrow','区块':'Block','本地版本':'Local version','请求到期':'Request expires','余额只统计模拟订单。测试网状态在订单页单列。':'Balances reflect simulations. Testnet status appears separately under Orders.',
 '请分句说明无法去重时的处理方式、能去重时的补试上限。发布后勾选的原句会加密保存在当前浏览器，只有明确授权的模型请求会发送所选片段。':'Describe both cases. Selected text is stored encrypted in this browser after publication. Only approved excerpts go to the model.',
 '核对发布授权':'Review publication consent','本地执行方':'Local runner','执行方测试地址':'Test runner address','仅限买家自用一次。不可组合、转售或训练。买家可见条款、评测摘要与自己的报告。所选原句保存在本机浏览器，规则交给本地服务执行。':'One personal use. No mixing, resale or training. Buyers see terms, evaluation summaries and their own reports. Excerpts stay in this browser. The local service runs the rule.',
 '本页面评审通过后在售约 24 小时，以实际到期时间为准。停售停止接单，撤回停用关联版本。已另行登记至测试网的版本需单独暂停。':'Listed for about 24 hours after approval. Retirement closes new sales. Withdrawal blocks linked versions. Pause any testnet listing separately.',
 '交付期限 15 分钟 · 验收期 10 分钟。拒收或超时可申请退款。价格不含链上网络费。':'Delivery in 15 minutes, review within 10 minutes. Claim a refund on rejection or timeout. Network fees are separate.',
 '同一故障下的两种处理':'Compare identical failures','以下为本机故障重放，没有向报名系统写入数据。':'Local replays only. No registration data was changed.','直接补发一次':'One blind retry','采用专家建议':'Expert advice','次写入':'writes','次提交':'submissions','次回查':'lookups','次响应丢失':'lost responses','可查到原记录':'record found','回查超时':'lookup timeout','待人工核实':'manual review','已停止':'stopped',
 '本次是报名写入遇到暂时性超时，最终是否成功仍未知。已知失败、查询超时或其他业务请勿下单。':'This registration write timed out temporarily and its outcome is unknown. Excludes known failures, read timeouts and other tasks.',
 '请确认这次任务适用写入超时模板':'Confirm the write timeout conditions first','报告示例与执行条件':'Sample report and terms','适用至':'Valid until','仅自用一次，不可组合、转售或训练。':'One personal use only. No mixing, resale or training.',
 '15 分钟交付，10 分钟验收。拒收、撤回或到期由买方申请退款。模拟订单无网络费。':'Delivery in 15 minutes, review within 10. Buyer requests refunds for rejection, withdrawal or timeout. Simulations incur no fees.',
 '示例 · 若不能可靠去重，先查询原记录。查不到结果时停止自动补发，交给人工核对。购买后可对比两组重放的写入次数。':'Sample · Without reliable deduplication, check the original record first. If unresolved, stop and escalate. Compare writes across two replays after purchase.',
 '本次条件':'Task conditions','剩余报价时间':'Quote expires in','已到期':'Expired','创建待签请求':'Prepare unsigned request','生成加密请求':'Create encrypted request','买方测试地址':'Buyer test wallet','正常成交':'Execute and settle','仅测试超时退款':'Timeout refund test only','撤销本机请求':'Cancel local request','显示或隐藏导入码':'Show or hide private code','复制私密导入码':'Copy private code','本机请求有效':'Local request active','本机已撤销':'Cancelled locally','订单状态已更新':'Order status refreshed','仅显示本机授权状态。链上结果请在操作端核对。':'Local consent only. Check chain receipts on the operator console.',
 '测试网与模拟订单分开。任务条件在浏览器加密，导入码只交给可信的本机买方操作员。该操作员可见任务。请勿发送至群聊。':'Separate from simulation. Conditions are encrypted in this browser. Share the private code only with a trusted buyer operator who can read the task. Never post it to a group.',
 '经验有出处，':'Trace the source.', '交付可复验。':'Verify each result.', '提交报名后超时，该回查、补试还是停止？用专家规则检验一次真实的判断。':'After a registration timeout, check, retry or stop? Evaluate an expert’s rule before relying on it.',
 '作者提炼经验 · 评审独立核对 · 买家选购与验收':'Capture a method, review it independently, then test a purchase.',
 '输入角色的一次性配对码':'One-time access code','由团队负责人单独发放':'Request a private invitation','小写字母开头，3 至 32 位':'3–32 characters, lowercase initial','至少 12 位':'12 characters minimum',
 '首次注册':'Register','登录':'Sign in','账号':'Account','密码':'Password','角色邀请码':'Role invitation','进入工作区 →':'Open workspace →','注册并进入':'Create account','找回密码':'Reset password','恢复码':'Reset code','设置新密码':'Set new password','通过控制台领取一次性恢复码':'Request a reset code from the operator',
 '写入超时检查':'Write timeout review','单次授权':'One use','无真实转账':'No real transfers','模拟结算':'Simulated payments','经验提炼':'Capture expertise','技能版本':'Releases','销售订单':'Sales','技能市场':'Marketplace','我的订单':'Orders','独立评审':'Independent review','用户中心':'Account','刷新':'Refresh','退出':'Sign out',
 '查看原始记录':'Inspect record','在售':'Active','待登记':'Prepared','待评审':'Pending review','已停售':'Retired','已到期':'Expired','已撤回':'Revoked','待验收':'Awaiting acceptance','执行中':'Running','已结算':'Settled','已退款':'Refunded','已托管':'In escrow',
 '选择本人经验':'Choose your own observations','报名提交超时检查':'Registration timeout review','报名提交超时，你会怎么处理？':'How do you handle a registration timeout?',
 '请分句说明无法去重时的处理方式、能去重时的补试上限。原文留在当前页面，只有明确授权的模型请求会发送所选片段。':'Describe both decisions in Chinese. Only explicitly approved excerpts may be sent to the model. The browser retains an encrypted source copy after release preparation.',
 '输入脱敏后的经验或使用示例':'Enter anonymized Chinese statements or use the example','检查并追问':'Find missing facts','追加回答并继续':'Add answer and continue','选择原句':'Select statements','填入虚构案例':'Use fictional example','本地提炼':'Extract locally','授权 Qwen 提炼':'Review and authorize Qwen','确认规则并试跑':'Confirm and run trial','授权登记并提交评审':'Authorize and request review','规则确认':'Check rule','试跑通过':'Trial passed','等待独立评审':'Awaiting review','单次价格':'Price per use','本机复算来源与版本':'Recompute source and version','清除本机来源副本':'Erase browser source copy','提交评审':'Submit review','继续登记':'Resume registration','紧急撤回':'Revoke','停售':'Retire',
 '同一经历改写或调价，请选择原来源。':'For changes to an existing case or price, select its original source.','新来源 · 确认与已有经历无关':'New unrelated case','修订来源':'Revise source','独立预期与实际一致':'Matches to independent expectations','提交前独立填写六种判断':'Record six decisions independently','不展示作者规则。请先根据本次案例的独立参照答案选择动作，再提交对照。每次写入可能已成功，前几次响应丢失。':'The method is hidden. Use your own reference answers before submitting. A write may have succeeded even if the reply was lost.',
 '可可靠去重':'Reliable deduplication','无法保证去重':'No reliable deduplication','买家上限':'Buyer limit','丢失':'Lost','次响应':'responses','回查超时':'Lookup timed out','无查询接口':'No lookup API','查不到记录':'No record found','独立选择':'Choose decision','先回查':'Check status','停止':'Stop','最多补试一次':'Retry at most once','最多补试两次':'Retry at most twice',
 '为这次超时选择处理方法':'Find a method for this timeout','可选 · 描述需求，系统将在本机提取条件':'Optional Chinese request · parsed locally. Or use the fields below.','搜索技能或作者':'Skill or author','预算上限':'Budget','优先级':'Priority','评测证据优先':'Evidence first','价格优先':'Lowest price','可靠去重':'Reliable deduplication','尚不清楚':'Unknown','允许补试':'Retry limit','解析需求':'Parse request','搜索并自动询价':'Search and quote','备选':'Alternative','推荐':'Recommended','作者':'Author','买家':'Buyer','专家':'Expert','评审':'Reviewer','评测通过':'Tests passed','样本有限':'Small sample','成交反馈':'Purchaser feedback','排序分':'Score','重新询价':'Refresh quote','报价有效至':'Valid until','确认购买并执行':'Confirm purchase and run','恢复原订单':'Resume original order','独立复验报告':'Verify report','签收并模拟放款':'Accept simulated payment','导出已签名凭证':'Export signed proof','有帮助':'Helpful','没有帮助':'Not helpful','拒收并退款':'Reject and refund','已评价':'Feedback recorded','本阶段截止':'Deadline','近期操作':'Recent activity','当前密码':'Current password','更新密码':'Change password','更改密码':'Change password','成功后所有已登录设备退出。':'All sessions will close.','暂无订单。订单确认后可在这里查看进度。':'No orders yet. Confirmed orders will appear here.',
 '测试网授权':'Testnet authorization','生成测试网授权':'Create testnet approval','作者测试地址':'Testnet author address','合约地址':'Contract address','已完成执行，复验报告后由你决定签收或退款':'Execution finished. Verify the report before accepting or refunding.',
 '订单':'Order','技能':'Skill','是':'Yes','否':'No','正在核对…':'Checking…','确认签收订单':'Accept order','并放款':'and release','模拟托管。任务恢复仅限原浏览器，清除数据会导致无法复验。允许领取后提交任务并执行？':'simulated escrow. Recovery requires this browser. Clearing data can prevent verification. Submit the task after claim and execute?',
 '锁定六项预期。通过则上架 24 小时，不通过会记录差异并停止销售。':'Lock all six answers? A pass lists the release for 24 hours. A failure records differences and prevents sale.',
 '确认退回本单托管金额？':'Refund the escrowed amount?','反馈每单一次，提交后计入排名？':'Submit the only rating for this order? It affects ranking.',
 '请输入服务端控制台的 Ed25519 公钥指纹。导出的文件包含买家任务和报告，请妥善保管。':'Enter the Ed25519 fingerprint from the server console. The file includes the buyer task and report. Keep it private.'
 }
 const originals=new WeakMap(),attrs=new WeakMap()
 const terms=Object.keys(dictionary).sort((a,b)=>b.length-a.length)
 let en=false
 const localize=s=>{
  if(!en||!s||!/[\u4e00-\u9fff]/.test(s))return s
  if(dictionary[s.trim()])return s.replace(s.trim(),dictionary[s.trim()])
  for(const t of terms)if(t.length>=2)s=s.split(t).join(dictionary[t])
  return s
 }
 const toggle=document.getElementById('language')
 const refresh=()=>{
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  let n
  while((n=walk.nextNode())){
   if(n.parentElement.closest('script,style,pre,code,textarea,#language,.original,#choose label,option:not([value])'))continue
   const prev=originals.get(n)
   const raw=prev?.value===n.data?prev.raw:n.data
   const value=localize(raw);originals.set(n,{raw,value})
   if(n.data!==value)n.data=value
  }
  for(const e of document.querySelectorAll('[placeholder]')){
   if(!attrs.has(e))attrs.set(e,e.placeholder)
   e.placeholder=localize(attrs.get(e))
  }
 }
 for(const name of ['confirm','prompt']){const orig=window[name].bind(window);window[name]=(msg,...args)=>orig(localize(msg),...args)}
 toggle.onclick=()=>{
  en=!en;document.documentElement.lang=en?'en':'zh-CN';toggle.textContent=en?'中文':'English';refresh()
 }
 new MutationObserver(()=>{if(en)refresh()}).observe(document.body,{childList:true,subtree:true})
})()
