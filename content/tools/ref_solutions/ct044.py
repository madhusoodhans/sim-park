def lunch_balance(balance_cents, lunches):
    n=min(lunches, balance_cents//375)
    return (n, balance_cents-375*n)
