def spotlight_cues(seconds):
    n=0
    cyc=0
    while cyc*24<seconds:
        for s in (0,5,10):
            if cyc*24+s<seconds: n+=1
        cyc+=1
    return n
