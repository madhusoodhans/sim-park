def clean_phone(text):
    d=''.join(ch for ch in text if ch.isdigit())
    if len(d)==11 and d[0]=='1': d=d[1:]
    if len(d)!=10: raise ValueError
    return '(%s) %s-%s'%(d[:3],d[3:6],d[6:])
