MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December']
LENS=[31,28,31,30,31,30,31,31,30,31,30,31]
def day_of_year(month, day):
    if month not in MONTHS: raise ValueError
    i=MONTHS.index(month)
    if not 1<=day<=LENS[i]: raise ValueError
    return sum(LENS[:i])+day
