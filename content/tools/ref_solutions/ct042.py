import csv, io
def csv_total(csv_text, column, where_col=None, where_val=None):
    t=0.0
    for r in csv.DictReader(io.StringIO(csv_text)):
        if where_col is None or r[where_col]==where_val:
            t+=float(r[column])
    return t
