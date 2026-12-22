# Questopia "Tech Office" code tasks: (entry, prompt, reference solution, tests)
C=[]
def c(entry,prompt,ref,tests): C.append((entry,prompt,ref.strip("\n")+"\n",tests.strip("\n")+"\n"))

c("dollars_to_cents","The Tech Office billing tool stores money in cents. Write dollars_to_cents(dollars, cents) returning the total in cents, where 1 dollar = 100 cents (both arguments are non-negative integers).",
r'''
def dollars_to_cents(dollars, cents):
    return dollars*100+cents
''',r'''
def test_a():
    assert dollars_to_cents(0,0)==0
    assert dollars_to_cents(4,50)==450
    assert dollars_to_cents(180,0)==18000
    assert dollars_to_cents(0,99)==99
''')
c("cents_to_dollars","Write cents_to_dollars(total) returning a tuple (dollars, cents) for a non-negative integer number of cents, with cents < 100. For example 450 gives (4, 50).",
r'''
def cents_to_dollars(total):
    return divmod(total,100)
''',r'''
def test_a():
    assert cents_to_dollars(0)==(0,0)
    assert cents_to_dollars(450)==(4,50)
    assert cents_to_dollars(99)==(0,99)
    assert cents_to_dollars(18000)==(180,0)
    assert cents_to_dollars(1299)==(12,99)
''')
c("bus_schedule","The Questopia shuttle bus leaves the Park every `interval` minutes. Write bus_schedule(first_minute, interval, count) returning the list of minutes-since-midnight of the first `count` departures starting at first_minute (do NOT wrap at 1440; keep raw values).",
r'''
def bus_schedule(first_minute, interval, count):
    return [first_minute+interval*i for i in range(count)]
''',r'''
def test_a():
    assert bus_schedule(420,30,3)==[420,450,480]
    assert bus_schedule(0,15,0)==[]
    assert bus_schedule(5,60,1)==[5]
    assert bus_schedule(1430,20,2)==[1430,1450]
''')
c("next_day_shift","The 6 pm yoga class at the Gym starts 50 minutes later each day. Write next_day_shift(minute_of_day) returning the next day's start minute of day, wrapping into the range 0..1439 (the day count is ignored).",
r'''
def next_day_shift(minute_of_day):
    return (minute_of_day+50)%1440
''',r'''
def test_a():
    assert next_day_shift(100)==150
    assert next_day_shift(1400)==10
    assert next_day_shift(1389)==1439
    assert next_day_shift(1390)==0
''')
c("overall_ratio","A data pipeline has two stages. Stage one reads `a` records and writes `b` records; stage two reads `c` records and writes `d` records. The overall ratio is (a/b)*(c/d). Write overall_ratio(a, b, c, d) returning that value as a float.",
r'''
def overall_ratio(a, b, c, d):
    return (a/b)*(c/d)
''',r'''
def test_a():
    assert overall_ratio(48,12,64,16)==16.0
    assert overall_ratio(30,10,20,10)==6.0
    assert abs(overall_ratio(40,12,50,16)-10.416666)<1e-3
''')
c("fan_rpm","A server-room fan is driven through gearing with an overall ratio of 16. Write fan_rpm(motor_rpm) returning motor_rpm * 16 as a float.",
r'''
def fan_rpm(motor_rpm):
    return motor_rpm*16.0
''',r'''
def test_a():
    assert fan_rpm(5)==80
    assert fan_rpm(0)==0
    assert fan_rpm(2.5)==40
''')
c("traffic_light_state","The traffic light at Main Street and Maple Avenue runs a 60 second cycle: green for 0-30 s, yellow for 30-35 s, red for 35-60 s. Write traffic_light_state(t) returning 'green', 'yellow' or 'red' for integer or float second t >= 0 (the cycle repeats every 60 s; each phase covers [start, end)).",
r'''
def traffic_light_state(t):
    p=t%60
    if p<30: return 'green'
    if p<35: return 'yellow'
    return 'red'
''',r'''
def test_a():
    assert traffic_light_state(0)=='green'
    assert traffic_light_state(29.9)=='green'
    assert traffic_light_state(30)=='yellow'
    assert traffic_light_state(35)=='red'
    assert traffic_light_state(59)=='red'
    assert traffic_light_state(60)=='green'
    assert traffic_light_state(125)=='green'
    assert traffic_light_state(94)=='yellow'
''')
c("spotlight_cues","In the Theatre show, a spotlight cue begins at seconds 0, 5 and 10 of each 24 second cycle. Write spotlight_cues(seconds) returning how many cues have BEGUN in the interval [0, seconds).",
r'''
def spotlight_cues(seconds):
    n=0
    cyc=0
    while cyc*24<seconds:
        for s in (0,5,10):
            if cyc*24+s<seconds: n+=1
        cyc+=1
    return n
''',r'''
def test_a():
    assert spotlight_cues(0)==0
    assert spotlight_cues(1)==1
    assert spotlight_cues(6)==2
    assert spotlight_cues(24)==3
    assert spotlight_cues(25)==4
    assert spotlight_cues(48)==6
''')
c("tickets_closed","A Tech Office support engineer closes 24 tickets an hour for the first 6 hours of a shift, then 18 tickets an hour afterwards. Write tickets_closed(hours) returning the total tickets closed (hours may be fractional; return the exact product value as an int or float).",
r'''
def tickets_closed(hours):
    if hours<=6: return 24*hours
    return 24*6+18*(hours-6)
''',r'''
def test_a():
    assert tickets_closed(0)==0
    assert tickets_closed(2)==48
    assert tickets_closed(6)==144
    assert tickets_closed(8)==180
    assert tickets_closed(0.5)==12
''')
c("sales_tax","Sales tax in Questopia is 8 per cent. Write sales_tax(subtotal_cents) taking an integer number of cents and returning a tuple (tax_cents, total_cents), where tax_cents is 8% of the subtotal rounded half up to a whole cent (use integer arithmetic: (subtotal_cents*8+50)//100) and total_cents = subtotal + tax.",
r'''
def sales_tax(subtotal_cents):
    tax=(subtotal_cents*8+50)//100
    return (tax, subtotal_cents+tax)
''',r'''
def test_a():
    assert sales_tax(0)==(0,0)
    assert sales_tax(1000)==(80,1080)
    assert sales_tax(450)==(36,486)
    assert sales_tax(6)==(0,6)
    assert sales_tax(7)==(1,8)
    assert sales_tax(1299)==(104,1403)
''')
c("tip_amount","A Restaurant guest tips a percentage of the bill, rounded UP to a whole cent. Write tip_amount(bill_cents, percent) returning the tip in cents: ceil(bill_cents*percent/100), computed with integer arithmetic ((bill_cents*percent+99)//100). Both arguments are non-negative integers.",
r'''
def tip_amount(bill_cents, percent):
    return (bill_cents*percent+99)//100
''',r'''
def test_a():
    assert tip_amount(5000,20)==1000
    assert tip_amount(0,20)==0
    assert tip_amount(1234,15)==186
    assert tip_amount(1,10)==1
    assert tip_amount(100,0)==0
''')
c("parking_fee","The Park car park charges as follows: the first hour is free; after that $2 per started hour (so 1.5 hours costs $2 and 2.01 hours costs $4); the fee never exceeds $12 per day. Write parking_fee(hours) returning the fee in whole dollars for a stay of `hours` (a float or int >= 0, at most 24).",
r'''
import math
def parking_fee(hours):
    if hours<=1: return 0
    return min(12, 2*math.ceil(hours-1))
''',r'''
def test_a():
    assert parking_fee(0.5)==0
    assert parking_fee(1)==0
    assert parking_fee(1.5)==2
    assert parking_fee(2)==2
    assert parking_fee(2.01)==4
    assert parking_fee(7)==12
    assert parking_fee(24)==12
''')
c("loyalty_points","The Cafe loyalty card gives 1 point per whole dollar spent (ignore leftover cents); members of the card's premium tier get 2 points per whole dollar. Write loyalty_points(spend_cents, premium) returning the points earned, where premium is a bool.",
r'''
def loyalty_points(spend_cents, premium):
    return (spend_cents//100)*(2 if premium else 1)
''',r'''
def test_a():
    assert loyalty_points(450,False)==4
    assert loyalty_points(450,True)==8
    assert loyalty_points(99,True)==0
    assert loyalty_points(0,False)==0
    assert loyalty_points(1250,False)==12
''')
c("membership_proration","The Gym monthly membership is $39 (3900 cents). A member who joins on day `day` of a month with `days_in_month` days pays for days day..days_in_month inclusive, i.e. n = days_in_month-day+1 days. Write membership_proration(day, days_in_month) returning the charge in cents, 3900*n/days_in_month rounded half up to a whole cent (integer arithmetic: (3900*n*2+days_in_month)//(2*days_in_month)).",
r'''
def membership_proration(day, days_in_month):
    n=days_in_month-day+1
    return (3900*n*2+days_in_month)//(2*days_in_month)
''',r'''
def test_a():
    assert membership_proration(1,30)==3900
    assert membership_proration(16,30)==1950
    assert membership_proration(30,30)==130
    assert membership_proration(11,28)==2507
    assert membership_proration(29,31)==377
''')
c("exchange_fee","The Bank charges a 2 per cent currency exchange fee. Write exchange_fee(dollars) taking whole dollars and returning a tuple (fee_cents, net_cents), where total_cents = dollars*100, fee_cents = total_cents*2//100 (floor) and net_cents = total_cents - fee_cents.",
r'''
def exchange_fee(dollars):
    total=dollars*100
    fee=total*2//100
    return (fee, total-fee)
''',r'''
def test_a():
    assert exchange_fee(100)==(200,9800)
    assert exchange_fee(1)==(2,98)
    assert exchange_fee(0)==(0,0)
    assert exchange_fee(250)==(500,24500)
''')
c("cafe_bill","Cafe prices in cents: latte 450, cappuccino 425, drip coffee 300, croissant 375, blueberry muffin 350. Write cafe_bill(order) where order is a dict item->quantity (item names exactly 'latte', 'cappuccino', 'drip coffee', 'croissant', 'blueberry muffin') returning the total in cents; raise KeyError for an unknown item.",
r'''
PRICES={'latte':450,'cappuccino':425,'drip coffee':300,'croissant':375,'blueberry muffin':350}
def cafe_bill(order):
    return sum(PRICES[k]*q for k,q in order.items())
''',r'''
def test_a():
    assert cafe_bill({})==0
    assert cafe_bill({'latte':2})==900
    assert cafe_bill({'croissant':1,'drip coffee':2,'cappuccino':1})==1400
    assert cafe_bill({'blueberry muffin':3,'latte':1})==1500
    try:
        cafe_bill({'pizza':1})
        assert False
    except KeyError:
        pass
''')
c("ticket_price","Theatre ticket prices in dollars: adult 18, child 10, senior 12. Write ticket_price(kind) taking 'adult', 'child' or 'senior' (any case) and returning the price as an int; return None for anything else.",
r'''
def ticket_price(kind):
    return {'adult':18,'child':10,'senior':12}.get(str(kind).lower())
''',r'''
def test_a():
    assert ticket_price('adult')==18
    assert ticket_price('SENIOR')==12
    assert ticket_price('Child')==10
    assert ticket_price('dog') is None
''')
c("can_rent_kayak","At the Park, a visitor aged 16 or older may rent a kayak. A visitor aged 8 to 15 (inclusive) may rent only with an adult present. Anyone under 8 may not. Write can_rent_kayak(age, has_adult) returning a bool.",
r'''
def can_rent_kayak(age, has_adult):
    if age>=16: return True
    return age>=8 and bool(has_adult)
''',r'''
def test_a():
    assert can_rent_kayak(16,False)
    assert can_rent_kayak(40,False)
    assert not can_rent_kayak(15,False)
    assert can_rent_kayak(15,True)
    assert can_rent_kayak(8,True)
    assert not can_rent_kayak(7,True)
''')
c("day_of_year","Write day_of_year(month, day) for a non-leap year (2026) where month is the full English month name ('January'..'December', exact capitalisation). Return the day number 1..365. Raise ValueError for an unknown month or a day outside the month's length.",
r'''
MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December']
LENS=[31,28,31,30,31,30,31,31,30,31,30,31]
def day_of_year(month, day):
    if month not in MONTHS: raise ValueError
    i=MONTHS.index(month)
    if not 1<=day<=LENS[i]: raise ValueError
    return sum(LENS[:i])+day
''',r'''
def test_a():
    assert day_of_year('January',1)==1
    assert day_of_year('March',1)==60
    assert day_of_year('September',7)==250
    assert day_of_year('December',31)==365
    for bad in (('Foo',1),('February',29),('April',31),('May',0)):
        try:
            day_of_year(*bad)
            assert False
        except ValueError:
            pass
''')
c("days_to_release","The Tech Office ships a release every 14 days; day 0 was a release day (so days 0, 14, 28, ... are release days). Write days_to_release(day_number) returning the number of days until the next release: 0 on a release day itself. day_number >= 0.",
r'''
def days_to_release(day_number):
    return (14-day_number%14)%14
''',r'''
def test_a():
    assert days_to_release(0)==0
    assert days_to_release(1)==13
    assert days_to_release(13)==1
    assert days_to_release(14)==0
    assert days_to_release(30)==12
''')
c("chainring_teeth","A bike cog of `cog` teeth must give a gear ratio `ratio` (chainring teeth / cog teeth). Write chainring_teeth(ratio, cog) returning the integer number of chainring teeth; raise ValueError if the result is not a whole number (compare with a tolerance of 1e-9).",
r'''
def chainring_teeth(ratio, cog):
    t=ratio*cog
    if abs(t-round(t))>1e-9: raise ValueError
    return int(round(t))
''',r'''
def test_a():
    assert chainring_teeth(4,12)==48
    assert chainring_teeth(1.5,10)==15
    assert chainring_teeth(0.25,16)==4
    try:
        chainring_teeth(1.5,7)
        assert False
    except ValueError:
        pass
''')
c("weeks_until_resync","A Tech Office server clock drifts 4 minutes a week. Write weeks_until_resync(threshold_minutes) returning the number of whole weeks the clock can run before its drift exceeds the threshold, i.e. the largest w with 4*w <= threshold_minutes.",
r'''
def weeks_until_resync(threshold_minutes):
    return int(threshold_minutes//4)
''',r'''
def test_a():
    assert weeks_until_resync(15)==3
    assert weeks_until_resync(16)==4
    assert weeks_until_resync(3)==0
    assert weeks_until_resync(0)==0
''')
c("backups_needed","A Tech Office server must be backed up every 6 hours of continuous running. Write backups_needed(hours) returning ceil(hours/6), and 0 when hours <= 0.",
r'''
import math
def backups_needed(hours):
    if hours<=0: return 0
    return math.ceil(hours/6)
''',r'''
def test_a():
    assert backups_needed(0)==0
    assert backups_needed(6)==1
    assert backups_needed(6.5)==2
    assert backups_needed(24)==4
    assert backups_needed(1)==1
''')
c("net_balance","Write net_balance(entries) where entries is a list of (direction, amount) with direction 'deposit' or 'withdrawal'; return the closing balance: deposits minus withdrawals. Raise ValueError for any other direction.",
r'''
def net_balance(entries):
    b=0
    for d,a in entries:
        if d=='deposit': b+=a
        elif d=='withdrawal': b-=a
        else: raise ValueError(d)
    return b
''',r'''
def test_a():
    assert net_balance([])==0
    assert net_balance([('deposit',10),('withdrawal',3),('deposit',5)])==12
    assert net_balance([('withdrawal',4)])==-4
    try:
        net_balance([('x',1)])
        assert False
    except ValueError:
        pass
''')
c("loan_interest","The Bank's personal loan is 9.5 per cent APR, simple interest. Write loan_interest(principal_dollars, months) returning the interest in whole cents, floored: principal_dollars*100*95*months//12000 (integer arithmetic).",
r'''
def loan_interest(principal_dollars, months):
    return principal_dollars*100*95*months//12000
''',r'''
def test_a():
    assert loan_interest(1200,12)==11400
    assert loan_interest(1000,6)==4750
    assert loan_interest(0,5)==0
    assert loan_interest(180,1)==142
''')
c("parse_transfer","Write parse_transfer(line) parsing 'sender:receiver:amount' (amount in whole dollars) into a dict {'sender':..., 'receiver':..., 'amount': int}. Strip whitespace around the parts. Raise ValueError if the line does not have exactly 3 parts or the amount is not a positive integer.",
r'''
def parse_transfer(line):
    parts=[p.strip() for p in line.split(':')]
    if len(parts)!=3: raise ValueError
    s,r,a=parts
    if not a.isdigit() or int(a)<=0: raise ValueError
    return {'sender':s,'receiver':r,'amount':int(a)}
''',r'''
def test_a():
    assert parse_transfer('cathy:tim:180')=={'sender':'cathy','receiver':'tim','amount':180}
    assert parse_transfer(' a : b : 5 ')=={'sender':'a','receiver':'b','amount':5}
    for bad in ('a:b','a:b:x','a:b:0','a:b:3:4','a:b:-2'):
        try:
            parse_transfer(bad)
            assert False,bad
        except ValueError:
            pass
''')
c("council_result","The Questopia city council has 7 seats; a motion passes with more yes than no votes. Votes is a list of 'yes', 'no' or 'abstain'. If yes and no are tied, the mayor's casting vote (argument mayor_vote, 'yes' or 'no') decides. Write council_result(votes, mayor_vote) returning 'passed' or 'failed'.",
r'''
def council_result(votes, mayor_vote):
    y=votes.count('yes'); n=votes.count('no')
    if y>n: return 'passed'
    if n>y: return 'failed'
    return 'passed' if mayor_vote=='yes' else 'failed'
''',r'''
def test_a():
    assert council_result(['yes']*4+['no']*3,'no')=='passed'
    assert council_result(['yes']*2+['no']*5,'yes')=='failed'
    assert council_result(['yes']*3+['no']*3+['abstain'],'yes')=='passed'
    assert council_result(['yes']*3+['no']*3+['abstain'],'no')=='failed'
    assert council_result(['abstain']*7,'yes')=='passed'
''')
c("grant_permits","City Hall grants at most four building permits per day, in order of request. Write grant_permits(requests) taking a list of applicant names (in order, possibly with duplicates) and returning the list of names granted: the first four distinct names, in order of first appearance.",
r'''
def grant_permits(requests):
    out=[]
    for r in requests:
        if r not in out and len(out)<4: out.append(r)
    return out
''',r'''
def test_a():
    assert grant_permits([])==[]
    assert grant_permits(['a','b','a','c','d','e','f'])==['a','b','c','d']
    assert grant_permits(['x','x','x'])==['x']
''')
c("parking_fine","A Questopia parking fine is $45. A driver with at least one prior offence pays double ($90). If the car was over the limit by more than 2 hours, add $20 after any doubling. Write parking_fine(prior_offences, hours_over) returning the fine in whole dollars.",
r'''
def parking_fine(prior_offences, hours_over):
    fine=90 if prior_offences>0 else 45
    if hours_over>2: fine+=20
    return fine
''',r'''
def test_a():
    assert parking_fine(0,1)==45
    assert parking_fine(0,2)==45
    assert parking_fine(0,3)==65
    assert parking_fine(1,1)==90
    assert parking_fine(4,2.5)==110
''')
c("coworking_allowed","At the Tech Office a visitor without a desk membership may use day passes for at most 14 days in a row; with a membership there is no limit. Write coworking_allowed(days, has_membership) returning a bool.",
r'''
def coworking_allowed(days, has_membership):
    return bool(has_membership) or days<=14
''',r'''
def test_a():
    assert coworking_allowed(14,False)
    assert not coworking_allowed(15,False)
    assert coworking_allowed(60,True)
    assert coworking_allowed(0,False)
''')
c("coworking_cost","The Tech Office coworking day pass is $20, and a desk for the month is $250. Write coworking_cost(days) returning the cheapest cost in dollars for `days` days of use in one month: min(20*days, 250).",
r'''
def coworking_cost(days):
    return min(20*days,250)
''',r'''
def test_a():
    assert coworking_cost(0)==0
    assert coworking_cost(1)==20
    assert coworking_cost(12)==240
    assert coworking_cost(13)==250
    assert coworking_cost(31)==250
''')
c("age_group","Write age_group(age): 'child' for under 13, 'teen' for 13 up to and including 17, 'adult' for 18 up to and including 64, and 'senior' for 65 and over.",
r'''
def age_group(age):
    if age<13: return 'child'
    if age<18: return 'teen'
    if age<65: return 'adult'
    return 'senior'
''',r'''
def test_a():
    assert age_group(12)=='child'
    assert age_group(13)=='teen'
    assert age_group(17)=='teen'
    assert age_group(18)=='adult'
    assert age_group(64)=='adult'
    assert age_group(65)=='senior'
''')
c("snow_day","The School closes for a snow day if at least 6 inches of snow fell, or if at least 3 inches fell and the temperature is 20 degrees F or colder. Write snow_day(inches, temp_f) returning a bool.",
r'''
def snow_day(inches, temp_f):
    return inches>=6 or (inches>=3 and temp_f<=20)
''',r'''
def test_a():
    assert snow_day(6,40)
    assert not snow_day(5.9,40)
    assert snow_day(3,20)
    assert not snow_day(3,21)
    assert not snow_day(2,0)
''')
c("pizza_dough","Restaurant pizza dough: water is 65 per cent of the flour weight, salt is 2 per cent of the flour weight. Write pizza_dough(flour_g) returning (water_g, salt_g) as floats rounded to 1 decimal.",
r'''
def pizza_dough(flour_g):
    return (round(flour_g*0.65,1), round(flour_g*0.02,1))
''',r'''
def test_a():
    assert pizza_dough(1000)==(650.0,20.0)
    assert pizza_dough(0)==(0.0,0.0)
    assert pizza_dough(250)==(162.5,5.0)
''')
c("path_length","Delivery vans drive on the Questopia street grid. Write path_length(points) returning the total Manhattan distance of the route through the list of (x, y) points in order. Return 0 for fewer than 2 points.",
r'''
def path_length(points):
    return sum(abs(a[0]-b[0])+abs(a[1]-b[1]) for a,b in zip(points,points[1:]))
''',r'''
def test_a():
    assert path_length([])==0
    assert path_length([(1,1)])==0
    assert path_length([(0,0),(3,4)])==7
    assert path_length([(0,0),(3,4),(0,0)])==14
''')
c("shift_cipher","Write shift_cipher(text, shift) shifting each ASCII letter forward by `shift` (wrapping a-z / A-Z, any integer shift including negative), leaving other characters unchanged.",
r'''
def shift_cipher(text, shift):
    out=[]
    for ch in text:
        if 'a'<=ch<='z': out.append(chr((ord(ch)-97+shift)%26+97))
        elif 'A'<=ch<='Z': out.append(chr((ord(ch)-65+shift)%26+65))
        else: out.append(ch)
    return ''.join(out)
''',r'''
def test_a():
    assert shift_cipher('abc',1)=='bcd'
    assert shift_cipher('Xyz!',3)=='Abc!'
    assert shift_cipher('bcd',-1)=='abc'
    assert shift_cipher('Hello, Grove',26)=='Hello, Grove'
''')
c("room_plan","The Tech Office has two meeting rooms, 'A' and 'B'. Write room_plan(bookings) where bookings is a list of (name, start_hour, hours) sorted by start_hour. Give each booking the first room ('A' before 'B') that is free at its start hour (a room is free if its previous booking's end hour, start+hours, is <= this start). Return a dict name->room, with None if no room is free.",
r'''
def room_plan(bookings):
    free={'A':0,'B':0}
    out={}
    for name,start,hours in bookings:
        for r in ('A','B'):
            if free[r]<=start:
                free[r]=start+hours
                out[name]=r
                break
        else:
            out[name]=None
    return out
''',r'''
def test_a():
    assert room_plan([])=={}
    r=room_plan([('w',1,3),('x',1,1),('y',2,1),('z',2,1)])
    assert r=={'w':'A','x':'B','y':'B','z':None}
    r=room_plan([('p',1,2),('q',3,1)])
    assert r=={'p':'A','q':'A'}
''')
c("median_wait","Write median_wait(minutes) returning the median of a non-empty list of numbers (average of the two middle values for even length, as a float). Raise ValueError for an empty list.",
r'''
def median_wait(minutes):
    if not minutes: raise ValueError
    s=sorted(minutes); n=len(s)
    if n%2: return float(s[n//2])
    return (s[n//2-1]+s[n//2])/2
''',r'''
def test_a():
    assert median_wait([3,1,2])==2
    assert median_wait([4,1,3,2])==2.5
    assert median_wait([7])==7
    try:
        median_wait([])
        assert False
    except ValueError:
        pass
''')
c("top_words","Write top_words(text, n) returning the n most common words in the text as a list of (word, count), counting lowercase alphabetic words only (lowercase the text, split on non-letters), sorted by count descending then word ascending.",
r'''
import re
from collections import Counter
def top_words(text, n):
    ws=re.findall(r'[a-z]+', text.lower())
    c=Counter(ws)
    return sorted(c.items(), key=lambda kv:(-kv[1],kv[0]))[:n]
''',r'''
def test_a():
    assert top_words('The park, the PARK and a pond.',2)==[('park',2),('the',2)]
    assert top_words('',3)==[]
    assert top_words('b a b a c',3)==[('a',2),('b',2),('c',1)]
''')
c("dedupe_tickets","Write dedupe_tickets(items) removing duplicate ticket numbers from a list while keeping the first occurrence and the original order.",
r'''
def dedupe_tickets(items):
    seen=set(); out=[]
    for i in items:
        if i not in seen:
            seen.add(i); out.append(i)
    return out
''',r'''
def test_a():
    assert dedupe_tickets([3,1,3,2,1])==[3,1,2]
    assert dedupe_tickets([])==[]
    assert dedupe_tickets(['a','a'])==['a']
''')
c("unpaid_fees","Write unpaid_fees(rows) where rows is a list of dicts with keys 'member', 'fee_cents' and 'paid' ('yes'/'no') from the Library; return a tuple (total, names) with the total fee_cents of unpaid rows and the sorted list of unique unpaid member names.",
r'''
def unpaid_fees(rows):
    t=0; names=set()
    for r in rows:
        if r['paid']=='no':
            t+=r['fee_cents']; names.add(r['member'])
    return (t, sorted(names))
''',r'''
def test_a():
    rows=[{'member':'Tim','fee_cents':100,'paid':'no'},{'member':'Emma','fee_cents':50,'paid':'yes'},{'member':'Tim','fee_cents':20,'paid':'no'},{'member':'Ann','fee_cents':5,'paid':'no'}]
    assert unpaid_fees(rows)==(125,['Ann','Tim'])
    assert unpaid_fees([])==(0,[])
''')
c("csv_total","Write csv_total(csv_text, column, where_col=None, where_val=None) which parses CSV text with a header row (use the csv module) and returns the float sum of `column`, optionally only over rows where row[where_col] == where_val.",
r'''
import csv, io
def csv_total(csv_text, column, where_col=None, where_val=None):
    t=0.0
    for r in csv.DictReader(io.StringIO(csv_text)):
        if where_col is None or r[where_col]==where_val:
            t+=float(r[column])
    return t
''',r'''
def test_a():
    s='item,qty,kind\nlatte,3,a\nmuffin,4.5,b\nlatte,2,a\n'
    assert csv_total(s,'qty')==9.5
    assert csv_total(s,'qty','kind','a')==5.0
    assert csv_total(s,'qty','kind','z')==0.0
''')
c("late_fee_cents","A Library book costs $0.25 per day late, with a maximum fee of $5.00 per book. Write late_fee_cents(days_late) returning the fee in cents (0 when days_late <= 0).",
r'''
def late_fee_cents(days_late):
    if days_late<=0: return 0
    return min(500,25*days_late)
''',r'''
def test_a():
    assert late_fee_cents(0)==0
    assert late_fee_cents(-3)==0
    assert late_fee_cents(1)==25
    assert late_fee_cents(20)==500
    assert late_fee_cents(40)==500
    assert late_fee_cents(7)==175
''')
c("lunch_balance","A School lunch costs $3.75 (375 cents). Write lunch_balance(balance_cents, lunches) returning a tuple (lunches_paid, remaining_cents): the student buys lunches one at a time while the remaining balance covers the next lunch, up to `lunches` lunches.",
r'''
def lunch_balance(balance_cents, lunches):
    n=min(lunches, balance_cents//375)
    return (n, balance_cents-375*n)
''',r'''
def test_a():
    assert lunch_balance(1000,5)==(2,250)
    assert lunch_balance(1000,1)==(1,625)
    assert lunch_balance(374,3)==(0,374)
    assert lunch_balance(0,0)==(0,0)
    assert lunch_balance(3750,10)==(10,0)
''')
c("merge_intervals","Write merge_intervals(intervals) taking a list of (start, end) pairs of integers (start <= end) in any order and returning the merged list of tuples sorted by start; intervals that overlap or touch (next.start <= current.end) are merged.",
r'''
def merge_intervals(intervals):
    out=[]
    for s,e in sorted(intervals):
        if out and s<=out[-1][1]:
            out[-1]=(out[-1][0],max(out[-1][1],e))
        else:
            out.append((s,e))
    return out
''',r'''
def test_a():
    assert merge_intervals([])==[]
    assert merge_intervals([(1,3),(2,6),(8,10)])==[(1,6),(8,10)]
    assert merge_intervals([(5,7),(1,2),(2,4)])==[(1,4),(5,7)]
    assert merge_intervals([(1,10),(2,3)])==[(1,10)]
''')
c("binary_search","Write binary_search(items, target) over a list of integers sorted ascending (no duplicates) returning the index of target, or -1 if it is absent.",
r'''
def binary_search(items, target):
    lo,hi=0,len(items)-1
    while lo<=hi:
        m=(lo+hi)//2
        if items[m]==target: return m
        if items[m]<target: lo=m+1
        else: hi=m-1
    return -1
''',r'''
def test_a():
    xs=[1,3,5,7,9,11]
    assert binary_search(xs,1)==0
    assert binary_search(xs,11)==5
    assert binary_search(xs,7)==3
    assert binary_search(xs,4)==-1
    assert binary_search([],1)==-1
''')
c("clean_phone","Write clean_phone(text) cleaning a US phone number: keep only the digits; drop a leading '1' if exactly 11 digits remain; if exactly 10 digits remain return them formatted as '(555) 014-2000' style, i.e. '(AAA) BBB-CCCC'; otherwise raise ValueError.",
r'''
def clean_phone(text):
    d=''.join(ch for ch in text if ch.isdigit())
    if len(d)==11 and d[0]=='1': d=d[1:]
    if len(d)!=10: raise ValueError
    return '(%s) %s-%s'%(d[:3],d[3:6],d[6:])
''',r'''
def test_a():
    assert clean_phone('555-014-2000')=='(555) 014-2000'
    assert clean_phone('+1 (555) 014 2000')=='(555) 014-2000'
    assert clean_phone('5550142000')=='(555) 014-2000'
    for bad in ('555-0142','25550142000','abc'):
        try:
            clean_phone(bad)
            assert False,bad
        except ValueError:
            pass
''')
c("parse_iso_date","Write parse_iso_date(s) parsing a date string 'YYYY-MM-DD' (exactly 4, 2 and 2 digits) into a tuple (year, month, day) of ints. Raise ValueError if the format is wrong, the month is not 1..12, or the day is not valid for that month (use the Gregorian leap-year rule).",
r'''
import re
def parse_iso_date(s):
    m=re.fullmatch(r'(\d{4})-(\d{2})-(\d{2})', s)
    if not m: raise ValueError
    y,mo,d=map(int,m.groups())
    if not 1<=mo<=12: raise ValueError
    leap=(y%4==0 and y%100!=0) or y%400==0
    ml=[31,29 if leap else 28,31,30,31,30,31,31,30,31,30,31][mo-1]
    if not 1<=d<=ml: raise ValueError
    return (y,mo,d)
''',r'''
def test_a():
    assert parse_iso_date('2026-12-11')==(2026,12,11)
    assert parse_iso_date('2024-02-29')==(2024,2,29)
    for bad in ('2026-02-29','2026-13-01','2026-1-1','2026-04-31','hello','2026-00-10'):
        try:
            parse_iso_date(bad)
            assert False,bad
        except ValueError:
            pass
''')
c("roman_numeral","Write roman_numeral(n) converting an integer 1..3999 to a Roman numeral string using standard subtractive notation (e.g. 4 is IV, 1994 is MCMXCIV). Raise ValueError outside 1..3999.",
r'''
def roman_numeral(n):
    if not 1<=n<=3999: raise ValueError
    out=''
    for v,s in [(1000,'M'),(900,'CM'),(500,'D'),(400,'CD'),(100,'C'),(90,'XC'),(50,'L'),(40,'XL'),(10,'X'),(9,'IX'),(5,'V'),(4,'IV'),(1,'I')]:
        while n>=v:
            out+=s; n-=v
    return out
''',r'''
def test_a():
    assert roman_numeral(1)=='I'
    assert roman_numeral(4)=='IV'
    assert roman_numeral(1994)=='MCMXCIV'
    assert roman_numeral(2026)=='MMXXVI'
    assert roman_numeral(3999)=='MMMCMXCIX'
    for bad in (0,4000):
        try:
            roman_numeral(bad)
            assert False
        except ValueError:
            pass
''')
c("rate_limited","The Tech Office API allows at most `limit` requests in any window of `window` seconds. Write rate_limited(timestamps, limit, window) taking a sorted list of request times (seconds) and returning the list of booleans, one per request, True if the request is ALLOWED. A request at time t is allowed if fewer than `limit` previously ALLOWED requests have time > t - window (rejected requests do not count).",
r'''
def rate_limited(timestamps, limit, window):
    allowed=[]
    out=[]
    for t in timestamps:
        n=sum(1 for a in allowed if a>t-window)
        if n<limit:
            allowed.append(t); out.append(True)
        else:
            out.append(False)
    return out
''',r'''
def test_a():
    assert rate_limited([],2,10)==[]
    assert rate_limited([0,1,2,3],2,10)==[True,True,False,False]
    assert rate_limited([0,1,10,11,12],2,10)==[True,True,True,True,False]
    assert rate_limited([0,0,0],1,5)==[True,False,False]
''')
c("lru_run","Write lru_run(capacity, ops) simulating a least-recently-used cache of the given capacity. ops is a list of ('put', key, value) or ('get', key) tuples. A get returns the value (or -1 if absent) and makes a present key most recently used; a put inserts or updates the key (making it most recently used) and evicts the least recently used key when the size would exceed capacity. Return the list of results of the get operations, in order.",
r"""
from collections import OrderedDict
def lru_run(capacity, ops):
    d=OrderedDict()
    out=[]
    for op in ops:
        if op[0]=='get':
            if op[1] in d:
                d.move_to_end(op[1]); out.append(d[op[1]])
            else:
                out.append(-1)
        else:
            d[op[1]]=op[2]; d.move_to_end(op[1])
            while len(d)>capacity: d.popitem(last=False)
    return out
""",r"""
def test_a():
    ops=[('put',1,1),('put',2,2),('get',1),('put',3,3),('get',2),('put',4,4),('get',1),('get',3),('get',4)]
    assert lru_run(2,ops)==[1,-1,-1,3,4]
    assert lru_run(1,[('get',5)])==[-1]
    assert lru_run(2,[('put',1,1),('put',1,9),('get',1)])==[9]
""")
