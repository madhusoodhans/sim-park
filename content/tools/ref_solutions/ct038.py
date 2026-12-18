def median_wait(minutes):
    if not minutes: raise ValueError
    s=sorted(minutes); n=len(s)
    if n%2: return float(s[n//2])
    return (s[n//2-1]+s[n//2])/2
