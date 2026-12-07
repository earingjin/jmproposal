"""PRD 완료 표시 도우미: python mark_prd.py <섹션 제목 접두> <체크할 번호들(1부터, 쉼표)> <배너 문구> [미체크 사유 JSON]"""
import json
import sys

PRD = __file__.rsplit("server", 1)[0] + "PRD_v1.1.md"
head, nums, banner = sys.argv[1], sys.argv[2], sys.argv[3]
reasons = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
lines = open(PRD, encoding="utf-8").read().split("\n")
i = next(k for k, l in enumerate(lines) if l.startswith("### " + head))
if not lines[i + 1].startswith("> ✅"):
    lines[i + 1 : i + 1] = [banner] if not lines[i + 1].strip() else [banner, ""]
else:
    lines[i + 1] = banner
want = {int(n) for n in nums.split(",") if n}
k, n = i + 1, 0
while k < len(lines) and not lines[k].startswith("### ") and not lines[k].startswith("## "):
    l = lines[k]
    if l.startswith("- [ ] ") or l.startswith("- [x] "):
        n += 1
        body = l[6:].split("  ← ")[0]
        if n in want:
            lines[k] = "- [x] " + body
        else:
            lines[k] = "- [ ] " + body + (f"  ← {reasons[str(n)]}" if str(n) in reasons else "")
    k += 1
open(PRD, "w", encoding="utf-8", newline="\n").write("\n".join(lines))
print(head, "checked", sorted(want), "of", n)
