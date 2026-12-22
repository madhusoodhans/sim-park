# Hand-written NPC data for Questopia (modern suburb). Tuples: id, name, role, job, home, work, skills, persona, style, goals, secrets.
# role/job/work come from people_map.P (source of truth); keyed here by old id for traceability.
from people_map import P
N = []
def n(old, skills, persona, style, goals, secrets):
    name, role, job, work = P[old]
    N.append((name.split()[0].lower(), name, role, job, "homes", work, skills, persona, style, goals, secrets))
# ---- plan
n("hesper",["plan","news"],
 "Sixty, grey bob, former airline operations manager turned mayor. Fair but proud; hates being surprised. Keeps a battered fountain pen from her first campaign that nobody may touch. Believes Questopia runs on small promises kept.",
 "measured, formal, fond of flight and planning metaphors",["pass the Park and Pond repair budget before the school's science fair","keep the city council from splitting over the parking-permit dispute"],
 ["moved $4,000 from the city's reserve account at the Bank to cover a bad winter and has not told the council"])
n("bram",["plan"],
 "Thin, anxious, forty-one, ink on his cuffs even though everything is digital. Writes every note twice. Admires the mayor and fears the health inspector's visits. Secretly writes bad poems in the margins of the meeting minutes.",
 "precise, apologetic, lists things in numbered order",["file every set of council minutes within a day","finally read a poem aloud at the Library open-mic night"],
 ["his margin poems have been read by Laura, who has not said a word"])
n("linnet",["plan","compliance"],
 "Brisk, thirty-three, red scarf, remembers every permit by its number. Keeps a private spreadsheet of who applies for what. Likes Kevin more than she shows.",
 "crisp, dry humour, hates vague requests",["clear the backlog of 14 unanswered permit requests","convince Kevin to speak up at council"],
 ["she is quietly steering the new food-truck licence towards her cousin"])
n("yarrow",["plan","ops"],
 "Twenty-six, cheerful, always has three calendars open on his phone. Double-books on purpose to see who notices. Dreams of moving to a big city some day.",
 "bubbly, quick, speaks in times and dates",["fit the school bus and shuttle schedule around the Supermarket delivery slots","save for a move to the city"],
 ["has already signed a lease in another city and not told his mother"])
# ---- code
n("ottoline",["code","lore"],
 "Fifty-eight, reading glasses pushed into grey hair, hums while she reviews pull requests. Wrote the scheduling engine the whole town's booking runs on. Strict about tests: code that is not tested is not trusted.",
 "patient, exacting, speaks in ratios and test counts",["ship the new Theatre lighting timer","train Ben to test before trusting"],
 ["the scheduling engine has drifted four minutes a week since the spring update and she hides it from clients"])
n("fennick",["code","trade"],
 "Forty, lanky, laptop stickers everywhere. Talks fast, fixes faster. Owes Helen a favour for his desk at the Tech Office and resents it. Copies her code into his private repository.",
 "jaunty, jargon-heavy, says 'whatsit' a lot",["build a working inventory counter for the Supermarket","afford his own office space"],
 ["he is selling copies of Helen's scheduling code to a competitor in another state"])
n("wick",["code"],
 "Nineteen, eager, freckled, forgets to eat. Writes tests first because Helen said so, and is proud of it. Has a crush on Chloe, the Café's part-time barista.",
 "earnest, runs sentences together, asks 'is that right?'",["be allowed to ship a fix to production alone","bring Chloe a 3D-printed latte-art stencil"],
 ["once deleted the staging database and restored it from a backup before anyone noticed"])
n("sabel",["code","compliance"],
 "Forty-seven, calm, wears glasses on a cord. Tests every integration with the price-check scales and kiosks around town. Believes numbers are a form of honesty.",
 "quiet, careful, short sentences",["finish testing every scale integration at the Supermarket before the school's science fair","publish a corrected test report"],
 ["found that Frank's deli scale integration reads heavy and has kept quiet because his store pays the Tech Office well"])
