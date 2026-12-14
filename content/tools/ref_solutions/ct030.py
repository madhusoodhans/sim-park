def coworking_allowed(days, has_membership):
    return bool(has_membership) or days<=14
