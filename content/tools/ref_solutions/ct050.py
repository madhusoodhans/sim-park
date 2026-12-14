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
