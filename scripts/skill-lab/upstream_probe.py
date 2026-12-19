"""可选离线互操作实验。只向经审阅的两个上游检出目录加载代码，不安装、不访问真实记忆。"""
import json
import sys
import tempfile
import subprocess
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

data = json.load(sys.stdin)
if data["synthetic"] is not True:
    raise ValueError("需要合成夹具")
cj, so = [Path(x).resolve(strict=True) for x in sys.argv[1:]]
sys.path.insert(0, str(so))
from skillopt_sleep.backend import Backend
from skillopt_sleep.consolidate import consolidate
from skillopt_sleep.memory import current_learned_lines, set_learned
from skillopt_sleep.types import EditRecord, TaskRecord


def cangjie(root):
    bundle = root / ".cangjie/capabilities"
    for d in ["cards", "book"]:
        (bundle / d).mkdir(parents=True)
    name = data["old"]["name"]
    desc = yaml.safe_load(data["old"]["markdown"].split("---")[1])["description"]
    card = bundle / "cards/review.md"
    cap = dict(capability_id="cap.praxis.review", revision=1, status="active", slug=name,
               title="退货复核", importance="high", importance_rationale="演练需要核对金额阈值和凭证条件",
               one_liner="选择复核通道", intents=["退货复核"], keywords=["凭证"], card="cards/review.md",
               promotion={"destination": "promoted"}, frontmatter={"description": desc})
    entry = dict(name=name, description=desc, core_principles=["先核凭证", "再核金额", "按上限分流"],
                 out_of_scope=["物流查询"], stop_conditions=["条件未知须补问"])
    obj = dict(schema_version=1, bundle_id="bundle.praxis", book={"title": "退货复核", "source_pack": "demo"},
               entry=entry, router_entry={"name": "praxis-review-router", "description": desc},
               promotion_budget=2, capabilities=[cap])
    # CLI 的静态检查不替代输入 schema 检查。引用内联，避免在线取 schema。
    schema = json.loads((cj / "schemas/capability-bundle.schema.json").read_text())
    schema["properties"]["capabilities"]["items"] = json.loads((cj / "schemas/capability.schema.json").read_text())
    Draft202012Validator(schema).validate(obj)
    (bundle / "verified.yaml").write_text(yaml.safe_dump(obj, allow_unicode=True))
    (bundle / "book/overview.md").write_text("# 合成退货演习\n")
    (bundle / "book/glossary.md").write_text("# 金额单位为整数元\n")

    def cli(*args, reject=False):
        result = subprocess.run([sys.executable, str(cj / "scripts/cangjie.py"), *map(str, args)],
                                capture_output=True, text=True, cwd=root, timeout=30)
        if reject:
            if result.returncode == 0 or "拒绝静默覆盖" not in result.stderr:
                raise RuntimeError("上游未拒绝手改覆盖")
        elif result.returncode:
            raise RuntimeError(result.stdout + result.stderr)

    def build(variant, target, mode="single", reject=False):
        # 文件变更实验故意只换卡片，保持 verified.yaml 不动，以检验摘要覆盖范围。
        card.write_text(data[variant]["markdown"].split("---", 2)[2].strip() + "\n")
        cli("compile", "--bundle", bundle, "--output", mode, "--out", target, reject=reject)
        return json.loads((target / "BUILD_MANIFEST.json").read_text())

    target = root / name
    before = build("old", target)
    after = build("candidate", target)
    card_name = f"references/capabilities/{name}.md"
    assert before["bundle_sha256"] == after["bundle_sha256"]
    assert before["published_hashes"][card_name] != after["published_hashes"][card_name]
    assert "120元" in (target / card_name).read_text()
    snap, = (root / ".cangjie/snapshots").iterdir()
    cli("rollback", "--pack", root, "--target", target, "--to", snap.name)
    assert "100元" in (target / card_name).read_text()
    (target / "SKILL.md").write_text("# 模拟作者手改")
    build("candidate", target, reject=True)
    build("candidate", root / "pack", mode="pack")
    assert len(list((root / "pack").rglob("SKILL.md"))) == 2
    print("仓颉：schema / single / 卡片变化与清单 / 回退 / 拒绝覆盖 / pack 均符合预期")

    # 对照实验，漏交一条应触发题，重复交另一条。仅看上游汇总分会遗漏覆盖缺口。
    trigger = root / "trigger.json"
    cases = [dict(case_id=r["id"], prompt=r["text"], runs=1,
                  expected="should_trigger" if r["expected"] == "returns" else "should_not_trigger")
             for r in data["suite"]["routing"][:3]]
    suite = dict(schema_version=1, suite_id="praxis", target=name, trigger_cases=cases)
    Draft202012Validator(json.loads((cj / "schemas/eval-suite.schema.json").read_text())).validate(suite)
    trigger.write_text(json.dumps(suite))
    tool = str(cj / "scripts/run_trigger_evals.py")
    packets = root / "packets"
    subprocess.run([sys.executable, tool, "prepare", str(trigger), "--skills", name,
                    "--out", str(packets), "--set", "all"], cwd=root, capture_output=True,
                   check=True, timeout=30)
    assert all("expected" not in json.loads((packets / (r["case_id"] + ".json")).read_text()) for r in cases)
    results, report = root / "results.jsonl", root / "report.md"
    submitted = [dict(case_id=k, run=1, selected_skill="none" if k == "r2" else name)
                 for k in ("r1", "r2", "r1")]
    results.write_text("".join(json.dumps(r) + "\n" for r in submitted))
    subprocess.run([sys.executable, tool, "score", str(trigger), "--results", str(results),
                    "--out", str(report)], cwd=root, capture_output=True, check=True, timeout=30)
    assert "F1 1.000" in report.read_text()
    print("仓颉触发评测：3 题只交 2 个不同编号，重复一题仍得 F1 1.000。需独立核对覆盖。")