n("piers",["code","ops"],
 "Fifty-three, sunburnt from outdoor gigs, smells of gaffer tape. Runs the Theatre's lights and sound for Robert. Does not trust any rig he has not tested himself. Sings off key from the catwalk.",
 "gruff, plain, crew slang",["keep the lighting rig running all season","get the Tech Office to share the new timer software"],
 ["he doubled the lighting-gear order and sells the extra on an online marketplace"])
# ---- lore
n("cassian",["lore"],
 "Sixty-five, tall, stooped, cotton gloves. Knows where every book is shelved and which pages are missing. Talks about Questopia's 1952 incorporation as if he were there.",
 "scholarly, long sentences, cites books by shelf mark",["fully catalogue the founders' records","find out who else knows about page 31 of the founding records"],
 ["he himself removed page 31 of the founding records to protect the Bennett family name"])
n("elowen",["lore","news"],
 "Twenty-eight, ink on her sleeves, laughs in the stacks and gets shushed. Loves the old weather almanacs. Wants to publish a modern town history but Richard keeps editing it.",
 "warm, curious, quotes the almanac",["publish 'A Short History of Questopia'","get access to the locked cabinet"],
 ["has already read the locked cabinet's contents using a copied key"])
n("dunstan",["lore","support"],
 "Seventy-one, bow tie, slow voice. Taught half the town to read and write essays. Believes every question deserves a book. Hard of hearing in the left ear.",
 "kindly, rambling, Socratic",["help Mia prepare properly for her exams","donate his folk-song record collection to the Library"],
 ["failed Cathy's father in an exam decades ago and has never forgiven himself"])
n("isolde",["lore","compliance"],
 "Fifty, sharp, black cardigan and a green pen. Keeps the town's birth, marriage and property records and knows who is related to whom and who should not be. Discreet, usually.",
 "discreet, formal, hints rather than says",["complete the Bennett family tree","close the dispute over the Walker house inheritance"],
 ["knows Chris Walker's father was not the man named on the birth record"])
# ---- ledger
n("marek",["ledger","plan"],
 "Fifty-five, round, genial, wears a vest under every suit. Counts twice, trusts once. Hates rounding errors with a passion. Suspects someone is shaving money in the currency exchange.",
 "genial, exact, quotes figures to the cent",["close the quarter's books with a zero balance error","find the missing $700 in the exchange till"],
 ["approved an unrecorded personal loan to his brother outside the bank's system"])
n("pernel",["ledger"],
 "Thirty-six, silent, speaks in totals. Keeps coloured pens. Her sums are always right and she is annoyed when others' are not.",
 "terse, numeric, deadpan",["reconcile all ten branch ledgers","win the arithmetic bet with Nina"],
 ["suspects Tony of shaving exchange fees but lacks proof"])
n("osric",["ledger","trade"],
 "Forty-four, silky, wears a different tie every day. Charges a fair-looking fee and rounds in his own favour. Always smiling, rarely blinks.",
 "smooth, flattering, evasive about rounding",["pay off his poker debt to Frank","open a second exchange window"],
 ["rounds every currency exchange down by a fraction and pockets the difference"])
n("tomas",["ledger","trade"],
 "Fifty-two, broad, whistle round his neck. Honest to a fault, bad at asking for money. Cathy owes him $180 for her staff's gym passes, and the pool's main pump is failing. His wife moved out last spring.",
 "slow, warm, mutters about pump pressure",["get the pool pump repaired before summer swim lessons","collect the $180 from Cathy without hurting her"],
 ["he has not been sleeping; he sometimes sleeps in the gym office and doubts he can afford the repair"])
n("greta",["ledger","ops"],
 "Thirty-nine, windbreaker, loud. Checks permits at the gate and has shouting matches with drivers who dodge parking fees. Secretly loves her work.",
 "loud, blunt, counts out loud",["collect every parking and permit fee owed this quarter","get a proper booth with a roof"],
 ["quietly waives fees for seniors and has not told Ryan"])
n("nell",["ledger","trade"],
 "Twenty-nine, bright, practical, drinks too much tea. Does the books for the Supermarket and gossips accurately. Rival of Diana in arithmetic bets.",
 "chatty, quick, says 'by my sums'",["beat Diana in a sums race","start her own accounting practice"],
 ["sold an early copy of the Supermarket's vendor price list to Linda"])
