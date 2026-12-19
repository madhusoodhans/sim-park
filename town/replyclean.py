"""Clean a streamed visitor reply: drop leading meta-narration (the model thinking aloud about how to answer) and unmatched quotes.

Usage: c = ReplyCleaner(); for each delta: out = c.feed(delta) (may be ""); at the end: out = c.finish(); c.text is the cleaned reply.
Only the start of the reply is held back (until the first sentence end, at most MAX_HOLD characters), so first-token latency stays low.
"""
import re

MAX_HOLD = 220
REASON_HOLD = 600   # in reasoning mode: release held speech after this many characters with no further narration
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
    r"(one|two) short sentences?|system prompt|persona says|as (mira|an npc|a character)|"
    r"the (traveller|traveler|visitor|user|player) (has|have|had|is|was|remembered|remembers|calls|called|brought|brings|offered|offers|seems|did|didn't|hasn't|wants|wanted|mentioned|knows|thanked|apologi[sz]ed|hasn't)|"
    r"they(?:'re| are) (just )?(asking|sorry|being|trying)|they(?:'ve| have)( not)? (been|proven|asked|mentioned)|they haven't (been|asked|mentioned|proven)|"
    r"(respond|reply|answer) as \w+|this is the trigger|i(?:'ll| will) tell them|i can'?t tell them|my instructions|(stay|staying|remain) (calm|jumpy)|(keep|reveal) the secret|the secret (for now|yet))\b", re.I)
# Persona / tool text read out as speech (the prompt's own first line echoed back): "You are at Tech Office. You keep the Tech Office. Your price sheet ..."
DUMP = re.compile(r"^\W*(you are at\b|you keep\b|your price sheet|in stock:|sold out today|facts:|quote prices|quest:|the visitor's name is|a visitor \(someone from outside)", re.I)
QUOTES = '"“”'
STAMP = re.compile(r"^(\[((day|Day) \d+[^\]]*|\d{1,2}:\d{2})\]\s*)+")


def is_meta(sentence):
    return bool(META.search(sentence)) or is_dump(sentence)


def is_dump(sentence):
    return bool(DUMP.search(sentence))


class ReplyCleaner:
    def __init__(self):
        self.buf, self.leading, self.out, self.qtail = "", True, "", ""
        self.dropped, self.last_dropped, self.started, self.lead_q = 0, "", False, 0
        self.dumped = 0                       # sentences dropped because they were persona/tool text, not speech
        self.pend = ""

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
        """Consume complete leading sentences from buf. Returns text to emit.
        Once a sentence looked like narration (reasoning mode), later sentences are held: a further narration sentence discards
        everything held so far; the held tail is released at a paragraph break, past REASON_HOLD characters, or at the end."""
        while self.leading:
            m = BOUNDARY.search(self.buf)
            if not m:
                if final:
                    sent, rest = self.buf, ""
                elif self.dropped:
                    if len(self.pend) + len(self.buf) > REASON_HOLD:
                        self.leading = False; b = self.pend + self.buf; self.pend = self.buf = ""; return self._emit(b)
                    return ""
                elif len(self.buf) >= EARLY and not SUSPECT.match(self.buf) and not is_meta(self.buf):
                    self.leading = False; b, self.buf = self.buf, ""; return self._emit(b)
                elif len(self.buf) > MAX_HOLD:
                    self.leading = False; b, self.buf = self.buf, ""; return self._emit(b)
                else:
                    return ""
            else:
                sent, rest = self.buf[:m.end()], self.buf[m.end():]
            if is_meta(sent) or (self.dropped and SUSPECT.match(sent) and re.search(r"\b(i should|i need to|the secret|in character|respond)\b", sent, re.I)):
                self.dropped += 1; self.buf = rest; self.pend = ""
                if is_dump(sent): self.dumped += 1
                else: self.last_dropped = sent
                if not m: self.buf = ""; return ""
                continue
            if not self.dropped:
                self.leading = False; self.buf = ""
                return self._emit(sent + rest)
            self.pend += sent; self.buf = rest
            if (m and "\n\n" in m.group(0)) or not m or len(self.pend) > REASON_HOLD:
                if not m or final:
                    self.leading = False; b = self.pend + self.buf; self.pend = self.buf = ""; return self._emit(b)
                if "\n\n" in m.group(0) or len(self.pend) > REASON_HOLD:
                    self.leading = False; b = self.pend + self.buf; self.pend = self.buf = ""; return self._emit(b)
        return ""

    # -- public
    def feed(self, piece):
        if not self.leading:
            return self._emit(piece)
        self.buf += piece
        return self._drain(False)

    def finish(self):
        out = self._drain(True) if self.leading else ""
        if self.pend:
            out += self._emit(self.pend); self.pend = ""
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
