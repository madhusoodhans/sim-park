import re
from collections import Counter
def top_words(text, n):
    ws=re.findall(r'[a-z]+', text.lower())
    c=Counter(ws)
    return sorted(c.items(), key=lambda kv:(-kv[1],kv[0]))[:n]