class Replay(Backend):
    # 预测来自 Node 的真实 Field 函数。只把候选差异适配为 EditRecord，未调用自动采集或在线反思。
    def __init__(self, limit):
        self.limit = limit

    def attempt(self, task, skill, memory, sample_id=0):
        line, = current_learned_lines(skill)
        return data["predictions"][line.split("=")[1]][task.id]

    def judge(self, task, response):
        score = float(task.reference == response)
        return score, score, "exact"

    def reflect(self, failures, successes, skill, memory, **kwargs):
        assert failures and all(t.split == "train" for t, _ in failures + successes)
        return [EditRecord(target="skill", op="replace", anchor="limit=100", content=f"limit={self.limit}")]


def skillopt(limit, strict, leak=False):
    tasks = [TaskRecord(id=r["id"], project="fixture", split=split, origin="fixture",
                        intent=json.dumps(r["input"], sort_keys=True), reference_kind="exact",
                        reference=r["expected"]) for split in ("train", "val") for r in data["suite"][split]]
    if leak:
        # 相同事件换了编号进入验证集。输入、标签、三个版本的预测均与训练样本相同。
        tasks[3].intent, tasks[3].reference = tasks[0].intent, tasks[0].reference
        for predictions in data["predictions"].values():
            assert predictions[tasks[3].id] == predictions[tasks[0].id]
    starting = set_learned("# fixture", ["limit=100"])
    result = consolidate(Replay(limit), tasks, starting, "", evolve_memory=False, edit_budget=1,
                         gate_metric="hard", gate_no_regression=strict)
    first = result.gate_trials[0]
    print(f"候选 {limit} · 逐题防退步 {strict} · 数据重叠 {leak} · "
          f"{first['baseline_score']:.3f} → {first['candidate_score']:.3f} · {result.gate_action}")
    return result.gate_action


if not __debug__:
    raise RuntimeError("本实验依赖断言，禁止使用 -O")
with tempfile.TemporaryDirectory() as tmp:
    cangjie(Path(tmp))
assert skillopt(120, True) == "accept_new_best"
assert skillopt(200, False) == "accept_new_best"
assert skillopt(200, True) == "reject"
assert skillopt(120, True, leak=True) == "reject_unverified"
