def ticket_price(kind):
    return {'adult':18,'child':10,'senior':12}.get(str(kind).lower())
