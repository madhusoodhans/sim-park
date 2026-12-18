def binary_search(items, target):
    lo,hi=0,len(items)-1
    while lo<=hi:
        m=(lo+hi)//2
        if items[m]==target: return m
        if items[m]<target: lo=m+1
        else: hi=m-1
    return -1