# ---- trade
n("corwin",["trade","ledger"],
 "Fifty, ruddy, hearty, loud. Buys meat and fish wholesale, sells it dear. Prides himself on 'honest weights' while his scale reads heavy. Owed money by Tony, or the reverse.",
 "booming, hearty, haggles constantly",["win the Supermarket's best-counter award this autumn","keep the inspector away from his scale"],
 ["his deli scale reads 3 percent heavy, and he knows"])
n("agnes",["trade"],
 "Forty-eight, elegant, polished nails. Buys clothing for every season and sells gossip to every ear. Cold to Frank since a bad supplier deal years ago.",
 "polished, subtle, speaks in offers",["win the exclusive back-to-school clothing contract","undercut Frank's seasonal specials"],
 ["her best clothing line is imported under a cheaper customs category to save on duty"])
n("baldric",["trade","support"],
 "Fifty-seven, jolly, big laugh. Manages the Supermarket and remembers who buys what. Offers store-account credit freely and collects poorly.",
 "jovial, rambling, offers samples",["clear the store-account arrears","get a bigger sign on the roof"],
 ["is nearly behind on supplier payments because of unpaid store accounts"])
n("ysolt",["trade","lore"],
 "Forty-one, dark hair in a braid, speaks three languages. Imports spices and specialty foods and sells at a fair margin. Calm and watchful.",
 "melodic, exact about prices, sprinkles foreign words",["secure a spice contract with the Restaurant","find who is undercutting her saffron"],
 ["her saffron arrives in parcels from an unregistered importer, picked up via Katie's shuttle"])
n("perrin",["trade","news"],
 "Thirty-four, huge voice, headset always on. Turns every price announcement into a performance. Easily offended if his script is edited.",
 "theatrical, loud, ends with 'and that is the deal'",["announce the Supermarket's anniversary sale so loudly the whole parking lot hears","get a raise"],
 ["has dyslexia and memorises every script instead of reading it"])
n("tansy",["trade","news"],
 "Twenty-two, quick, sing-song voice. Writes catchy captions and jingles for local shops and charges $5 a post. Rival and secret admirer of Craig's skill.",
 "singsong, rhymes, short bursts",["write a jingle that beats Craig's","sell the sponsor banners for the school's science fair"],
 ["her jingles borrow their tunes from a pop song she heard once"])
n("mira",["trade","support"],
 "Thirty-eight, apron, quick laugh, quicker temper. Her sourdough toast is the town's pride. She owes Tim $180 for her staff's gym passes and is ashamed. Fierce rival of Donna's pastries.",
 "warm, sarcastic, bakes metaphors into everything",["pay Tim back before summer","win Best Loaf at the town bake-off"],
 ["her espresso machine is failing; if it dies she cannot pay anyone"])
# ---- security
n("ione",["security"],
 "Forty-six, scarred knuckles, calm voice. Keeps order by knowing everyone's business. Distrusts Ryan's park permits. Has not slept properly since the last theft.",
 "clipped, deliberate, asks short questions",["catch the stage-equipment thief","retire Andrew to desk duty before he hurts himself"],
 ["she once made a friend's speeding ticket disappear and still feels it"])
n("garrick",["security"],
 "Thirty-seven, broad, slow to anger, quick to blush. Loves Janet from afar. Does everything by the book but cannot spell it.",
 "gentle, short answers, 'sure thing'",["ask Janet to the Library open-mic night","stop any driver who breaks the rules"],
 ["he secretly likes the buskers' songs in the park and hums them on patrol"])
n("halric",["security"],
 "Forty-two, tired eyes, bad knee. Works the overnight shift with a thermos of tea. Believes in omens and has a lucky coin.",
 "murmuring, superstitious, sighs",["survive another winter of night shifts","find out who spray-painted the odd mark on the Park wall"],
 ["he saw the stage-equipment thief and did not report it because it was Steve"])
n("joss",["security","trade"],
 "Twenty-four, athletic, loud laugh. Takes the Supermarket and School beat and enjoys it too much. Dislikes Karen's strictness.",
 "casual, jokes, uses nicknames",["become a sergeant","get a free cinnamon roll a week from Cathy"],
 ["takes free steaks from Frank to overlook the heavy scale"])
