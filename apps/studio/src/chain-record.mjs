// Public examples under docs/deployments/. Each lookup fetches live ME data.
import { WASM_SHA256 } from '../../../packages/exchange/local-vm.mjs'
import { PLAIN, skillExample } from '../../../packages/exchange/testnet.mjs'

const REST = 'https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/'
const tx = (step, signer, hash, height) => ({ step, signer, hash, height, url: REST + hash })

export const CHAIN_RECORD = {
  network: 'mechain_400-1', name: 'Meta Earth 测试网', denom: 'umec', unit: '1 MEC = 100,000,000 umec',
  contract: { version: '1.2.0', codeId: 199, checksum: '7fd72f025a58f99d2b53db1a1befaf296a02039fd743fde378b1b2b5b82f5d7c',
    plain: PLAIN,
    skill: skillExample.contract, admin: null },
  local: { wasmSha256: WASM_SHA256, broadcast: false },
  skillExample: { buyer: 'me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu', orderId: '1dfbfed768b94bbcace244ea009ab20a' },
  examples: [
    { status: 'completed', buyer: 'me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu', orderId: '94516f4de20749928095080392dc74a9' },
    { status: 'refunded', buyer: 'me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu', orderId: '342dbb8dcc1a4b3aa2010e8c38b327d9' }
  ],
  transactions: [
    tx('上传合约代码 code 199', '作者', '7EC014A3CB7E1BD6801692F463A72D575388A15053B1A1485CB4BFC3C3CF8D43', 5928012),
    tx('创建合约实例（无管理员，不可升级）', '作者', 'F5A269022B11902C40933CE7F1C64B43C375F3666B5AE75CF5AFE926D4B4BFC7', 5928062),
    tx('publish 登记版本，价格 0.35 MEC', '作者', '6DF213078C993DFED741E15B2FD30E1381408882D16DAA8A357AA6B5360A301B', 5928179),
    tx('订单一 buy：0.35 MEC 进入托管', '买家', '214B1983ECD4012974265BB4BB689C66B74EE492BB8B509C9BA57595813ABA76', 5928194),
    tx('订单一 claim：单次许可 1 → 0', '作者', 'DCB3FA59556597532509D3C845FE93579340C0C2358314F408D7C6A1594F7478', 5928255),
    tx('订单一 deliver：登记交付摘要', '作者', 'CCB79F2DD94261BC9D1C91F0B2DA2CBF6A785E9BC398F081EDCF6A4A7E2713D3', 5928260),
    tx('订单一 accept：放款给作者', '买家', 'C4007016ED59E56A466A4698D744A0E9648AFB66B0DE0E8CB212D33414F9BBE2', 5928267),
    tx('订单二 buy：0.35 MEC 进入托管', '买家', '05DFC5E227658B122724DE8F1F314CBCC256086AC6712CE4D77503808F5F4288', 5928271),
    tx('订单二 refund：全额退回买家', '买家', '9233D198D9B0F814EE11BEE59B332C5197EA656BAD3D991B869D4F703AD6F901', 5928276)
  ]
}
