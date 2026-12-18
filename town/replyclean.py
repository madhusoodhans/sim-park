"""Clean a streamed visitor reply: drop leading meta-narration (the model thinking aloud about how to answer) and unmatched quotes.

Usage: c = ReplyCleaner(); for each delta: out = c.feed(delta) (may be ""); at the end: out = c.finish(); c.text is the cleaned reply.
Only the start of the reply is held back (until the first sentence end, at most MAX_HOLD characters), so first-token latency stays low.
"""
import re

MAX_HOLD = 220
EARLY = 28          # release before the first sentence ends once this many characters look like speech
SUSPECT = re.compile(r"^\W*(i\b|i'|let me|let's|the (traveller|traveler|visitor|user|player)|a (traveller|traveler|visitor)|they\b|this\b|okay|ok[ ,]|so\b|hmm|alright|now\b|first\b|my (reply|answer)|as (mira|an|a )|wait)", re.I)
BOUNDARY = re.compile(r"""(?<=[.!?…])["'”)\]]*\s+|\n+""")
META = re.compile(
    r"\b(i should|i need to|i must|i'll (answer|respond|reply|keep|stay|use)|i will (answer|respond|reply|use)|i can answer|i'm going to (answer|respond|reply)|"
    r"let me (check|look up|find out|see) (what|if|whether|the (records|ledger|sheet))|i.?ve (checked|looked at) the (records|ledger|sheet)|"
    r"let me (think|answer|respond|reply|craft|draft|figure|consider|check the|look at the|use)|"
    r"in character|stay in character|say tool|say\(|shop_info|tool call|use (the )?(say|shop_info|tools?)|without using|not use (the )?say|"
    r"the (traveller|traveler|visitor|user|player) (asks|is asking|asked|wants|said|says|is speaking|'s asking)|"
    r"(a|the) (traveller|traveler|visitor) (asks|asked|is asking|says|wants|walks|is speaking)|"
    r"they'?re speaking (directly|to me)|speaking directly|my (reply|answer|response)\b|this (reply|answer|response)|"
    r"(one|two) short sentences?|system prompt|persona says|as (mira|an npc|a character))\b", re.I)
QUOTES = '"“”'
STAMP = re.compile(r"^(\[(day|Day) \d+[^\]]*\]\s*)+")


def is_meta(sentence):
    return bool(META.search(sentence))


class ReplyCleaner:
    def __init__(self):
        self.buf, self.leading, self.out, self.qtail = "", True, "", ""
        self.dropped, self.last_dropped, self.started, self.lead_q = 0, "", False, 0

    # -- internal
    def _emit(self, t):
        if not t: return ""
        if not self.started:
            t = STAMP.sub("", t.lstrip())   # the model sometimes echoes the prompt's "[Day 1, 06:57]" stamp
            t0 = t.lstrip(); t = t0.lstrip(QUOTES).lstrip()
            self.lead_q = len(t0) - len(t0.lstrip(QUOTES))
            if not t: return ""
            self.started = True
        t = self.qtail + t; self.qtail = ""
        m = re.search("[" + QUOTES + r"\s]+$", t)
        if m and any(ch in QUOTES for ch in m.group(0)):
            self.qtail, t = m.group(0), t[:m.start()]
        self.out += t
        return t

    def _drain(self, final):
        """Consume complete leading sentences from buf. Returns text to emit."""
        while self.leading:
            m = BOUNDARY.search(self.buf)
            if not m:
                if final:
                    sent, rest = self.buf, ""
                elif len(self.buf) >= EARLY and not SUSPECT.match(self.buf) and not is_meta(self.buf):
                    self.leading = False; b, self.buf = self.buf, ""; return self._emit(b)
                elif len(self.buf) > MAX_HOLD:
                    self.leading = False; b, self.buf = self.buf, ""; return self._emit(b)
                else:
                    return ""
            else:
                sent, rest = self.buf[:m.end()], self.buf[m.end():]
            if is_meta(sent):
                self.dropped += 1; self.last_dropped = sent; self.buf = rest
                if not m: self.buf = ""; return ""
                continue
            self.leading = False; self.buf = ""
            return self._emit(sent + rest)
        return ""

    # -- public
    def feed(self, piece):
        if not self.leading:
            return self._emit(piece)
        self.buf += piece
        return self._drain(False)

    def finish(self):
        out = self._drain(True) if self.leading else ""
        if not self.out.strip() and self.last_dropped:     # everything looked like narration: better that than nothing
            out += self._emit(self.last_dropped)
        full = self.out + self.qtail
        if self.qtail and sum(full.count(q) for q in QUOTES) % 2 == 0:   # balanced: the closing quote is real
            out += self.qtail; self.out += self.qtail
        self.qtail = ""
        return out

    @property
    def text(self):
        return self.out.strip()
