def sales_tax(subtotal_cents):
    tax=(subtotal_cents*8+50)//100
    return (tax, subtotal_cents+tax)
