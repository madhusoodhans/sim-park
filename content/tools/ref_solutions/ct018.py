def can_rent_kayak(age, has_adult):
    if age>=16: return True
    return age>=8 and bool(has_adult)