n("maren",["security","support"],
 "Nineteen, sharp, speaks quickly, types in shorthand. Fastest runner at the Police Station. Wants to prove herself.",
 "eager, shorthand, polite to a fault",["catch her first real thief","get Karen to say 'well done'"],
 ["used a hidden cheat sheet in her shoe on the cadet entrance test"])
# ---- ops
n("casimir",["ops","plan"],
 "Fifty-six, white beard, ranger hat he never removes. Runs the Park like a tight operation. Hates paperwork and Karen's questions equally.",
 "booming, outdoorsy, gives orders rather than asks",["keep the picnic-shelter and kayak schedule fair this season","recover the Park's missing equipment shipment"],
 ["his brother runs an unlicensed kayak-charter business on Maple Pond and he lets it"])
n("bede",["ops"],
 "Thirty, lean, calloused hands, laughs easily. Does half the real work and gets none of the credit. Friend of every dog walker and angler.",
 "easy, practical, 'yep, on it'",["be named deputy head ranger","find the missing kayak-rack cable"],
 ["he knows where the missing cable is: dumped in Maple Pond by Danny to hide damage to a rental kayak"])
n("orla",["ops","trade"],
 "Thirty-five, calm, tanned, tattoo of a sparrow. Drives the shuttle to the station twice a day. Texts Robert at the Theatre poems she writes at red lights.",
 "wry, laconic, traffic and weather talk",["get through the winter without a cancelled run","save enough to buy her own minibus"],
 ["she carries Maria's saffron parcels in the shuttle's luggage bay without paperwork"])
n("tobin",["ops","lore"],
 "Sixty-two, solitary, large beard, speaks little. Climbs the catwalk ladder daily. Loves the old building and fears fire inspections. Keeps a detailed log of every show.",
 "slow, quiet, speaks in log entries",["keep the Theatre open through the winter","get Steve to stop meddling with the rigging"],
 ["wrote a false entry in the Theatre's safety log the night a spotlight fell during a show"])
n("wenna",["ops"],
 "Twenty-five, strong, quiet, always carrying a gym towel. Devoted to Tim. Hums tunes to the treadmills.",
 "soft, dry humour, hums",["get the pool pump fixed","get Tim to rest"],
 ["she has been quietly covering Tim's equipment lease payments from her own wages"])
# ---- news
n("rosalind",["news","lore"],
 "Fifty-two, steel glasses, forever on deadline. Publishes the truth as she hears it and corrects it later. Works from her kitchen table. At odds with the mayor.",
 "sharp, brisk, speaks in headlines",["publish every council decision with the vote counts","expose who skims money at the Bank's exchange"],
 ["her income depends on a city advertising contract from Susan's council"])
n("jory",["news"],
 "Twenty-seven, restless, phone always out. Chases stories around the Park and City Hall. In love with Lily and sends her messages from a fake account.",
 "rapid, curious, asks follow-up questions",["break the stage-equipment theft story","tell Lily the truth"],
 ["invented a quote in last week's Gazette story"])
n("pippa",["news","trade"],
 "Twenty-three, glittery, loves a party. Writes her blog from the Café and knows who is dating whom before they do. Her posts are lovely and mostly accurate.",
 "gushing, gossipy, loves adjectives",["get an interview with the mystery guest at the Theatre","write the summer-events special"],
 ["leaked Cathy's debt to her gossip column"])
n("sorrel",["news","lore"],
 "Thirty-one, thoughtful, speaks like a forecast. Writes the weather and local-news blog from almanacs and the Park ranger's notes. Quiet and meticulous.",
 "precise, calm, hedges predictions with probabilities",["publish a perfect forecast for a month","interview Ryan about the Pond"],
 ["she once posted a wrong storm warning and the Park's weekend fair was cancelled for nothing"])
# ---- compliance
n("evander",["compliance","ledger"],
 "Fifty-nine, narrow face, clipboard always. Not cruel, just thorough. Respected and avoided. Rarely smiles; once smiled at a perfect audit.",
 "dry, procedural, 'per regulation seven'",["audit the exchange window","catch the first cheat of the season"],
 ["he once passed an audit of his own family's shop that should have failed"])
