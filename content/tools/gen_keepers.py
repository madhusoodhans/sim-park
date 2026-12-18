import json, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
def fmt(p):
    if p == 0: return "free"
    return f"${p:,.2f}" if p != int(p) or p < 10 and False else (f"${int(p):,}" if p == int(p) else f"${p:,.2f}")
# place: (npc, title, [(name, price, unit)], notes, out_of_stock_name or None)
K = {
"cafe": ("cathy", "Ask me about the Café",
  [("latte",4.5,"cup"),("cappuccino",4.25,"cup"),("drip coffee",3.0,"cup"),("croissant",3.75,"each"),("blueberry muffin",3.5,"each"),
   ("cinnamon roll",4.0,"each"),("turkey sandwich",8.5,"each"),("iced tea",3.25,"cup")],
  ["The Café opened in 2009.","Cathy Morgan bought it in 2018 from her aunt.","It is open 07:00-19:00.","Pastries are baked fresh each morning."], "cinnamon roll"),
"supermarket": ("dennis", "Ask me about the Supermarket",
  [("milk",3.89,"gallon"),("bread loaf",2.99,"loaf"),("eggs",3.49,"dozen"),("bananas",0.59,"lb"),("apples",1.79,"lb"),
   ("chicken breast",4.99,"lb"),("salmon fillet",11.99,"lb"),("coffee beans",8.99,"12 oz"),("rice",6.49,"5 lb")],
  ["The Supermarket opened in 1998.","It has 12 checkout lanes.","It is open 07:00-19:00.","The meat and fish counter is at the back."], "salmon fillet"),
"city_hall": ("laura", "Ask me about City Hall",
  [("parking permit",60,"year"),("dog licence",25,"each"),("business licence",150,"each"),("building permit",120,"each"),
   ("marriage licence",50,"each"),("copy of a birth certificate",15,"each")],
  ["The city council meets on the first Tuesday of the month.","Mayor Susan Bennett chairs the meetings.","The council has 7 seats and the mayor holds the casting vote.","Permits and licences are handled at the clerk's desk."], None),
"library": ("richard", "Ask me about the Library",
  [("library card",0,"each"),("printing",0.15,"page"),("late fee",0.25,"day"),("meeting room",10,"hour"),("paperback from the sale shelf",1.0,"each")],
  ["The Library opened in 1961.","It holds 52,000 items.","It is open 07:00-19:00.","The sale shelf is by the front desk."], None),
"hospital": ("monica", "Ask me about the Hospital",
  [("urgent-care visit",75,"visit"),("emergency room copay",150,"visit"),("flu shot",30,"shot"),("X-ray",120,"each"),("GP visit",40,"visit")],
  ["The Hospital opened in 1974.","It has 60 beds.","Flu shots are free for seniors.","The emergency room is open around the clock."], "X-ray"),
"gym": ("tim", "Ask me about the Gym",
  [("monthly membership",39,"month"),("annual membership",390,"year"),("day pass",12,"day"),("personal training session",55,"session"),
   ("child swim lesson",20,"lesson"),("towel rental",2,"each")],
  ["The Gym opened in 2005.","It has a 25-metre pool.","There are 40 machines on the floor.","Staff passes for the Café team are billed monthly."], None),
"garage": ("joshua", "Ask me about the Auto Garage",
  [("oil change",49.99,"each"),("tyre rotation",25,"each"),("brake pads",180,"axle"),("car battery",140,"each"),("state inspection",35,"each"),
   ("diagnostic check",80,"each"),("wheel alignment",90,"each"),("labour",95,"hour")],
  ["The Auto Garage has been open since 1988.","Joshua Reed took over from his father in 2016.","State inspections are done while you wait.","Labour is billed by the hour."], "car battery"),
"restaurant": ("paul", "Ask me about the Restaurant",
  [("burger",14,"each"),("margherita pizza",15,"each"),("pasta",16,"plate"),("steak",29,"plate"),("house salad",9,"each"),("soda",3,"glass"),
   ("beer",6,"glass"),("dessert",8,"each"),("kids' meal",7,"each")],
  ["The Restaurant opened in 2001.","It has 48 seats.","It is open 07:00-19:00.","The kids' meal comes with a soda."], None),
"park": ("ryan", "Ask me about the Park",
  [("park entry",0,"visit"),("picnic shelter",40,"day"),("kayak rental",20,"hour"),("fishing permit",15,"year"),("parking",3,"day")],
  ["Maple Pond is 4 acres.","There are 3.2 miles of trails.","There is an off-leash dog area.","Kayaks are rented from the pond hut."], None),
"bank": ("michael", "Ask me about the Bank",
  [("checking account fee",5,"month"),("savings rate",3.5,"% APY"),("outgoing wire",25,"each"),("cashier's cheque",10,"each"),
   ("safe-deposit box",60,"year"),("currency exchange fee",2,"%"),("personal loan rate",9.5,"% APR")],
  ["The checking fee is waived with a $1,500 balance.","The savings rate is 3.5% APY.","Personal loans are 9.5% APR.","Currency exchange costs 2%."], None),
"office": ("helen", "Ask me about the Tech Office",
  [("coworking day pass",20,"day"),("desk",250,"month"),("meeting room",30,"hour"),("3D-printer time",5,"hour")],
  ["The Tech Office is a small software company with a coworking space.","There are 18 desks.","Helen Brooks is the software lead.","It is open 07:00-19:00."], None),
"theatre": ("robert", "Ask me about the Theatre",
  [("adult ticket",18,"each"),("child ticket",10,"each"),("senior ticket",12,"each"),("popcorn",6,"each"),("season pass",120,"each")],
  ["The Theatre opened in 1931 as a cinema.","It became the community theatre in 1987.","It has 312 seats.","Popcorn is sold at the lobby counter."], "season pass"),
"police": ("karen", "Ask me about the Police Station",
  [("police-clearance letter",25,"each"),("accident report copy",10,"each"),("fingerprinting",20,"each"),("bike registration",0,"each"),("parking fine",45,"each")],
  ["The non-emergency number is 555-0142.","The station has 1 sergeant and 8 officers.","For emergencies call 911.","Bike registration is free."], None),
"school": ("julie", "Ask me about the School",
  [("school lunch",3.75,"each"),("bus pass",30,"month"),("yearbook",35,"each"),("polo uniform shirt",14,"each")],
  ["The School has 640 students.","The school year starts on the first Monday of September.","The science fair is held each March.","The School combines elementary and high school."], None),
}
# (question, answer_key). Keys: numbers; decimals as text alternatives.
QA = {
"cafe": [("How much is a latte?","4.50|4.5"),("What does a cappuccino cost?","4.25"),("How much is a turkey sandwich?","8.50|8.5"),("What year did the Café open?","2009")],
"supermarket": [("How much is a gallon of milk?","3.89"),("What do eggs cost per dozen?","3.49"),("How much is a pound of chicken breast?","4.99"),("How many checkout lanes do you have?","12|twelve")],
"city_hall": [("How much is an annual parking permit?","60"),("What does a dog licence cost?","25"),("How much is a building permit?","120"),("What day does the city council meet?","Tuesday")],
"library": [("How much is the late fee per day?","0.25|25 cents"),("How much does printing cost per page?","0.15|15 cents"),("How much is the meeting room per hour?","10"),("How many items does the Library hold?","52000|52,000")],
"hospital": [("How much is a flu shot?","30"),("What is the emergency room copay?","150"),("How much is a GP visit?","40"),("How many beds does the Hospital have?","60")],
"gym": [("How much is a monthly membership?","39"),("What does a day pass cost?","12"),("How much is a child swim lesson?","20"),("How long is the pool, in metres?","25")],
"garage": [("How much is an oil change?","49.99"),("What does a state inspection cost?","35"),("How much is labour per hour?","95"),("How much is a wheel alignment?","90")],
"restaurant": [("How much is the burger?","14"),("What does the steak cost?","29"),("How much is a kids' meal?","7"),("How many seats does the Restaurant have?","48")],
"park": [("How much is parking per day?","3"),("How much does a kayak rental cost per hour?","20"),("How much is the picnic shelter per day?","40"),("How many miles of trails are there?","3.2")],
"bank": [("What is the savings rate?","3.5"),("How much is an outgoing wire?","25"),("How much is a safe-deposit box per year?","60"),("What balance waives the checking fee?","1500|1,500")],
"office": [("How much is a coworking day pass?","20"),("What does a desk cost per month?","250"),("How much is the meeting room per hour?","30"),("How many desks are there?","18")],
"theatre": [("How much is an adult ticket?","18"),("What does a senior ticket cost?","12"),("How much is popcorn?","6"),("How many seats does the Theatre have?","312")],
"police": [("How much is a police-clearance letter?","25"),("What is the fine for parking?","45"),("What is the non-emergency number?","555-0142|555 0142"),("How much does fingerprinting cost?","20")],
"school": [("How much is a school lunch?","3.75"),("How much is the monthly bus pass?","30"),("How much is the yearbook?","35"),("How many students attend the School?","640")],
}
keepers = {}
for pid, (npc, title, items, notes, oos) in K.items():
    keepers[pid] = {"npc": npc, "title": title, "hours": "07:00-19:00",
        "items": [{"name": n, "price": p, "price_text": ("free" if p == 0 else ("$%.2f" % p if p != int(p) else "$%d" % p)) if "%" not in u else (f"{p}%"+(" APY" if "APY" in u else " APR" if "APR" in u else "")),
                   "unit": u, "in_stock": n != oos} for n, p, u in items],
        "notes": notes}
json.dump(keepers, open(f"{ROOT}/keepers.json", "w"), indent=1, ensure_ascii=False)
qa = []
for pid, qs in QA.items():
    for q, k in qs:
        qa.append({"id": f"kq{len(qa)+1:02d}", "npc": K[pid][0], "question": q, "answer_key": k})
json.dump(qa, open(f"{ROOT}/keeper_qa.json", "w"), indent=1, ensure_ascii=False)
print(len(keepers), "keepers", len(qa), "questions")
