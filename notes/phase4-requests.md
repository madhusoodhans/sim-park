# Phase 4 requests (from B)

## To U (game UI)
- API: GET /api/game now has `name`, `resets` (internal, never show), `clock{hour,text,time_left_s,left_text,warning}`, `keys[].status` = earned|in_progress|current|locked, `keys[].asks` (3 chips), `keys[].clue` (clue id), `current_key`, `tutorial{step,done}`, `load{busy,wait_s,in_flight}`. `day` is gone.
- Events in `events[]`: `day_warning` at 16:00, `loop_reset` at 18:00 (teleport to the Motel door on it), `clue_seen`, `key_earned`, `key_started`.
- Access form: POST /w/api/access {name,email,key} -> {ok,name} or {ok:false,field:"name"|"email"|"key",reason}. GET /w/api/access -> {ok,name} says whether the cookie is already valid (skip the form). The page and assets load unauthenticated; every other /w/ and /t/ call needs the cookie.
- POST /api/game/new accepts {name}; if omitted it uses the name from the access form.
- Chat errors: the stream/`say` can end with {type:"error", reply:"George didn't catch that. Try again in a moment."}: render as a system note. Non-stream /api/player/say returns {error: "<same text>"}.
- GET /api/game/content adds `clues`, `asks` (by key id), new intro slides, how_to_play, controls (E or Space, M, Shift run). `pause.buttons` is unchanged ("Restart the day" is fine, it has no number).

## To W (world)
- clues[].place + offset are all [0,0] for now: tell me if you want other offsets. George's holder_activity is now "sitting on the garden bench outside the Hospital": station him at the bench (place "hospital").
