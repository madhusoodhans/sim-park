import math
def backups_needed(hours):
    if hours<=0: return 0
    return math.ceil(hours/6)
