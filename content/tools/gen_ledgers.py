import csv, json, os, random, sys
sys.path.insert(0, os.path.dirname(__file__))
ROOT=os.path.join(os.path.dirname(__file__),"..")
rng=random.Random(5511)
os.makedirs(f"{ROOT}/ledgers",exist_ok=True)
def w(name,hdr,rows):
    with open(f"{ROOT}/ledgers/{name}.csv","w",newline="") as f:
        cw=csv.writer(f); cw.writerow(hdr); cw.writerows(rows)
ppl=["Emma Collins","John Carter","Kevin Ward","Laura Mitchell","Nick Parker","Ben Cooper","Rachel Evans","Steve Murphy","Richard Coleman","Sarah Kelly","Monica Hayes","Olivia Price","Cathy Morgan","Donna Fisher","Tim Baker","Jessica Lane","Joshua Reed","Hannah Reed","Paul Henderson","Lily Henderson","Leo Grant","Ryan Stark","Nancy Gray","Diane Fox","Danny Brown","Carl Dixon","George Allen","Robert Hill","Karen Walsh","Frank Mason","Maria Santos","Nina Wells","Rebecca Doyle","Lucy Hunt","Mark Thompson","Anna Wright","Julie Adams","Michael Price","Diana Shaw","Dennis Clark"]
# cafe_takings
price={"latte":4.50,"cappuccino":4.25,"drip coffee":3.00,"croissant":3.75,"blueberry muffin":3.50,"cinnamon roll":4.00,"turkey sandwich":8.50,"iced tea":3.25}
rows=[[d,it,rng.randint(8,70),price[it],rng.choice(["dine-in","dine-in","takeaway","takeaway","delivery"])] for d in range(1,31) for it in rng.sample(list(price),3)]
w("cafe_takings",["day","item","qty","unit_price","channel"],rows)
# garage_invoices
sv={"oil change":49.99,"tyre rotation":25,"brake pads (per axle)":180,"car battery":140,"state inspection":35,"diagnostic check":80,"wheel alignment":90,"labour (hours)":95}
rows=[]
for i in range(1,46):
    s=rng.choice(list(sv)); q=rng.randint(1,5) if s=="labour (hours)" else rng.choice([1,1,1,2])
    rows.append([f"INV{i:03d}",rng.choice(ppl),s,q,sv[s],rng.choice(["paid","paid","paid","pending","cancelled"])])
w("garage_invoices",["invoice_id","customer","service","qty","unit_price","status"],rows)
# gym_memberships
rows=[]
for m in rng.sample(ppl,36):
    p=rng.choice(["monthly","monthly","monthly","annual"])
    rows.append([m,p,39 if p=="monthly" else 390,rng.choice(["active","active","active","frozen","cancelled"])])
w("gym_memberships",["member","plan","fee_usd","status"],rows)
# supermarket_sales
pr={"milk (gallon)":3.89,"bread loaf":2.99,"eggs (dozen)":3.49,"bananas (lb)":0.59,"apples (lb)":1.79,"chicken breast (lb)":4.99,"salmon fillet (lb)":11.99,"coffee beans (12 oz)":8.99,"rice (5 lb)":6.49}
rows=[[d,it,rng.randint(20,200),pr[it]] for d in range(1,31) for it in rng.sample(list(pr),3)]
w("supermarket_sales",["day","item","qty","unit_price"],rows)
# bank_ledger
rows=[]
for i in range(1,61):
    ty=rng.choice(["deposit","deposit","deposit","withdrawal","withdrawal","wire fee","interest","cashier cheque fee"])
    d="in" if ty in("deposit","interest") else "out"
    amt={"deposit":rng.choice([200,350,500,800,1200,2500]),"withdrawal":rng.choice([100,150,300,400,600]),"wire fee":25,"interest":rng.randint(3,40),"cashier cheque fee":10}[ty]
    rows.append([(i*30)//60 or 1,f"B{i:03d}",rng.choice(ppl),ty,d,amt])
w("bank_ledger",["day","entry_id","customer","type","direction","amount_usd"],rows)
# park_permits
rows=[]
for _ in range(50):
    pm=rng.choice(["picnic shelter","kayak rental","fishing permit","parking"])
    n={"picnic shelter":rng.randint(1,3),"kayak rental":rng.randint(1,4),"fishing permit":1,"parking":rng.randint(1,5)}[pm]
    u={"picnic shelter":40,"kayak rental":20,"fishing permit":15,"parking":3}[pm]
    rows.append([rng.randint(1,30),pm,rng.choice(ppl),n,n*u,rng.choice(["yes","yes","yes","no"])])
rows.sort(key=lambda r:r[0]); w("park_permits",["day","permit","customer","units","fee_usd","paid"],rows)
# restaurant_takings
rg={"food":(400,1400),"drinks":(120,600),"dessert":(40,260)}
rows=[[d,cat,rng.randint(*r)] for d in range(1,31) for cat,r in rg.items()]
w("restaurant_takings",["day","category","amount_usd"],rows)
# school_lunches
rows=[[wk,g,rng.randint(60,180),3.75,rng.randint(5,40)] for wk in range(1,7) for g in ("elementary","middle","high")]
w("school_lunches",["week","group","lunches_paid","unit_price","lunches_free"],rows)
# hospital_visits
tr=["flu shot","x-ray","gp visit","urgent care","emergency"]
cp={"flu shot":30,"x-ray":120,"gp visit":40,"urgent care":75,"emergency":150}
rows=[]
for _ in range(60):
    k=rng.choice(["adult","adult","child","senior"]); t=rng.choice(tr)
    c=0 if (t=="flu shot" and k=="senior") else cp[t]
    rows.append([rng.randint(1,30),k,c,t])
rows.sort(key=lambda r:r[0]); w("hospital_visits",["day","patient_kind","copay_usd","treatment"],rows)
# city_permits
kinds={"parking permit":60,"dog licence":25,"business licence":150,"building permit":120,"marriage licence":50}
rows=[]
for i in range(1,31):
    k=rng.choice(list(kinds)); fee=kinds[k]
    rows.append([f"P{i:03d}",rng.choice(ppl),k,fee,fee if rng.random()<0.6 else rng.choice([0,fee//2])])
w("city_permits",["permit_id","holder","type","fee_usd","paid_usd"],rows)
# tasks
import ledger_defs as D
tasks=[]
for k,(led,prompt,fn,tol) in enumerate(D.T,1):
    ans=round(float(fn(D.rows(led))),2)
    tasks.append({"id":f"lt{k:03d}","skill":"ledger","ledger":f"ledgers/{led}.csv","prompt":prompt,"answer":ans,"tolerance":tol})
json.dump(tasks,open(f"{ROOT}/ledger_tasks.json","w"),indent=1)
print(len(tasks),"tasks")
