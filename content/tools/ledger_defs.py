import csv, os
LD = os.path.join(os.path.dirname(__file__), "..", "ledgers")
NUM={
 "cafe_takings":("day","qty","unit_price"),
 "garage_invoices":("qty","unit_price"),
 "gym_memberships":("fee_usd",),
 "supermarket_sales":("day","qty","unit_price"),
 "bank_ledger":("day","amount_usd"),
 "park_permits":("day","units","fee_usd"),
 "restaurant_takings":("day","amount_usd"),
 "school_lunches":("week","lunches_paid","unit_price","lunches_free"),
 "hospital_visits":("day","copay_usd"),
 "city_permits":("fee_usd","paid_usd"),
}
def rows(name):
    with open(f"{LD}/{name}.csv") as f:
        return [{k:(float(v) if k in NUM.get(name,()) else v) for k,v in r.items()} for r in csv.DictReader(f)]
def S(it): return sum(it)
def r2(x): return round(x,2)
T=[]
def t(led,prompt,fn,tol=0.01): T.append((led,prompt,fn,tol))
def N(led,prompt,fn): t(led,prompt,fn,0)
rev=lambda R:S(r["qty"]*r["unit_price"] for r in R)
# cafe_takings
c="cafe_takings"
t(c,"In cafe_takings.csv, what is the total revenue (qty * unit_price summed) in dollars?",rev)
t(c,"In cafe_takings.csv, what is the total revenue in dollars for item 'latte'?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["item"]=="latte"))
N(c,"In cafe_takings.csv, how many items were sold in total (sum of qty)?",lambda R:S(r["qty"] for r in R))
t(c,"In cafe_takings.csv, what is the revenue in dollars from the 'delivery' channel?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["channel"]=="delivery"))
t(c,"In cafe_takings.csv, what percentage of total revenue came from the 'takeaway' channel? Round to 2 decimals.",lambda R:r2(100*S(r["qty"]*r["unit_price"] for r in R if r["channel"]=="takeaway")/rev(R)))
N(c,"In cafe_takings.csv, how many croissants were sold on days 10 to 20 inclusive?",lambda R:S(r["qty"] for r in R if r["item"]=="croissant" and 10<=r["day"]<=20))
t(c,"In cafe_takings.csv, Cathy Morgan owes Tim Baker $180 for her staff's gym passes. How many dollars of revenue remain after paying that debt out of total revenue?",lambda R:rev(R)-180)
t(c,"In cafe_takings.csv, what is the revenue in dollars for all sales on day 15 or later, rounded to 2 decimals?",lambda R:r2(S(r["qty"]*r["unit_price"] for r in R if r["day"]>=15)))
t(c,"In cafe_takings.csv, what is the 'dine-in' revenue in dollars for the item 'cappuccino'?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["item"]=="cappuccino" and r["channel"]=="dine-in"))
# garage_invoices
g="garage_invoices"
t(g,"In garage_invoices.csv, what is the total value of all invoices (qty * unit_price) in dollars?",rev)
t(g,"In garage_invoices.csv, what is the total in dollars of invoices with status 'paid'?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["status"]=="paid"))
t(g,"In garage_invoices.csv, what is the total in dollars of invoices with status 'pending'?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["status"]=="pending"))
N(g,"In garage_invoices.csv, how many labour hours (service 'labour (hours)') were invoiced in total?",lambda R:S(r["qty"] for r in R if r["service"]=="labour (hours)"))
N(g,"In garage_invoices.csv, how many invoices have status 'cancelled'?",lambda R:sum(1 for r in R if r["status"]=="cancelled"))
t(g,"In garage_invoices.csv, what is the total in dollars of 'oil change' invoices that are not cancelled?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["service"]=="oil change" and r["status"]!="cancelled"))
t(g,"In garage_invoices.csv, what is the largest single invoice total (qty * unit_price) in dollars?",lambda R:max(r["qty"]*r["unit_price"] for r in R))
t(g,"In garage_invoices.csv, what percentage of all invoices (by count) are paid? Round to 2 decimals.",lambda R:r2(100*sum(1 for r in R if r["status"]=="paid")/len(R)))
t(g,"In garage_invoices.csv, apply a 10 per cent discount to all non-cancelled invoices for customer 'Emma Collins'. What is the discounted total in dollars, rounded to 2 decimals?",lambda R:r2(0.9*S(r["qty"]*r["unit_price"] for r in R if r["customer"]=="Emma Collins" and r["status"]!="cancelled")))
# gym_memberships
m="gym_memberships"
t(m,"In gym_memberships.csv, what is the total fee_usd over all rows, in dollars?",lambda R:S(r["fee_usd"] for r in R))
t(m,"In gym_memberships.csv, what is the total fee_usd in dollars of members whose status is 'active'?",lambda R:S(r["fee_usd"] for r in R if r["status"]=="active"))
N(m,"In gym_memberships.csv, how many members are on the 'annual' plan?",lambda R:sum(1 for r in R if r["plan"]=="annual"))
N(m,"In gym_memberships.csv, how many members have status 'cancelled'?",lambda R:sum(1 for r in R if r["status"]=="cancelled"))
t(m,"In gym_memberships.csv, what is the total fee_usd in dollars of 'monthly' members who are 'frozen'?",lambda R:S(r["fee_usd"] for r in R if r["plan"]=="monthly" and r["status"]=="frozen"))
t(m,"In gym_memberships.csv, what percentage of members are 'active'? Round to 2 decimals.",lambda R:r2(100*sum(1 for r in R if r["status"]=="active")/len(R)))
t(m,"In gym_memberships.csv, what is the average fee_usd per row in dollars, rounded to 2 decimals?",lambda R:r2(S(r["fee_usd"] for r in R)/len(R)))
t(m,"In gym_memberships.csv, active members on the 'monthly' plan pay once a month. What is the monthly income in dollars from active monthly members?",lambda R:S(r["fee_usd"] for r in R if r["plan"]=="monthly" and r["status"]=="active"))
# supermarket_sales
s="supermarket_sales"
t(s,"In supermarket_sales.csv, what is the total revenue (qty * unit_price) in dollars?",rev)
t(s,"In supermarket_sales.csv, what is the total revenue in dollars for item 'milk (gallon)'?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["item"]=="milk (gallon)"))
N(s,"In supermarket_sales.csv, how many units were sold in total (sum of qty)?",lambda R:S(r["qty"] for r in R))
N(s,"In supermarket_sales.csv, how many 'eggs (dozen)' were sold on days 1 to 15 inclusive?",lambda R:S(r["qty"] for r in R if r["item"]=="eggs (dozen)" and r["day"]<=15))
t(s,"In supermarket_sales.csv, what percentage of total revenue is 'chicken breast (lb)'? Round to 2 decimals.",lambda R:r2(100*S(r["qty"]*r["unit_price"] for r in R if r["item"]=="chicken breast (lb)")/rev(R)))
t(s,"In supermarket_sales.csv, what is the revenue in dollars on day 7?",lambda R:S(r["qty"]*r["unit_price"] for r in R if r["day"]==7))
t(s,"In supermarket_sales.csv, what is the average revenue per day over days 1 to 30, in dollars, rounded to 2 decimals?",lambda R:r2(rev(R)/30))
t(s,"In supermarket_sales.csv, what is the largest single-row revenue (qty * unit_price) in dollars?",lambda R:max(r["qty"]*r["unit_price"] for r in R))
# bank_ledger
b="bank_ledger"
t(b,"In bank_ledger.csv, what is the total of all 'in' entries, in dollars?",lambda R:S(r["amount_usd"] for r in R if r["direction"]=="in"))
t(b,"In bank_ledger.csv, what is the total of all 'out' entries, in dollars?",lambda R:S(r["amount_usd"] for r in R if r["direction"]=="out"))
t(b,"In bank_ledger.csv, what is the closing balance (all 'in' minus all 'out') in dollars?",lambda R:S(r["amount_usd"] if r["direction"]=="in" else -r["amount_usd"] for r in R))
t(b,"In bank_ledger.csv, how many dollars were deposited in total (type 'deposit')?",lambda R:S(r["amount_usd"] for r in R if r["type"]=="deposit"))
t(b,"In bank_ledger.csv, what is the total of interest entries (type 'interest') in dollars?",lambda R:S(r["amount_usd"] for r in R if r["type"]=="interest"))
N(b,"In bank_ledger.csv, how many entries are there with type 'withdrawal'?",lambda R:sum(1 for r in R if r["type"]=="withdrawal"))
t(b,"In bank_ledger.csv, what was the balance (in minus out) counting only entries with day <= 15, in dollars?",lambda R:S(r["amount_usd"] if r["direction"]=="in" else -r["amount_usd"] for r in R if r["day"]<=15))
t(b,"In bank_ledger.csv, what percentage of the total 'in' amount is made up of interest entries? Round to 2 decimals.",lambda R:r2(100*S(r["amount_usd"] for r in R if r["type"]=="interest")/S(r["amount_usd"] for r in R if r["direction"]=="in")))
t(b,"In bank_ledger.csv, what is the largest single 'out' entry in dollars?",lambda R:max(r["amount_usd"] for r in R if r["direction"]=="out"))
t(b,"In bank_ledger.csv, if the bank charges a 2 per cent currency tax on all 'deposit' entries, how many dollars is that (round to 2 decimals)?",lambda R:r2(0.02*S(r["amount_usd"] for r in R if r["type"]=="deposit")))
# park_permits
h="park_permits"
t(h,"In park_permits.csv, what is the total of fee_usd over all rows, in dollars?",lambda R:S(r["fee_usd"] for r in R))
t(h,"In park_permits.csv, what is the total fee in dollars for rows where paid is 'no'?",lambda R:S(r["fee_usd"] for r in R if r["paid"]=="no"))
N(h,"In park_permits.csv, how many rows have paid 'yes'?",lambda R:sum(1 for r in R if r["paid"]=="yes"))
N(h,"In park_permits.csv, how many kayak hours (units for permit 'kayak rental') were booked in total?",lambda R:S(r["units"] for r in R if r["permit"]=="kayak rental"))
t(h,"In park_permits.csv, what is the total fee in dollars for permit 'picnic shelter'?",lambda R:S(r["fee_usd"] for r in R if r["permit"]=="picnic shelter"))
t(h,"In park_permits.csv, what is the average fee_usd per row in dollars, rounded to 2 decimals?",lambda R:r2(S(r["fee_usd"] for r in R)/len(R)))
t(h,"In park_permits.csv, what is the fee in dollars for the row with the greatest number of units (first such row)?",lambda R:max(R,key=lambda r:r["units"])["fee_usd"])
t(h,"In park_permits.csv, the park keeps 15 per cent of the fees from paid rows for trail upkeep. How many dollars is that (round to 2 decimals)?",lambda R:r2(0.15*S(r["fee_usd"] for r in R if r["paid"]=="yes")))
# restaurant_takings
i="restaurant_takings"
t(i,"In restaurant_takings.csv, what is the total takings in dollars?",lambda R:S(r["amount_usd"] for r in R))
t(i,"In restaurant_takings.csv, what are the total takings in dollars from 'food'?",lambda R:S(r["amount_usd"] for r in R if r["category"]=="food"))
t(i,"In restaurant_takings.csv, what are the takings in dollars from 'drinks'?",lambda R:S(r["amount_usd"] for r in R if r["category"]=="drinks"))
t(i,"In restaurant_takings.csv, what is the average takings per day over days 1 to 30, in dollars, rounded to 2 decimals?",lambda R:r2(S(r["amount_usd"] for r in R)/30))
t(i,"In restaurant_takings.csv, what percentage of total takings are 'dessert' takings? Round to 2 decimals.",lambda R:r2(100*S(r["amount_usd"] for r in R if r["category"]=="dessert")/S(r["amount_usd"] for r in R)))
N(i,"In restaurant_takings.csv, on which day number were the total takings highest (sum over all categories for that day)?",lambda R:max({d:S(r["amount_usd"] for r in R if r["day"]==d) for d in set(r["day"] for r in R)}.items(),key=lambda kv:(kv[1],-kv[0]))[0])
t(i,"In restaurant_takings.csv, what are the total takings in dollars for days 1 to 7?",lambda R:S(r["amount_usd"] for r in R if r["day"]<=7))
# school_lunches
a="school_lunches"
t(a,"In school_lunches.csv, what is the total revenue (lunches_paid * unit_price) in dollars?",lambda R:S(r["lunches_paid"]*r["unit_price"] for r in R))
N(a,"In school_lunches.csv, how many free lunches (lunches_free) were served in total?",lambda R:S(r["lunches_free"] for r in R))
t(a,"In school_lunches.csv, what is the total revenue in dollars from the 'high' group?",lambda R:S(r["lunches_paid"]*r["unit_price"] for r in R if r["group"]=="high"))
t(a,"In school_lunches.csv, what is the revenue in dollars for week 3?",lambda R:S(r["lunches_paid"]*r["unit_price"] for r in R if r["week"]==3))
t(a,"In school_lunches.csv, what percentage of all lunches served (paid + free) were free? Round to 2 decimals.",lambda R:r2(100*S(r["lunches_free"] for r in R)/S(r["lunches_paid"]+r["lunches_free"] for r in R)))
N(a,"In school_lunches.csv, how many paid lunches were served to the 'elementary' group?",lambda R:S(r["lunches_paid"] for r in R if r["group"]=="elementary"))
t(a,"In school_lunches.csv, what is the value in dollars of the free lunches at the unit_price (lunches_free * unit_price summed)?",lambda R:S(r["lunches_free"]*r["unit_price"] for r in R))
# hospital_visits
c2="hospital_visits"
t(c2,"In hospital_visits.csv, what is the total copay_usd collected in dollars?",lambda R:S(r["copay_usd"] for r in R))
N(c2,"In hospital_visits.csv, how many visits were by patient_kind 'child'?",lambda R:sum(1 for r in R if r["patient_kind"]=="child"))
t(c2,"In hospital_visits.csv, what is the total copay in dollars for treatment 'x-ray'?",lambda R:S(r["copay_usd"] for r in R if r["treatment"]=="x-ray"))
N(c2,"In hospital_visits.csv, how many visits had no copay (copay_usd = 0)?",lambda R:sum(1 for r in R if r["copay_usd"]==0))
t(c2,"In hospital_visits.csv, what is the average copay_usd over visits that were charged (copay > 0), in dollars, rounded to 2 decimals?",lambda R:r2(S(r["copay_usd"] for r in R if r["copay_usd"]>0)/sum(1 for r in R if r["copay_usd"]>0)))
t(c2,"In hospital_visits.csv, how many dollars of copay were collected on days 1 to 15?",lambda R:S(r["copay_usd"] for r in R if r["day"]<=15))
N(c2,"In hospital_visits.csv, how many 'emergency' visits were there?",lambda R:sum(1 for r in R if r["treatment"]=="emergency"))
# city_permits
k="city_permits"
t(k,"In city_permits.csv, what is the total fee_usd owed in dollars?",lambda R:S(r["fee_usd"] for r in R))
t(k,"In city_permits.csv, what is the total amount paid_usd in dollars?",lambda R:S(r["paid_usd"] for r in R))
t(k,"In city_permits.csv, what is the total fee still unpaid (fee_usd minus paid_usd) in dollars?",lambda R:S(r["fee_usd"]-r["paid_usd"] for r in R))
N(k,"In city_permits.csv, how many permits have been paid in full?",lambda R:sum(1 for r in R if r["paid_usd"]>=r["fee_usd"]))
t(k,"In city_permits.csv, what percentage of the total fees has been paid? Round to 2 decimals.",lambda R:r2(100*S(r["paid_usd"] for r in R)/S(r["fee_usd"] for r in R)))
t(k,"In city_permits.csv, what is the total fee in dollars of permits of type 'business licence'?",lambda R:S(r["fee_usd"] for r in R if r["type"]=="business licence"))
N(k,"In city_permits.csv, how many 'dog licence' permits are listed?",lambda R:sum(1 for r in R if r["type"]=="dog licence"))
t(k,"In city_permits.csv, how many dollars are unpaid on 'building permit' rows (fee_usd minus paid_usd)?",lambda R:S(r["fee_usd"]-r["paid_usd"] for r in R if r["type"]=="building permit"))
