import json, random, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from npc_data import N
from links import L
ROOT = os.path.join(os.path.dirname(__file__), "..")
rng = random.Random(1207)

places = [
 ("cafe","Café","shop",20,20,150,140,"A cosy corner café with a pastry case, an espresso bar and a few small tables."),
 ("supermarket","Supermarket","shop",190,20,260,160,"A big supermarket with 12 checkout lanes, a deli counter and a wall of aisles."),
 ("city_hall","City Hall","civic",470,20,200,160,"Brick municipal building with the mayor's office, the city clerk's counter and the council chamber."),
 ("library","Library","civic",690,20,150,140,"Quiet public library with reading rooms, a records room and a locked local-history cabinet."),
 ("hospital","Hospital","civic",860,20,120,140,"Sixty-bed hospital with an urgent-care desk, an emergency room and a pharmacy."),
 ("gym","Gym","industry",20,220,200,170,"Fitness centre with a 25-metre pool, forty machines and a group-class studio."),
 ("garage","Auto Garage","industry",240,220,150,150,"Family-run garage with three service bays and a wall of tools."),
 ("office","Tech Office","industry",410,220,170,150,"Small software company and coworking space with 18 desks and a 3D printer."),
 ("bank","Bank","civic",600,220,170,150,"Local bank branch with a teller line, a currency exchange window and a loan office."),
 ("restaurant","Restaurant","shop",790,220,190,170,"Family restaurant with 48 seats, an open kitchen and a back office."),
 ("school","School","civic",20,430,300,240,"Combined elementary and high school with 640 students, a science lab and sports fields."),
 ("homes","Homes","homes",340,580,160,100,"A tree-lined street of houses and townhouses where most residents live."),
 ("police","Police Station","civic",340,430,160,130,"Police station with a front desk, two holding rooms and a dispatch office."),
 ("park","Park","landmark",520,430,320,250,"Questopia Park with Maple Pond, 3.2 miles of trails, a picnic shelter and a ranger booth."),
 ("theatre","Theatre","landmark",860,450,120,200,"Historic 312-seat theatre, a cinema until 1987, now the community stage."),
]
town = {"name":"Questopia","start_day":1,"places":[dict(zip(["id","name","kind","x","y","w","h","description"],p)) for p in places]}
for p in town["places"]:
    assert p["x"]+p["w"]<=1000 and p["y"]+p["h"]<=700
for i,a in enumerate(town["places"]):
    for b in town["places"][i+1:]:
        assert a["x"]+a["w"]<=b["x"] or b["x"]+b["w"]<=a["x"] or a["y"]+a["h"]<=b["y"] or b["y"]+b["h"]<=a["y"],(a["id"],b["id"])
json.dump(town, open(f"{ROOT}/town.json","w"), indent=1)

# relationships
rels = {x[0]:{} for x in N}
for a,b,ab,ba in L:
    assert a in rels and b in rels,(a,b)
    rels[a][b]=ab; rels[b][a]=ba
byid = {x[0]:x for x in N}
for x in N:
    if not rels[x[0]]:
        mates=[y for y in N if y[5]==x[5] and y[0]!=x[0]]
        m=rng.choice(mates); rels[x[0]][m[0]]=f"works alongside them at the {m[5].replace('_',' ')}"
# tiers via hill-climb
ids=[x[0] for x in N]
group={x[0]:x[6][0] for x in N}
Ns=[8,16,24,32,48,64]
sizes=[8,8,16,32]
KEEPERS=['cathy','dennis','laura','richard','monica','tim','joshua','paul','ryan','michael','helen','robert','karen','julie']
def tiers_to_assign(order):
    t={}; i=0
    for k,s in enumerate(sizes):
        for j in range(s): t[order[i]]=k+1; i+=1
    return t
from collections import Counter
tot=Counter(group.values())
def score(order):
    t=tiers_to_assign(order)
    seq=sorted(ids,key=lambda i:(t[i],i))
    s=0
    for n in Ns[:-1]:
        c=Counter(group[i] for i in seq[:n])
        for g,tt in tot.items():
            s+=abs(c[g]-n*tt/64)**2
        for sk in ("ledger","code","lore","news","security"):
            if c[sk]==0: s+=100
    s+=100*sum(1 for k in KEEPERS if t[k]==4)
    return s
pinned=["cathy","tim"]
order=ids[:]; rng.shuffle(order)
for p in pinned: order.remove(p)
order=pinned+order
# make first 8 tier1 contain key skills initially via search
best=score(order)
for it in range(60000):
    i=rng.randrange(2,64); j=rng.randrange(2,64)
    if i==j: continue
    order[i],order[j]=order[j],order[i]
    s=score(order)
    if s<=best: best=s
    else: order[i],order[j]=order[j],order[i]
tier=tiers_to_assign(order)

def schedule(x):
    home,work=x[4],x[5]
    leis=rng.choice(["park","gym","restaurant","theatre","homes",work]) if work!="restaurant" else "restaurant"
    if x[0]=="mia": leis="park"
    if x[0]=="walter": # night officer: sleeps days
        return [{"hour":6,"place":home},{"hour":14,"place":work},{"hour":17,"place":"restaurant"},{"hour":19,"place":work},{"hour":22,"place":work}]
    return [{"hour":6,"place":home},{"hour":8,"place":work},{"hour":12,"place":rng.choice(["cafe","restaurant","supermarket",work])},
           {"hour":13,"place":work},{"hour":18,"place":leis},{"hour":20,"place":rng.choice(["restaurant","park",home])},{"hour":22,"place":home}]
npcs=[]
for x in N:
    id_,name,role,job,home,work,skills,persona,style,goals,secrets=x
    assert len(persona)<=600
    npcs.append({"id":id_,"name":name,"role":role,"job":job,"home":home,"work":work,"persona":persona,"speech_style":style,
      "goals":goals,"secrets":secrets,"relationships":rels[id_],"schedule":schedule(x),"skills":skills,"tier":tier[id_]})
npcs.sort(key=lambda d:(d["tier"],d["id"]))
npcs.append({"id":"director","name":"The Mayor's Office","role":"director","job":"Story director of Questopia; adds events, nudges NPCs, closes threads",
 "home":"city_hall","work":"city_hall",
 "persona":"An unseen hand in town: the Mayor's Office story desk. Calm, fair and curious. Wants every thread to reach an ending and no neighbour to fall out for good. Never takes sides openly, never lies to residents.",
 "speech_style":"calm, concise, narrative; speaks in short directives","goals":["keep the story moving without stalling","resolve open threads before the school's science fair and the start of summer","keep disputes friendly and fair"],
 "secrets":[],"relationships":{},"schedule":[{"hour":6,"place":"city_hall"}],"skills":["plan"],"tier":0})
json.dump(npcs, open(f"{ROOT}/npcs.json","w"), indent=1)
print("score",best,Counter(n["tier"] for n in npcs))
