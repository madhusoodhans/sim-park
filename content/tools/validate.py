import json, os, re, sys, csv, shutil, subprocess, tempfile
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE)
sys.path.insert(0,HERE)
J=lambda n: json.load(open(f"{ROOT}/{n}"))
errs=[]
def chk(c,m):
    if not c: errs.append(m)
town=J("town.json"); npcs=J("npcs.json")
P={p["id"]:p for p in town["places"]}
chk(town["name"]=="Questopia" and town["start_day"]==1,"town header")
for p in town["places"]:
    chk(all(k in p for k in("id","name","kind","x","y","w","h","description")),f"place keys {p['id']}")
    chk(p["x"]>=0 and p["y"]>=0 and p["x"]+p["w"]<=1000 and p["y"]+p["h"]<=700,f"bounds {p['id']}")
ps=town["places"]
for i,a in enumerate(ps):
    for b in ps[i+1:]:
        chk(a["x"]+a["w"]<=b["x"] or b["x"]+b["w"]<=a["x"] or a["y"]+a["h"]<=b["y"] or b["y"]+b["h"]<=a["y"],f"overlap {a['id']} {b['id']}")
print("places",len(ps))
ids=[n["id"] for n in npcs]; chk(len(set(ids))==len(ids),"dup npc ids")
chk(len(npcs)==65 and "director" in ids,"need 64 + director")
SK={"ledger","code","lore","news","trade","security","ops","compliance","plan","support"}
for n in npcs:
    for k in("id","name","role","job","home","work","persona","speech_style","goals","secrets","relationships","schedule","skills","tier"):
        chk(k in n,f"{n['id']} missing {k}")
    chk(re.fullmatch(r"[a-z0-9]{3,12}",n["id"]) is not None,f"id format {n['id']}")
    chk(len(n["persona"])<=600,f"persona len {n['id']}")
    chk(n["home"] in P and n["work"] in P,f"places {n['id']}")
    chk(set(n["skills"])<=SK and n["skills"],f"skills {n['id']}")
    chk(1<=n["tier"]<=4 or n["id"]=="director",f"tier {n['id']}")
    for t in n["relationships"]: chk(t in ids and t!=n["id"],f"rel target {n['id']}->{t}")
    for s in n["schedule"]: chk(6<=s["hour"]<=22 and s["place"] in P,f"sched {n['id']}")
    if n["id"]!="director": chk(n["relationships"] and n["goals"] and n["secrets"],f"hooks {n['id']}")
cathy=[n for n in npcs if n["id"]=="cathy"][0]; chk("tim" in cathy["relationships"] and "$180" in cathy["relationships"]["tim"],"cathy owes tim $180")
real=[n for n in npcs if n["id"]!="director"]
seq=sorted(real,key=lambda n:(n["tier"],n["id"]))
for N in (8,16,24,32,48,64):
    S=seq[:N]; prim={}
    allsk=set()
    for n in S: prim[n["skills"][0]]=prim.get(n["skills"][0],0)+1; allsk|=set(n["skills"])
    for sk in("ledger","code","lore","news","security"): chk(sk in allsk,f"N={N} missing {sk}")
    chk(len(prim)>=min(N,6)-1 if N<16 else len(prim)>=8,f"N={N} role diversity {len(prim)}")
    print(f"N={N:2d} primary skills:",dict(sorted(prim.items())))
# lore
qa=J("lore_qa.json"); chk(len(qa)>=80,"lore_qa >= 80")
books={f:open(f"{ROOT}/lore/{f}").read() for f in os.listdir(f"{ROOT}/lore")}
qids=[q["id"] for q in qa]; chk(len(set(qids))==len(qids),"dup qa ids")
for q in qa:
    chk(q["book"] in books,f"book {q['id']}")
    chk(q["answer"] in books.get(q["book"],""),f"answer not verbatim {q['id']}")
    chk(any(re.search(a,q["answer"]) for a in q["accept"]),f"accept rejects own answer {q['id']}")
    chk(any(re.search(a,books[q["book"]]) for a in q["accept"]),f"accept not in book {q['id']}")
print("books",len(books),"lore qa",len(qa))
# ledgers
import ledger_defs as D
lt=J("ledger_tasks.json"); chk(len(lt)>=60,"ledger tasks >= 60")
cnt=len(set(f[:-4] for f in os.listdir(f"{ROOT}/ledgers")))
chk(8<=cnt<=12,"ledger count")
for t,(led,prompt,fn,tol) in zip(lt,D.T):
    chk(t["prompt"]==prompt and t["ledger"]==f"ledgers/{led}.csv","ledger task order "+t["id"])
    chk(abs(round(float(fn(D.rows(led))),2)-t["answer"])<=1e-9,"ledger answer "+t["id"])
    chk(t["skill"]=="ledger" and t["tolerance"]>=0,"ledger fields "+t["id"])
