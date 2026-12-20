// Companion for a supervised Praxis browser. An authenticated approval must
// exist in the owner's own account before the native app can request Touch ID.
export function attachCheckout(page,origin,wallet,notify=()=>{}) {
  let active=false
  const local=()=>!page.isClosed()&&new URL(page.url()).origin===origin
  const response=async r=>{
    if(active||!local()||r.status()!==200||r.request().method()!=='POST'||r.request().frame()!==page.mainFrame())return
    const u=new URL(r.url())
    const match=/^\/api\/shop\/([a-f0-9-]{36})\/decide$/.exec(u.pathname)
    if(u.origin!==origin||!match||u.search)return
    active=true
    try {
      const result=await r.json()
      if(result.id!==match[1]||result.status!=='approved'||result.reason==='existing'||
        result.kind!=='file'||result.lastKnownPhase!=='unpaid'||!result.orderId)return
      const order=result.orderId
      await page.waitForURL(origin+'/#/order/'+order,{timeout:15000})
      const valid=()=>local()&&page.url()===origin+'/#/order/'+order
      if(!valid())return
      notify({status:'approved',order})
      const receipt=await wallet.submit(order,'buy',valid)
      notify({status:'confirmed',order,receipt})
      if(valid())await page.reload({waitUntil:'domcontentloaded'})
    } catch(e) {
      notify({status:'stopped',cancelled:e.message.includes('Touch ID 已取消')})
      if(local())await page.evaluate(cancelled=>window.alert(cancelled?
        'Touch ID 已取消，本次未签名、未付款。':'签名或入块结果需要复核。请先查看原订单，勿重复付款。'),
        e.message.includes('Touch ID 已取消')).catch(()=>{})
    } finally {active=false}
  }
  page.on('response',response)
  page.once('close',()=>wallet.close())
  return ()=>page.off('response',response)
}

// For the dedicated window only. Keep all order fields and the original decision
// buttons. Avoid offering a second command while the native prompt is active.
export function touchWindow(origin) {
  if(location.origin!==origin||window!==window.top)return
  localStorage.setItem('praxis.language','zh')
  const onChange=()=>{
    const popup=document.querySelector('dialog[open] .shop-dialog')
    if(popup?.querySelector('.shop-offer')&&!popup.querySelector('[data-touch-hint]')){
      const note=document.createElement('p')
      note.dataset.touchHint='1'
      note.className='hint'
      note.textContent='文件订单批准后，请在本机 Touch ID 中核对金额和订单号。'
      popup.querySelector('footer')?.before(note)
    }
    const dialog=document.querySelector('dialog[open] .me-dialog')
    if(!dialog?.querySelector('.eyebrow')?.textContent.endsWith(' · buy'))return
    const command=dialog.querySelector('textarea[aria-label="med"]')?.closest('details')
    if(command) {
      const note=document.createElement('p')
      note.className='notice'
      note.textContent='在本机用 Touch ID 确认这笔订单。若取消或未出现提示，请核对原单状态。'
      command.replaceWith(note)
    }
  }
  new MutationObserver(onChange).observe(document,{childList:true,subtree:true})
}