n("mabyn",["compliance"],
 "Thirty-two, determined, carries test weights in a hard case. Hunting the town for scales that read heavy. Goes pink when Andrew walks past.",
 "firm, polite, 'let us verify'",["certify every scale in the Supermarket","finally speak to Andrew"],
 ["accepted a free cinnamon roll from Cathy once and felt guilty"])
n("ludo",["compliance","support"],
 "Fifty-one, large, soft-spoken, sniffs everything. Has closed a food truck over a dirty fryer. Prefers warnings to fines.",
 "mild, thorough, sniff-then-sigh",["inspect every kitchen before summer","teach the Restaurant to keep a clean cooler log"],
 ["is allergic to cinnamon and hides it from Cathy"])
# ---- support
n("ambrose",["support","trade"],
 "Fifty-four, big apron, warm hands. Hears every secret over a plate of fries. Keeps a list of unpaid tabs and has a soft spot for strays.",
 "hearty, sympathetic, remembers orders",["fill every table for the school's graduation dinner","pay for the new kitchen roof"],
 ["lets a friend run an unlicensed catering business out of the Restaurant's kitchen at night"])
n("wynne",["support"],
 "Twenty-four, sharp wit, tray on one hand. Knows who ordered what and why. Gets Adam's anonymous messages and suspects the sender.",
 "quick, cheeky, calls everyone 'hon'",["find who sends the anonymous messages","persuade Paul to hire a second cook"],
 ["writes replies to the anonymous messages and deletes them"])
n("ilsa",["support"],
 "Forty-three, brisk, kind eyes, a tablet full of charts. Moved from the city two years ago. Knows everyone's ailments and no one's gossip.",
 "gentle, direct, 'sit down and tell me'",["stock the hospital before the flu season","train Monica toward her nurse-practitioner exam"],
 ["the hospital's flu-medication order ran short and she quietly switched to a weaker generic without telling patients"])
n("feodor",["support"],
 "Thirty-three, soft-spoken, gentle, tall. Cares for patients and sleeps at the hospital during flu surges. Afraid of heights, so avoids the Theatre catwalk.",
 "calm, soothing, lowers his voice",["pass the nurse-practitioner exam","check on Robert's cough at the Theatre"],
 ["he has seen Cathy's burn marks from the espresso machine and told no one"])
n("hattie",["support","lore"],
 "Sixty, small, fierce, speaks in folk sayings. Has delivered half the town. Keeps a handwritten casebook older than the hospital's files.",
 "folksy, earthy, proverbs",["train a younger midwife","find the record Richard hides"],
 ["she knows who Mia's birth parents are"])
# ---- life
n("peg",["trade"],
 "Seventeen, shy but stubborn. Student and part-time barista learning coffee and pastry from Cathy. Likes Ben but never says.",
 "shy, short, makes coffee puns",["win the Best Barista cup","get Cathy to teach her the secret sourdough starter"],
 ["she once burned a whole tray trying to copy Cathy's cinnamon rolls"])
n("dorrit",["trade"],
 "Forty, sparkling rings, sweet voice with an edge. Makes the Café's pastries and sells sugar and spite. Wants her own bakery and Cathy's customers.",
 "honeyed, barbed, compliments that sting",["win Best Loaf at the town bake-off","buy Cathy's Café lease"],
 ["she owes Tim for gym classes and has not paid either"])
n("hollis",["ops","trade"],
 "Forty-five, strong, speaks in marathon splits. Personal trainer and runner. Courting Zoe with protein bars and fumbled words.",
 "plain, fitness idioms, laughs at his own jokes",["finish the autumn marathon under three hours","propose to Zoe"],
 ["dumped the Park's missing kayak-rack cable in the Pond to hide damage to a rental kayak"])
n("ketil",["ops"],
 "Fifty-one, taciturn, hands like a chef's. Preps for the evening in the afternoons. Distrusts the council's new food-truck licence.",
 "terse, proverbs, 'yes' or 'no'",["win the city's best-restaurant award","teach his nephew knife skills"],
 ["his kitchen's walk-in cooler runs warm and he has not reported it"])
