def late_fee_cents(days_late):
    if days_late<=0: return 0
    return min(500,25*days_late)
