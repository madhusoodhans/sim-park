def loyalty_points(spend_cents, premium):
    return (spend_cents//100)*(2 if premium else 1)
