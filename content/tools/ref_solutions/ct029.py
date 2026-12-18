def parking_fine(prior_offences, hours_over):
    fine=90 if prior_offences>0 else 45
    if hours_over>2: fine+=20
    return fine
