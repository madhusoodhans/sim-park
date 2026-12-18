def parse_transfer(line):
    parts=[p.strip() for p in line.split(':')]
    if len(parts)!=3: raise ValueError
    s,r,a=parts
    if not a.isdigit() or int(a)<=0: raise ValueError
    return {'sender':s,'receiver':r,'amount':int(a)}
