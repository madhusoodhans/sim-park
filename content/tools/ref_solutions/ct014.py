def membership_proration(day, days_in_month):
    n=days_in_month-day+1
    return (3900*n*2+days_in_month)//(2*days_in_month)