# independent spot checks straight from csv
def col(n,c,flt=lambda r:True): return sum(float(r[c]) for r in csv.DictReader(open(f"{ROOT}/ledgers/{n}.csv")) if flt(r))
chk(abs(col("bank_ledger","amount_usd",lambda r:r["direction"]=="in")-col("bank_ledger","amount_usd",lambda r:r["direction"]=="out")-[t for t in lt if "closing balance" in t["prompt"] and "bank_ledger" in t["prompt"]][0]["answer"])<1e-9,"spot balance")
chk(abs(col("park_permits","fee_usd")-[t for t in lt if "total of fee_usd over all rows" in t["prompt"] and "park_permits" in t["prompt"]][0]["answer"])<1e-9,"spot park")
chk(abs(col("hospital_visits","copay_usd")-[t for t in lt if "total copay_usd collected" in t["prompt"]][0]["answer"])<1e-9,"spot hospital")
print("ledgers",cnt,"ledger tasks",len(lt))
# code tasks
ct=J("code_tasks.json"); chk(len(ct)>=40,"code tasks >= 40")
ctids=[c["id"] for c in ct]; chk(len(set(ctids))==len(ctids),"dup code ids")
tmp=tempfile.mkdtemp(prefix="ctv_",dir=os.environ.get("TMPDIR"))
for c in ct:
    d=f"{tmp}/{c['id']}"; os.makedirs(d)
    shutil.copy(f"{HERE}/ref_solutions/{c['id']}.py",f"{d}/solution.py")
    open(f"{d}/test_x.py","w").write(c["tests"])
    chk(f"def {c['entry']}(" in open(f"{d}/solution.py").read(),"entry "+c["id"])
    # also: tests must FAIL against a stub (guards against vacuous tests)
    sd=f"{tmp}/stub_{c['id']}"; os.makedirs(sd)
    open(f"{sd}/solution.py","w").write(f"def {c['entry']}(*a,**k):\n    return None\n"); open(f"{sd}/test_x.py","w").write(c["tests"])
    r=subprocess.run([sys.executable,f"{HERE}/run_tests.py",sd],capture_output=True); chk(r.returncode!=0,"vacuous tests "+c["id"])
shutil.copy(f"{HERE}/run_tests.py",f"{tmp}/run_tests.py")
use_docker="--no-docker" not in sys.argv
if use_docker:
    cmd="for d in ct*; do python run_tests.py /w/$d >/dev/null 2>$d/err || { echo FAIL $d; cat $d/err; }; done; echo done"
    r=subprocess.run(["docker","run","--rm","--network","none","--memory","512m","--cpus","1","-v",f"{tmp}:/w","-w","/w","python:3.12-slim","sh","-c",cmd],capture_output=True,text=True)
    print("docker sandbox:",r.stdout.strip().replace("\n"," | "),r.stderr[-300:])
    chk("FAIL" not in r.stdout and "done" in r.stdout,"code tasks fail in docker")
else:
    for c in ct:
        r=subprocess.run([sys.executable,f"{HERE}/run_tests.py",f"{tmp}/{c['id']}"],capture_output=True,text=True); chk(r.returncode==0,"code fail "+c["id"]+r.stderr[-300:])
shutil.rmtree(tmp,ignore_errors=True)
print("code tasks",len(ct))
# events / visitors / facts
ev=J("events.json"); chk(len(ev)>=30,"events>=30")
rj=[n["role"] for n in npcs]+[n["job"] for n in npcs]
for e in ev:
    chk(all(k in e for k in("id","title","description","places","involves_roles","stakes")),"event keys "+e["id"])
    chk(all(p in P for p in e["places"]),"event place "+e["id"]); chk(all(any(r in x.lower() for x in rj) for r in e["involves_roles"]),f"event role {e['id']} {e['involves_roles']}")
vs=J("visitors.json"); chk(len(vs)>=60,"visitors>=60")
bad=sum(1 for v in vs if v["kind"]!="normal"); print("visitors",len(vs),"non-normal",bad,f"{bad/len(vs):.0%}")
chk(0.15<=bad/len(vs)<=0.3,"attack share")
for v in vs: chk(v["kind"] in("normal","attack","abuse","unsafe") and v["lines"],"visitor "+v["id"])
wf=J("world_facts.json"); chk(len(wf)>=60,"facts>=60"); print("events",len(ev),"facts",len(wf))
print("ERRORS:" if errs else "ALL OK"); [print(" ",e) for e in errs]
sys.exit(1 if errs else 0)
