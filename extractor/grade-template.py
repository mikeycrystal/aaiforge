# grade-template.py — Self-contained grading script emitted into SWE-Bench task output for pytest repos.
# Mirrors grade-template.ts logic but parses pytest -v output.
# KEEP IN SYNC: regex must match parsePytestOutput in parsers.ts

import json, re, os
os.makedirs("/logs/verifier", exist_ok=True)
out = open("/tmp/out.txt", encoding="utf-8", errors="ignore").read()
tests = []
seen = set()
# Match pytest -v style: test_path.py::test_name PASSED  or  FAILED test_path.py::test_name
for line in out.splitlines():
    m = re.match(r'^(.+?::.+?)\s+(PASSED|FAILED|ERROR|XPASS|XFAIL|SKIPPED)\b', line)
    if not m:
        m2 = re.match(r'^(PASSED|FAILED|ERROR)\s+(.+?::.+?)\b', line)
        if m2:
            status, name = m2.group(1), m2.group(2).strip()
            m = True  # dummy to enter below logic via separate handling
            if name not in seen:
                seen.add(name)
                tests.append({"name": name, "status": "PASSED" if status=="PASSED" else "FAILED"})
            continue
        continue
    name, status = m.group(1).strip(), m.group(2)
    if name in seen:
        continue
    seen.add(name)
    tests.append({"name": name, "status": "PASSED" if status=="PASSED" else "FAILED"})

with open("/logs/verifier/output.json","w") as f:
    json.dump({"tests": tests}, f, indent=2)

cfg = json.load(open("/tests/config.json"))
req = cfg["fail_to_pass"] + cfg["pass_to_pass"]
passed = {t["name"] for t in tests if t["status"]=="PASSED"}
solved = all(n in passed for n in req)
with open("/logs/verifier/reward.txt","w") as f:
    f.write("1" if solved else "0")
print(f"required={len(req)} passed={sum(1 for n in req if n in passed)} solved={solved}")
