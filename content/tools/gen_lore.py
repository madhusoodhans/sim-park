import json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from lore_data import B
ROOT = os.path.join(os.path.dirname(__file__), "..")
qa=[]; k=0
for f,t,items in B:
    paras=[f"# {t}",""]
    for it in items:
        if isinstance(it,str): paras.append(it)
        else:
            s,q,a=it
            assert a in s,(f,q,a)
            k+=1
            acc=["(?i)"+re.escape(a)]
            m=re.match(r"^(\d[\d.,]*)\s",a)
            if m: acc.append(r"\b"+re.escape(m.group(1))+r"\b")
            W={"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,"eleven":11,"twelve":12,"thirty":30}
            w=a.split()[0].lower()
            if w in W and len(a.split())>1:
                acc.append(r"(?i)\b"+str(W[w])+r"\s*"+re.escape(a.split()[1]))
            qa.append({"id":f"lq{k:03d}","book":f"{f}.md","question":q,"answer":a,"accept":acc})
            paras.append(s)
        paras.append("")
    open(f"{ROOT}/lore/{f}.md","w").write("\n".join(paras))
json.dump(qa,open(f"{ROOT}/lore_qa.json","w"),indent=1)
print(len(qa),"questions",len(B),"books")
