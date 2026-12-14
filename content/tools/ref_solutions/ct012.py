import math
def parking_fee(hours):
    if hours<=1: return 0
    return min(12, 2*math.ceil(hours-1))
