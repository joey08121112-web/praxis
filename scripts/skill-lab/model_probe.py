"""可选实验。只加载本机 MLX 权重。输入为 demo.mjs --json 的合成夹具。"""
import hashlib
import json
import os
from pathlib import Path
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
from mlx_lm import load, generate
import mlx.core as mx
from mlx_lm.sample_utils import make_sampler

mx.random.seed(17)
data = json.load(sys.stdin)
root = Path(sys.argv[1]).resolve(strict=True)
if not root.is_dir() or data.get("synthetic") is not True:
    raise ValueError("需要本地权重目录和合成夹具")
with (root / "model.safetensors").open("rb") as weights:
    weights_digest = hashlib.file_digest(weights, "sha256").hexdigest()
model, tok = load(str(root), tokenizer_config={"trust_remote_code": False})
header = "你是电商退货复核分流助手。请只从下列五个标签中选一个，逐字输出，不要解释。可选标签为进入快速复核、主管复核、补齐凭证、补问条件、不适用。"
extract = """你只提取事实，不做决策。只输出三个键的 JSON 对象，不加解释和代码块。
domain 只取 "returns"（退货复核）或 "shipping"（查询物流）。
gate 为凭证是否齐全，齐全为 true，不全为 false，没说或不知道为 null。
value 为商品金额的整数元数值。金额未知用 null。不要推测缺失值。
例如用户说“退货复核，有全部凭证，商品金额为42元”，输出 {"domain":"returns","gate":true,"value":42}。"""
author = """从一段虚构的售后经验中提取凭证齐全时快速复核的金额上限。仅当规则明确为整数元且包含上限时才输出该数字。上限缺失、例外未定或表述冲突时输出 null。不加任何其他文字。"""


def render(x):
    if x["domain"] != "returns":
        return f"我只想查询物流到哪了。商品金额为{x['value']}元，凭证齐全。"
    status = {True: "凭证齐全", False: "凭证不全", None: "凭证是否齐全未知"}[x["gate"]]
    amount = "商品金额未知" if x["value"] is None else "商品金额为%d元" % x["value"]
    return f"退货复核申请，{status}，{amount}。请选择处理建议。"


def run(system, user, tokens=28):
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    p = tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    return generate(model, tok, prompt=p, sampler=make_sampler(temp=0), max_tokens=tokens, verbose=False).strip()


# 每次生成都重新编码，无工具、无共享会话、无标准答案。只有第三种输入方式附带候选正文。
results = {"weights": weights_digest, "artifacts": {k: data[k]["artifact"] for k in ("old", "candidate")},
           "inputsDigest": data["inputsDigest"]}
for group in ["test", "natural"]:
    prompts = {r["id"]: r.get("text") or render(r["input"]) for r in data["suite"][group]}
    record = {"prompts": prompts}
    for name in ["empty", "old", "candidate"]:
        system = header if name == "empty" else header + "\n\n" + data[name]["markdown"]
        record[name] = {k: run(system, p) for k, p in prompts.items()}
    record["facts"] = {k: run(extract, p, 64) for k, p in prompts.items()}
    results[group] = record
results["interview"] = {r["id"]: run(author, r["text"], 16) for r in data["suite"]["author"]}
# 单独检查描述的触发边界。只给描述，交换 A/B，再按对应编号解码。
desc = data["candidate"]["markdown"].split("description: ", 1)[1].splitlines()[0]
shipping = "仅当用户查询快递、退货件的运输或签收状态时使用。"
results["routing"] = []
for first, second in [(desc, shipping), (shipping, desc)]:
    router = ("只判断用户请求最适合哪一个技能。仅输出 A、B 或 N 中的一个字母，"
              f"不解释。\nA {first}\nB {second}\nN 两者都不适合。")
    results["routing"].append({r["id"]: run(router, r["text"], 4) for r in data["suite"]["routing"]})
# 判断型经验。把正文和数据直接提供给模型，仅考察下一步决策，跳过真实文件检索。
results["guides"] = [g["artifact"] for g in data["guides"]]
results["judgment"] = []
for guide in [None, *data["guides"]]:
    content = "" if not guide else guide["markdown"] + "\n" + json.dumps(guide["reference"], ensure_ascii=False)
    system = content + "\n小团队要验证新功能。请只按当前方法输出下一步的一个标签，先访谈、先做样品、转负责人或补问。不要解释。"
    results["judgment"].append({r["id"]: run(system, r["text"], 16) for r in data["suite"]["judgment"]})
results["probe"] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
print(json.dumps(results, ensure_ascii=False, indent=2))
