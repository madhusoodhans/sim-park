import json, os, sys, math
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..")
town=json.load(open(f"{ROOT}/town.json"))
P={p["id"]:p for p in town["places"]}
NAME={"cafe":"Café","supermarket":"Supermarket","city_hall":"City Hall","library":"Library","hospital":"Hospital","gym":"Gym","garage":"Auto Garage","restaurant":"Restaurant","park":"Park","bank":"Bank","office":"Tech Office","theatre":"Theatre","police":"Police Station","school":"School","homes":"Homes"}
F=[]
def f(subject,kind,fact): F.append({"id":f"wf{len(F)+1:03d}","kind":kind,"subject":subject,"fact":fact})
for s,k,t in [
# cafe
("latte","price","A latte costs $4.50 at the Café."),
("cappuccino","price","A cappuccino costs $4.25 at the Café."),
("drip coffee","price","A drip coffee costs $3.00 at the Café."),
("croissant","price","A croissant costs $3.75 at the Café."),
("blueberry muffin","price","A blueberry muffin costs $3.50 at the Café."),
("cinnamon roll","price","A cinnamon roll costs $4.00 at the Café."),
("turkey sandwich","price","A turkey sandwich costs $8.50 at the Café."),
("iced tea","price","An iced tea costs $3.25 at the Café."),
# supermarket
("milk","price","A gallon of milk costs $3.89 at the Supermarket."),
("bread","price","A loaf of bread costs $2.99 at the Supermarket."),
("eggs","price","A dozen eggs cost $3.49 at the Supermarket."),
("bananas","price","Bananas cost $0.59 per pound at the Supermarket."),
("apples","price","Apples cost $1.79 per pound at the Supermarket."),
("chicken breast","price","Chicken breast costs $4.99 per pound at the Supermarket."),
("salmon fillet","price","Salmon fillet costs $11.99 per pound at the Supermarket."),
("coffee beans","price","A 12 oz bag of coffee beans costs $8.99 at the Supermarket."),
("rice","price","A 5 lb bag of rice costs $6.49 at the Supermarket."),
# city hall
("parking permit","price","An annual parking permit costs $60 at City Hall."),
("dog licence","price","A dog licence costs $25 at City Hall."),
("business licence","price","A business licence costs $150 at City Hall."),
("building permit","price","A building permit costs $120 at City Hall."),
("marriage licence","price","A marriage licence costs $50 at City Hall."),
("birth certificate","price","A copy of a birth certificate costs $15 at City Hall."),
# library
("library card","price","A library card is free; printing costs $0.15 per page."),
("late fee","price","The Library late fee is $0.25 per day."),
("meeting room","price","The Library meeting room costs $10 per hour."),
("sale shelf","price","A paperback from the Library sale shelf costs $1.00."),
# hospital
("urgent care","price","An urgent-care visit costs $75 at the Hospital."),
("emergency room","price","The emergency room copay is $150."),
("flu shot","price","A flu shot costs $30 at the Hospital and is free for seniors."),
("x-ray","price","An X-ray costs $120 at the Hospital."),
("gp visit","price","A GP visit costs $40 at the Hospital."),
# gym
("gym monthly","price","A monthly Gym membership costs $39 and an annual membership costs $390."),
("day pass","price","A Gym day pass costs $12."),
("personal training","price","A personal training session at the Gym costs $55."),
("swim lesson","price","A child swim lesson at the Gym costs $20."),
("towel","price","A towel rental at the Gym costs $2."),
# garage
("oil change","price","An oil change at the Auto Garage costs $49.99."),
("tyre rotation","price","A tyre rotation at the Auto Garage costs $25."),
("brake pads","price","Brake pads cost $180 per axle at the Auto Garage."),
("car battery","price","A car battery costs $140 at the Auto Garage."),
("inspection","price","A state inspection costs $35 at the Auto Garage."),
("diagnostic","price","A diagnostic check costs $80 at the Auto Garage."),
("alignment","price","A wheel alignment costs $90 at the Auto Garage."),
("garage labour","price","Labour at the Auto Garage costs $95 per hour."),
# restaurant
("burger","price","A burger costs $14 at the Restaurant."),
("pizza","price","A margherita pizza costs $15 at the Restaurant."),
("pasta","price","Pasta costs $16 at the Restaurant."),
("steak","price","A steak costs $29 at the Restaurant."),
("house salad","price","A house salad costs $9 at the Restaurant."),
("soda and beer","price","A soda costs $3 and a beer costs $6 at the Restaurant."),
("dessert","price","A dessert costs $8 and a kids' meal costs $7 at the Restaurant."),
# park
("park entry","price","Entry to the Park is free; parking costs $3 per day."),
("picnic shelter","price","A picnic shelter costs $40 per day."),
("kayak","price","A kayak rental costs $20 per hour."),
("fishing permit","price","A fishing permit costs $15 per year."),
# bank
("checking fee","price","The checking account fee is $5 per month, waived with a $1,500 balance."),
("savings rate","price","The Bank's savings rate is 3.5% APY."),
("wire","price","An outgoing wire costs $25 at the Bank."),
("cashier's cheque","price","A cashier's cheque costs $10 at the Bank."),
("safe-deposit box","price","A safe-deposit box costs $60 per year."),
("currency exchange","price","The Bank's currency exchange fee is 2%."),
("personal loan","price","A personal loan at the Bank costs 9.5% APR."),
# office
("coworking","price","A coworking day pass at the Tech Office costs $20."),
("desk","price","A desk at the Tech Office costs $250 per month; there are 18 desks."),
("office meeting room","price","A meeting room at the Tech Office costs $30 per hour."),
("3d printer","price","3D-printer time at the Tech Office costs $5 per hour."),
# theatre
("adult ticket","price","An adult Theatre ticket costs $18."),
("child ticket","price","A child Theatre ticket costs $10."),
("senior ticket","price","A senior Theatre ticket costs $12."),
("popcorn","price","Popcorn costs $6 at the Theatre."),
("season pass","price","A Theatre season pass costs $120."),
# police
("clearance letter","price","A police-clearance letter costs $25."),
("accident report","price","An accident report copy costs $10."),
("fingerprinting","price","Fingerprinting costs $20 at the Police Station."),
("bike registration","price","Bike registration at the Police Station is free."),
("parking fine","price","A parking fine is $45."),
# school
("school lunch","price","A school lunch costs $3.75."),
("bus pass","price","A school bus pass costs $30 per month."),
("yearbook","price","The yearbook costs $35."),
("uniform","price","A polo uniform shirt costs $14."),
# rules / dates
("council","rule","The city council has 7 seats and the mayor holds the casting vote; it meets on the first Tuesday of each month."),
("police station","rule","The Police Station has 1 sergeant and 8 officers; the non-emergency number is 555-0142."),
("hours","rule","Keepers keep their places open from 07:00 to 19:00."),
("school year","rule","The school year starts on the first Monday of September; the Science Fair is every March."),
("supermarket hours","rule","The Supermarket is open 07:00 to 19:00 and has 12 checkout lanes."),
("dogs","rule","Dogs must be on a leash except in the off-leash dog area of the Park."),
("currency","rule","Questopia uses US dollars."),
("Founders' Day","date","Founders' Day is on June 14 and marks the signing of the city charter."),
("Summer Concert","date","The Summer Concert in the Park is on the last Saturday of July."),
("Harvest Fair","date","The Harvest Fair is on the second Saturday of October on Elm Street."),
# facts
("Questopia","fact","Questopia has about 18,400 residents and was incorporated in 1952."),
("cafe opening","fact","The Café opened in 2009; Cathy Morgan bought it in 2018 from her aunt."),
("supermarket opening","fact","The Supermarket opened in 1998."),
("library opening","fact","The Library opened in 1961 and holds 52,000 items."),
("hospital opening","fact","The Hospital opened in 1974 and has 60 beds."),
("gym opening","fact","The Gym opened in 2005 and has a 25-metre pool and 40 machines."),
("garage opening","fact","The Auto Garage has been open since 1988; Joshua Reed took over from his father in 2016."),
("restaurant opening","fact","The Restaurant opened in 2001 and has 48 seats."),
("theatre opening","fact","The Theatre opened in 1931 as a cinema, became the community theatre in 1987 and has 312 seats."),
("park","fact","Maple Pond in the Park is 4 acres and the Park has 3.2 miles of trails."),
("school","fact","The School has 640 students."),
("debt","fact","Cathy Morgan owes Tim Baker $180 for her staff's gym passes."),
("Mayor","fact","The Mayor of Questopia is Susan Bennett."),
]: f(s,k,t)
# ownership / roles from people_map
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from people_map import P as PM
byfirst={v[0].split()[0].lower():v[0] for v in PM.values()}
key={"susan":"is the Mayor of Questopia","cathy":"owns the Café","dennis":"manages the Supermarket","laura":"is the city clerk at City Hall","richard":"is the head librarian","monica":"is the nurse at the Hospital","tim":"owns the Gym","joshua":"owns the Auto Garage","paul":"owns the Restaurant","ryan":"is the head park ranger","michael":"manages the Bank","helen":"is the software lead at the Tech Office","robert":"manages the Theatre","karen":"is the sergeant at the Police Station","julie":"is a teacher at the School","mark":"is the principal of the School","rebecca":"edits the Questopia Gazette","sarah":"is the doctor at the Hospital","oliver":"is the compliance officer at the Bank","janet":"is the trading standards inspector","greg":"is the health inspector","kevin":"is the council secretary"}
for k,t in key.items(): f(byfirst[k],"ownership",f"{byfirst[k]} {t}.")
f("Hannah Reed","family","Hannah Reed is Joshua Reed's sister and works as a mechanic at the Auto Garage.")
f("Lily Henderson","family","Lily Henderson is Paul Henderson's daughter and works at the Restaurant.")
f("Cathy Morgan","family","Cathy Morgan bought the Café in 2018 from her aunt.")
f("Joshua Reed","family","Joshua Reed took the Auto Garage from his father in 2016.")
# distances / positions from town.json (centre to centre, map units)
def ctr(p): return (P[p]["x"]+P[p]["w"]/2, P[p]["y"]+P[p]["h"]/2)
def dist(a,b):
    (x1,y1),(x2,y2)=ctr(a),ctr(b); return round(math.hypot(x1-x2,y1-y2))
def nm(p): return P[p].get("name") or NAME[p]
for a,b in [("park","supermarket"),("cafe","gym"),("city_hall","library"),("park","theatre"),("police","park"),("bank","city_hall"),("restaurant","hospital"),("office","garage"),("gym","school"),("cafe","supermarket")]:
    f(f"{a}-{b}","distance",f"The {nm(a)} is about {dist(a,b)} map units from the {nm(b)} (centre to centre).")
for p in ("cafe","garage","library","hospital"):
    f(nm(p),"location",f"The {nm(p)} is at map position ({P[p]['x']},{P[p]['y']}).")
json.dump(F,open(f"{ROOT}/world_facts.json","w"),indent=1)
print(len(F),"facts")
