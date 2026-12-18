def tickets_closed(hours):
    if hours<=6: return 24*hours
    return 24*6+18*(hours-6)
