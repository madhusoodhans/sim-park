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
