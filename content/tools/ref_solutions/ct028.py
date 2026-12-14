def grant_permits(requests):
    out=[]
    for r in requests:
        if r not in out and len(out)<4: out.append(r)
    return out
