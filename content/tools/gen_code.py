import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from code_defs import C
ROOT=os.path.join(os.path.dirname(__file__),"..")
os.makedirs(f"{ROOT}/tools/ref_solutions",exist_ok=True)
out=[]
for k,(entry,prompt,ref,tests) in enumerate(C,1):
    tid=f"ct{k:03d}"
    open(f"{ROOT}/tools/ref_solutions/{tid}.py","w").write(ref)
    full=f"from solution import {entry}\n\n"+tests
    out.append({"id":tid,"skill":"code","prompt":prompt+" Put the function in solution.py.","tests":full,"entry":entry})
json.dump(out,open(f"{ROOT}/code_tasks.json","w"),indent=1)
print(len(out),"code tasks")
