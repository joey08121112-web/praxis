import { api } from '../api.js'
import { h, btn, dialog, toast, confirmBox } from '../ui.js'
import { encryptExperience, decryptExperience } from '../experience.js'

const password = () => h('input', { type:'password', autocomplete:'new-password', minlength:14, maxlength:256 })
const label = (name, control) => h('label',{class:'field'},h('span',{},name),control)
function download(data, name) {
  const a = h('a',{download:name, href:URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))})
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export function backup(c) {
  return btn('导出加密经验包',() => dialog(close => {
    const pass = password(), again = password(), notice = h('p',{role:'alert',class:'note'})
    const save = btn('加密并下载',async () => {
      notice.textContent = ''
      if (pass.value.trim().length < 14 || pass.value !== again.value) {
        notice.textContent = '请两次输入相同的独立口令，至少 14 个字符。'
        return
      }
      const secret = pass.value
      pass.value = again.value = ''
      try {
        const data = await api('capabilities/'+c.id+'/archive',{confirmed:true, revision:c.versions.at(-1).v, passport:c.listing?.passport ?? null})
        const encrypted = await encryptExperience(data,secret)
        if (!save.isConnected) return
        download(encrypted,'praxis-experience-'+c.id+'.json')
        close(true)
        toast('已加密，可在「隐私设置」中打开核对')
      } catch (e) { notice.textContent = e.message }
    },{kind:'primary'})
    return h('div',{class:'dlg'},h('h2',{},'仅在本机打包'),
      h('p',{class:'muted'},'将保存这项能力的判断规则、案例、校准和版本记录。在售时还包含当前发布快照、授权答复和校验盐。请勿发送给买家或上传到链上。'),
      label('独立备份口令',pass), label('再次输入备份口令',again),
      h('p',{class:'note'},'请使用独立长口令并妥善保管。口令只在当前浏览器内使用，遗失后无法找回。'),
      notice,h('footer',{},btn('取消',()=>close(),{kind:'quiet'}),save))
  }),{small:true})
}

export function openBackup() {
  return btn('打开加密经验包',() => dialog(close => {
    const pass = password(), file = h('input',{type:'file',accept:'.json'}), result = h('div',{role:'status'})
    const read = btn('本机解密',async () => {
      result.replaceChildren()
      const chosen = file.files[0]
      if (!chosen || chosen.size > 12*1024*1024) { result.textContent = '请选择有效的经验包文件'; return }
      const secret = pass.value
      pass.value = ''
      try {
        const data = await decryptExperience(JSON.parse(await chosen.text()),secret)
        if (!read.isConnected) return
        result.replaceChildren(h('p',{},'已核对文件完整性。'+data.capability.name.slice(0,100)),
          btn('保存可读副本',async () => {
            if (!await confirmBox('保存未加密的副本？','文件含私人规则与案例，仅应保存在可信位置。',{ok:'保存副本'})) return
            download(data,'praxis-private-experience.json')
            close(true)
          },{small:true}))
      } catch { result.textContent = '无法打开经验包，请核对口令和文件完整性。' }
    },{kind:'primary'})
    return h('div',{class:'dlg'},h('h2',{},'在浏览器中打开'),
      h('p',{class:'muted'},'文件和口令不会提交给服务器。只核对与导出，不会覆盖现有数据或恢复交易授权。'),
      label('经验包 JSON 文件',file),label('备份口令',pass),result,h('footer',{},btn('关闭',()=>close(),{kind:'quiet'}),read))
  }),{small:true})
}