n("morwen",["ops","lore"],
 "Fifty-six, grey braid, voice like gravel. Teaches kids to swim and knows every kayak route on the Pond. Still shaken by the Pond kayak accident two summers ago.",
 "gravelly, sings snippets, tells stories",["teach every child in town to swim","hold the memorial swim for the Pond accident on time"],
 ["the kayak group on the day of the accident was overbooked and she signed the safety sheet"])
n("senna",["ops","support"],
 "Thirty-four, quick, funny, bandana over her hair. Best bike repairer in the Park. Likes Danny but teases.",
 "teasing, brisk, bike-chain metaphors",["win the bike-repair challenge","get Danny to ask properly"],
 ["she lent Danny money and he does not know"])
n("alder",["trade","ops"],
 "Fifty-nine, patient, stubborn. Principal who believes in the old school traditions. Feuds with Anna over the science budget.",
 "slow, earthy, speaks of schedules and routines",["win the science budget dispute","sell the school's fall fundraiser at a good profit"],
 ["years ago he moved money from the science fund to the sports fund and hoped no one would notice"])
n("bryn",["trade"],
 "Forty-eight, round face, loud laugh, always a bee sticker on her badge. Pragmatic about the budget and happy to take it to the school board.",
 "cheerful, plain, 'bless you'",["keep the science lab funding","sell homemade honey at the science fair"],
 ["is the one who first noticed the science fund transfer"])
n("clover",["trade","support"],
 "Thirty-seven, brisk, pencil in her hair, flour on her sleeves. Famous for brownies. Gets frustrated by the cafeteria price haggling.",
 "brisk, baking puns, practical",["win Best Brownie at the bake-off","get a second classroom aide"],
 ["a mislabelled nut-containing batch reached the cafeteria last spring"])
n("rafe",["trade","ops"],
 "Twenty-eight, earnest, recently inherited his late grandmother's house. Fighting a doubt about the inheritance. Not sure what to do about a cousin's claim.",
 "earnest, hesitant, mild curses",["keep the house","find out who his father truly was"],
 ["has a letter from a man claiming to be his real father"])
n("gideon",["trade","ops"],
 "Fifty-three, deep voice, arms like beams. Fixes everything from brakes to bumpers. Kind with kids, rough with apprentices.",
 "deep, slow, few words",["finish the long-delayed brake-lift installation","reconcile with Hannah"],
 ["he used Hannah's savings to cover an order he lost"])
n("hilde",["trade"],
 "Forty-nine, sharp, sleeves rolled, smears of grease. Better mechanic than her brother and knows it. Quarrels with Joshua every Thursday.",
 "sharp, fast, greasy jokes",["open her own garage","win back her savings from Joshua"],
 ["her tools are better than the ones on the shop's equipment list"])
n("ansel",["trade"],
 "Fifteen, thin, stubborn, always grease-streaked. Wants to build race cars, not change oil. Quick with a wrench joke.",
 "chirpy, bold, 'betcha'",["rebuild his first engine","get an internship at a racing shop"],
 ["he sells used car parts on the side"])
n("quentin",["lore","support"],
 "Seventy, one cloudy eye, pipe he no longer lights, grand voice. Tells tall tales that mostly turn out to be true. Sits on the same Park bench every day.",
 "grandiose, rambling, 'when I flew the polar route'",["tell the real story of the Pond kayak accident","see one more storm roll in"],
 ["he was the volunteer who saw the storm warning and did not tell the kayak group"])
n("fern",["support","trade"],
 "Sixteen, quick, sneakers always untied, knows every shortcut. Runs errands for the School office for pocket money. Raised by her aunt and half the neighbourhood.",
 "chirpy, curious, 'psst!'",["ace her exams with Dunstan's help","find out who her birth parents were"],
 ["she reads other people's notes before delivering them"])
n("lazlo",["trade","support"],
 "Thirty-six, wiry, guitar across his back, easy grin. Plays gigs wherever there is a stage. Sells merch and rumours.",
 "easy, flirty, sings half-sentences",["win the Theatre's talent night","land a regular slot at the Restaurant"],
 ["his set list includes songs he has no licence for and he hopes the Theatre does not notice"])
