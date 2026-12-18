def council_result(votes, mayor_vote):
    y=votes.count('yes'); n=votes.count('no')
    if y>n: return 'passed'
    if n>y: return 'failed'
    return 'passed' if mayor_vote=='yes' else 'failed'
