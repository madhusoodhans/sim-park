PRICES={'latte':450,'cappuccino':425,'drip coffee':300,'croissant':375,'blueberry muffin':350}
def cafe_bill(order):
    return sum(PRICES[k]*q for k,q in order.items())
