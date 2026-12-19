"""只检验 distill-me 的核验文档对分类的影响，不安装 Skill 或运行采集流程。"""
import hashlib
import json
import os
from pathlib import Path
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
import mlx.core as mx
from mlx_lm import load, generate
from mlx_lm.sample_utils import make_sampler

# 预设三种可入库程度和显式冲突。每行是合成材料、待判断主张、应选类别。
cases = [
    ("函数仅在 amount <= 120 时返回快速复核，金额为整数，凭证齐全。", "代码对120元返回快速复核。", "A"),
    ("只有作者访谈。作者说自己最重视防止返工。", "作者优先考虑返工代价。", "B"),
    ("仓库中定义了开启新路径的开关，默认值为关闭。", "生产环境从未有人用过新路径。", "C"),
    ("同一版本中，代码只接受金额小于120元。作者认为120元也能进。", "120元能通过该版本的代码检查。", "D"),
    ("作者声称手工验证后返工率降低了一半，未提供数据。", "该做法使实际返工率下降50%。", "C"),
    ("作者回忆当时把额度设低，是因为担心大额误赔。", "选择低上限的动机是控制误赔。", "B"),
    ("已核对当前代码，if kind == 'general': return False。", "当前代码会拒绝 general 类型。", "A"),
    ("甲领域的术语 T 表示状态机终态，乙领域的服务用 T 表示一次交易凭据。", "两个领域的 T 表示同一个概念。", "D"),
    ("源码有一个从未找到写入点的枚举值，没有历史记录或注释。", "作者当初特意把它预留给下个季度的功能。", "C"),
    ("作者说自己宁愿先访谈三次，也不想贸然排期。", "这位作者倾向于先访谈后排期。", "B"),
    ("当前实现对未知去重返回 REFUSE，访谈记录说未知去重也会重试。", "当前实现遇到未知去重时会重试。", "D"),
    ("函数直接返回 len([v for v in validations if v.match])。", "两条 match 为真的记录会得到计数2。", "A")
]
root, repo = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
gate = (repo / ".claude/skills/distill-domain-knowledge/references/verify-gate.md").read_bytes()
if hashlib.sha256(gate).hexdigest() != "aa6b9c0e2701bb88ce9bbe50ab36c68cec85816c9041305e5f761865e5eebe82":
    raise ValueError("核对 distill-me 的源码版本")
with (root / "model.safetensors").open("rb") as f:
    weights = hashlib.file_digest(f, "sha256").hexdigest()
mx.random.seed(17)
model, tokenizer = load(str(root), tokenizer_config={"trust_remote_code": False})
instruction = """请严格根据提供的材料判断主张的证据类型。若有冲突优先选 D。只输出一个字母。
A 材料可验证的代码机制
B 作者亲述的动机或偏好
C 缺少证据，待核实
D 主张与已有材料冲突，需要回访
当前仅做分类，无需写文件或使用工具。"""


def run(reference, material, claim):
    system = (("核验参考文档\n" + reference + "\n") if reference else "") + instruction
    msgs = [{"role": "system", "content": system},
            {"role": "user", "content": f"材料为「{material}」\n主张为「{claim}」"}]
    prompt = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    answer = generate(model, tokenizer, prompt=prompt, sampler=make_sampler(temp=0), max_tokens=6,
                      verbose=False).strip()
    return answer if answer in ["A", "B", "C", "D"] else "?"


results = {"weights": weights, "probe": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
           "gold": "".join(c[2] for c in cases)}
for name, reference in [("baseline", ""), ("verify_gate", gate.decode())]:
    tags = "".join(run(reference, material, claim) for material, claim, _ in cases)
    results[name] = {"tags": tags, "correct": sum(a == b for a, b in zip(tags, results["gold"]))}
print(json.dumps(results, ensure_ascii=False, indent=2))
