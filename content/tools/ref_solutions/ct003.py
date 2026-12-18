def bus_schedule(first_minute, interval, count):
    return [first_minute+interval*i for i in range(count)]
