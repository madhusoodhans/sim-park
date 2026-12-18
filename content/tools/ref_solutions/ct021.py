def chainring_teeth(ratio, cog):
    t=ratio*cog
    if abs(t-round(t))>1e-9: raise ValueError
    return int(round(t))
