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
