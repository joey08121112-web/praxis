// Only for the existing ME testnet file keyring. No import, export or new wallet.
// The operating system mediates each use of a sealed session via Touch ID.
import AppKit
import Foundation
import CryptoKit
import LocalAuthentication
import Darwin

enum Failure: Error { case denied, invalid, cli, unavailable }
let chain = "mechain_400-1"
let contract = "me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt"
let dir = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let binary = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("go/bin/med")
let ring = dir.appendingPathComponent("med")
let keyring = URL(fileURLWithPath:ProcessInfo.processInfo.environment["PRAXIS_ME_KEYRING_DIR"] ?? "",isDirectory:true)
typealias Object = [String:Any]
struct Envelope {
    let handle, peer, ciphertext, executable:Data
    let address:String
}
func require(_ value:Bool) throws { if !value { throw Failure.invalid } }
func parse(_ data:Data) throws -> Object {
    guard let o=try JSONSerialization.jsonObject(with:data) as? Object else { throw Failure.invalid }
    return o
}
func med(_ args:[String],_ input:Data=Data()) throws -> Data {
    let child=Process(), stdin=Pipe(), stdout=Pipe()
    child.executableURL=binary
    child.environment=["HOME":dir.path,"PATH":"/usr/bin:/bin"]
    child.arguments=args+["--home",ring.path,"--keyring-dir",keyring.path,"--keyring-backend","file","--output","json"]
    child.standardInput=stdin
    child.standardOutput=stdout
    child.standardError=FileHandle.nullDevice
    try child.run()
    if !input.isEmpty { try stdin.fileHandleForWriting.write(contentsOf:input) }
    try stdin.fileHandleForWriting.close()
    let data=stdout.fileHandleForReading.readDataToEndOfFile()
    child.waitUntilExit()
    guard child.terminationStatus==0 else { throw Failure.cli }
    return data
}
func executableHash() throws -> Data {
    Data(SHA256.hash(data:try Data(contentsOf:binary,options:.mappedIfSafe)))
}
func derive(_ s:SharedSecret,_ address:String)->SymmetricKey {
    s.hkdfDerivedSymmetricKey(using:SHA256.self,salt:Data(chain.utf8),sharedInfo:Data(address.utf8),outputByteCount:32)
}
let sellerAccount = CommandLine.arguments.count == 4 && CommandLine.arguments[1]=="pair" ? CommandLine.arguments[2] : nil
func initialize(_ addr:String) throws -> Envelope {
    try require(!keyring.path.isEmpty)
    guard let acl=SecAccessControlCreateWithFlags(nil,kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        [.biometryCurrentSet,.privateKeyUsage],nil) else { throw Failure.unavailable }
    let device=try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl:acl)
    let peer=P256.KeyAgreement.PrivateKey()
    let shared=try peer.sharedSecretFromKeyAgreement(with:device.publicKey)
    let hash=try executableHash()
    let app=NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.activate(ignoringOtherApps:true)
    let alert=NSAlert()
    alert.messageText="Praxis 本机钱包 · 连接 ME 测试网"
    let pairInfo=sellerAccount.map{"\n另许可联调卖家 "+$0+" 仅上架与交付授权。"} ?? ""
    alert.informativeText="账户 "+addr+pairInfo+"\n\n输入上次在终端给 med 签名时使用的口令。该口令可解锁同一密钥环中的其他账户。连接期间由本机安全隔区保护，每次新签名需 Touch ID。关闭本次连接后失效。\n\n此处只接受 med 文件密钥环口令，请勿输入助记词或私钥。"
    let field=NSSecureTextField(frame:NSRect(x:0,y:0,width:360,height:28))
    field.placeholderString="上次 Enter keyring passphrase 所用的口令"
    alert.accessoryView=field
    alert.window.initialFirstResponder=field
    alert.addButton(withTitle:"仅连接本次")
    alert.addButton(withTitle:"取消")
    guard alert.runModal() == .alertFirstButtonReturn else {throw Failure.denied}
    var secret=Data(field.stringValue.utf8)
    field.stringValue=""
    defer {secret.resetBytes(in:0..<secret.count)}
    try require(!secret.isEmpty && !secret.contains(10) && !secret.contains(13))
    secret.append(10)
    let info=try parse(med(["keys","show",addr],secret))
    try require(info["address"] as? String==addr)
    guard let combined=try AES.GCM.seal(secret,using:derive(shared,addr),authenticating:hash).combined else { throw Failure.invalid }
    return Envelope(handle:device.dataRepresentation,peer:peer.publicKey.x963Representation,
                    ciphertext:combined,executable:hash,address:addr)
}
func unlock(_ e:Envelope,_ reason:String) throws -> Data {
    try require(try executableHash()==e.executable)
    let context=LAContext()
    context.localizedFallbackTitle=""
    context.touchIDAuthenticationAllowableReuseDuration=0
    context.localizedReason=reason
    defer {context.invalidate()}
    let device=try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation:e.handle,authenticationContext:context)
    let peer=try P256.KeyAgreement.PublicKey(x963Representation:e.peer)
    let shared:SharedSecret
    do { shared=try device.sharedSecretFromKeyAgreement(with:peer) } catch {throw Failure.denied}
    return try AES.GCM.open(AES.GCM.SealedBox(combined:e.ciphertext),using:derive(shared,e.address),authenticating:e.executable)
}
func describe(_ tx:Object,_ owner:String,_ seller:Bool) throws -> String {
    guard let body=tx["body"] as? Object,let msgs=body["messages"] as? [Object],let first=msgs.first,
          let auth=tx["auth_info"] as? Object,let fee=auth["fee"] as? Object else {throw Failure.invalid}
    try require(fee["amount"] as? [[String:String]] == [["denom":"umec","amount":"50000"]] && fee["gas_limit"] as? String == "1000000")
    try require((fee["granter"] as? String ?? "").isEmpty && (fee["payer"] as? String ?? "").isEmpty)
    let prefix="Praxis · ME 测试网 · "+String(owner.suffix(7))+" · 费 0.0005 MEC\n"
    if msgs.count==1,first["@type"] as? String=="/cosmwasm.wasm.v1.MsgExecuteContract" {
        try require(first["sender"] as? String==owner && first["contract"] as? String==contract)
        guard let m=first["msg"] as? Object,m.count==1 else {throw Failure.invalid}
        if seller {
            guard let pub=m["publish"] as? Object,pub["price"] as? String=="1000000",
                  let version=pub["version"] as? String,version.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,
                  let coins=first["funds"] as? [Object],coins.isEmpty else {throw Failure.invalid}
            return prefix+"卖方上架 · 单价 0.01 MEC · 版本 …"+version.suffix(8)
        }
        guard let buy=m["buy"] as? Object,
              let id=buy["id"] as? String,id.range(of:"^[0-9a-f]{32}$",options:.regularExpression) != nil,
              let seller=buy["author"] as? String,seller.range(of:"^me1[a-z0-9]{38}$",options:.regularExpression) != nil,
              let funds=first["funds"] as? [[String:String]],funds.count==1,funds[0]["denom"]=="umec",
              let amount=Int(funds[0]["amount"] ?? ""),(1...1000).contains(amount/1000000),amount%1000000==0 else {throw Failure.invalid}
        return prefix+"仅本单托管 "+String(format:"%.2f",Double(amount)/1e8)+" MEC，卖家 …"+seller.suffix(8)+"，订单 …"+id.suffix(8)
    }
    guard msgs.count==2,first["@type"] as? String=="/cosmos.authz.v1beta1.MsgGrant",
          msgs[1]["@type"] as? String=="/cosmos.feegrant.v1beta1.MsgGrantAllowance",
          first["granter"] as? String==owner,let delegate=first["grantee"] as? String,
          msgs[1]["grantee"] as? String==delegate,msgs[1]["granter"] as? String==owner,
          let grant=first["grant"] as? Object,let end=grant["expiration"] as? String,
          let authz=grant["authorization"] as? Object,authz["@type"] as? String=="/cosmwasm.wasm.v1.ContractExecutionAuthorization",
          let grants=authz["grants"] as? [Object],grants.count==1,grants[0]["contract"] as? String==contract,
          let filter=grants[0]["filter"] as? Object,filter["@type"] as? String=="/cosmwasm.wasm.v1.AcceptedMessageKeysFilter",
          filter["keys"] as? [String]==(seller ? ["claim","deliver"] : ["buy"]),let limit=grants[0]["limit"] as? Object,
          let outer=msgs[1]["allowance"] as? Object,outer["@type"] as? String=="/cosmos.feegrant.v1beta1.AllowedMsgAllowance",
          outer["allowed_messages"] as? [String]==["/cosmos.authz.v1beta1.MsgExec"],
          let basic=outer["allowance"] as? Object,basic["@type"] as? String=="/cosmos.feegrant.v1beta1.BasicAllowance",
          basic["expiration"] as? String==end,let cap=basic["spend_limit"] as? [[String:String]],
          cap.count==1,cap[0]["denom"]=="umec",let fees=Int(cap[0]["amount"] ?? ""),(50000...5000000).contains(fees) else {throw Failure.invalid}
    if seller {
        try require(limit["@type"] as? String=="/cosmwasm.wasm.v1.MaxCallsLimit" && limit["remaining"] as? String=="4" && fees==200000)
        return prefix+"仅领单、交付共 4 次 · 代付费 0.002 MEC · 受托 …"+delegate.suffix(8)+" · 至 "+end
    }
    guard limit["@type"] as? String=="/cosmwasm.wasm.v1.MaxFundsLimit",
          let funds=limit["amounts"] as? [[String:String]],funds.count==1,funds[0]["denom"]=="umec",
          let n=Int(funds[0]["amount"] ?? ""),(1000000...10000000000).contains(n),n%1000000==0 else {throw Failure.invalid}
    return prefix+String(format:"仅购买 %.2f MEC，代付费上限 %.4f MEC",Double(n)/1e8,Double(fees)/1e8)+"，受托 …"+delegate.suffix(8)+"，至 "+end
}
func sign(_ e:Envelope,_ req:Object) throws -> Data {
    guard let draft=req["draft"] as? String,draft.count<12000,Data(base64Encoded:draft) != nil,
          let seq=req["sequence"] as? String,UInt64(seq) != nil,let account=req["number"] as? String,UInt64(account) != nil else {throw Failure.invalid}
    let raw=try med(["tx","decode",draft])
    let tx=try parse(raw)
    guard let owner=req["owner"] as? String,owner==e.address || owner==sellerAccount else {throw Failure.invalid}
    let reason=try describe(tx,owner,owner==sellerAccount || CommandLine.arguments[1]=="seller")
    // JSONSerialization can reorder CosmWasm object keys. Sign the unmodified
    // med decode result. Re-encoding the parsed preview changes the signed bytes.
    guard let auth=tx["auth_info"] as? Object,let signers=auth["signer_infos"] as? [Object],
          signers.isEmpty else {throw Failure.invalid}
    let doc=raw
    let path=dir.appendingPathComponent(UUID().uuidString+".json")
    defer {try? FileManager.default.removeItem(at:path)}
    var password=try unlock(e,reason)
    defer {password.resetBytes(in:0..<password.count)}
    try doc.write(to:path,options:.withoutOverwriting)
    let signedURL=dir.appendingPathComponent(UUID().uuidString+".json")
    defer {try? FileManager.default.removeItem(at:signedURL)}
    _=try med(["tx","sign",path.path,"--output-document",signedURL.path,"--from",owner,"--chain-id",chain,"--offline","--account-number",account,"--sequence",seq,"--sign-mode","direct"],password)
    return try med(["tx","encode",signedURL.path])
}
umask(0o077)
signal(SIGPIPE,SIG_IGN)
do {
    let ctx=LAContext()
    guard SecureEnclave.isAvailable,ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics,error:nil),ctx.biometryType == .touchID else {throw Failure.unavailable}
    let addr=CommandLine.arguments.last ?? ""
    try require(addr.range(of:"^me1[a-z0-9]{38}$",options:.regularExpression) != nil)
    try require(ProcessInfo.processInfo.environment["PRAXIS_ME_KEYRING_DIR"]?.hasPrefix("/") == true)
    if CommandLine.arguments[1]=="preview" {
        print(try describe(parse(FileHandle.standardInput.readDataToEndOfFile()),addr,CommandLine.arguments[2]=="seller"))
        exit(0)
    }
    if let seller=sellerAccount { try require(seller != addr && seller.range(of:"^me1[a-z0-9]{38}$",options:.regularExpression) != nil) }
    let e=try autoreleasepool { try initialize(addr) }
    print("connected")
    fflush(stdout)
    while let line=readLine() {
        do {
            guard line.utf8.count<16000 else {throw Failure.invalid}
            if line=="check" {
                var pass=try unlock(e,"Praxis · 只验证本机钱包 "+e.address.suffix(7)+"，不签名、不付款")
                defer {pass.resetBytes(in:0..<pass.count)}
                let pub=try parse(med(["keys","show",e.address],pass))
                try require(pub["address"] as? String==e.address)
                print("verified")
                fflush(stdout)
                continue
            }
            let v=try autoreleasepool { try sign(e,parse(Data(line.utf8))) }
            guard let encoded=String(data:v,encoding:.utf8) else {throw Failure.invalid}
            print(encoded.trimmingCharacters(in:.whitespacesAndNewlines))
        } catch Failure.denied {print("cancelled")}
          catch Failure.cli {print("med-error")}
          catch { print("blocked") }
        fflush(stdout)
    }
} catch Failure.denied {exit(2)} catch Failure.cli {exit(3)} catch Failure.unavailable {exit(4)} catch {exit(1)}
