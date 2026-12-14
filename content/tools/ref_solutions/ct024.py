def net_balance(entries):
    b=0
    for d,a in entries:
        if d=='deposit': b+=a
        elif d=='withdrawal': b-=a
        else: raise ValueError(d)
    return b
