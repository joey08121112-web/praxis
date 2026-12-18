'use strict'
const token=location.hash.slice(1)
history.replaceState(null,'','/')
const $=id=>document.getElementById(id)
const make=(name,value)=>{const el=document.createElement(name);el.textContent=value;return el}
const labels=['生成测试钱包','读取构建产物','上传 Wasm','核实代码 ID','实例化合约','核实合约地址','导入作者授权版本','或生成虚构案例','登记技能','六题独立评审','签署评审结果','购买 A · 成交单','购买 B · 超时单','执行者领取 A','执行并保存报告','交付 A','买方复验并签收 A','到期退款 B','核对成交与退款记录','普通停售','紧急暂停','按步骤回查','补录已广播哈希','拒收或退款 A']
const captions={0:'01   测试账户与合约',6:'02   技能发布与评审',11:'03   订单 · B 单仅用于可选的超时退款演练',19:'04   下架与恢复 · 按需执行'}
let pending=false,seen=''
async function api(path,op,group){
 const r=await fetch(path,{method:op?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:op?JSON.stringify([op,group]):undefined})
 if(!r.ok)throw Error()
 return r.json()
}
async function update(){
 if(pending)return
 try{
  const s=await api('/status')
  if(pending)return
  $('status').textContent=s.busy?'请在本机终端继续，完成前不会再次提交。':s.last||'已连接本机。请从上到下操作，交易哈希须单独核验。'
  if(JSON.stringify(s)===seen)return
  seen=JSON.stringify(s)
  $('roles').replaceChildren(...[...s.roles,['contract',s.contract]].map(([k,v])=>make('code',k+'   '+(v||'未配置'))))
  const selector=$('group')
  selector.replaceChildren(...s.groups.map(g=>new Option((g.id==='legacy'?'初始组':g.id.slice(0,10))+' · '+({empty:'空组',staged:'待交易',pending:'需跟进',closed:'已核终态'})[g.state]+' '+g.items.join(' / '),g.id)))
  selector.value=s.group;selector.disabled=s.busy
  const info=s.groups.find(g=>g.id===s.group)
  $('groupinfo').textContent=s.group+(info?.price?' · '+info.price+' umec / 单':'')
  const switchTo=async op=>{
   if(pending||s.busy)return
   pending=true
   try{await api('/group',op,s.group)}catch{$('status').textContent='订单组发生变化，请刷新后核对。'}
   finally{pending=false;seen='';update()}
  }
  selector.onchange=()=>switchTo(selector.value)
  $('newGroup').disabled=s.busy
  $('newGroup').onclick=()=>switchTo('new')
  $('steps').replaceChildren()
  let grid
  s.items.forEach(([k,state,h,receipt],i)=>{
   if(captions[i]){$('steps').append(make('h2',captions[i]));grid=make('section','');$('steps').append(grid)}
   const el=make('article',''),btn=make('button',labels[i]),tag=make('span',({purged:'私有副本已清理',interrupted:'执行中断，禁止重跑，请查单或到期退款',skip:'单笔模式跳过',ready:'已记录',new:'',pending:'待查链',unknown:'待核实',checked:'已核'})[state])
   if(['ready','checked'].includes(state))tag.className='ok'
   btn.disabled=s.busy||state!=='new'
   btn.onclick=async()=>{
    if(pending||!confirm('提交到本机终端执行「'+labels[i]+'」？请核对费用和角色。'))return
    pending=true;btn.disabled=true
    try{await api('/run',k,s.group)}catch{$('status').textContent='请求状态未知，先核查本机记录。'}finally{pending=false;seen='';update()}
   }
   el.append(tag,btn,make('code',k))
   btn.setAttribute('aria-label',labels[i]+' / '+k)
   if(k==='reconcile'&&s.comparison){
    const x=s.comparison
    el.append(make('p',x.consistent?'余额变化与本组流水一致':'余额待核实。请检查代付手续费及其他交易。'))
    for(const d of x.deltas||[])el.append(make('code',d.role+' · 预计 '+d.expected+' · 实际 '+d.observed+' umec'))
   }
   if(h)el.append(make('code',h))
   if(receipt?.height)el.append(make('code','区块 '+receipt.height))
   if(receipt?.id){
    el.append(make('code','订单 '+receipt.id),make('code','订单金额 '+receipt.price+' umec · '+receipt.state))
    const fee=receipt.fee?.length?receipt.fee.map(x=>x.amount+' '+x.denom).join(' + '):receipt.fee?'未列币种金额':'待查'
    el.append(make('code','交易记录所列网络费 '+fee))
   }
   grid.append(el)
  })
 }catch{$('status').textContent='未登录或服务已断开，请从启动窗口重新打开完整链接。'}
}
update();setInterval(update,3000)
