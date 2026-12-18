def traffic_light_state(t):
    p=t%60
    if p<30: return 'green'
    if p<35: return 'yellow'
    return 'red'
