def unpaid_fees(rows):
    t=0; names=set()
    for r in rows:
        if r['paid']=='no':
            t+=r['fee_cents']; names.add(r['member'])
    return (t, sorted(names))
