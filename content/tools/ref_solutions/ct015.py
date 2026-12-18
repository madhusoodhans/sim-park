def exchange_fee(dollars):
    total=dollars*100
    fee=total*2//100
    return (fee, total-fee)
