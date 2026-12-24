import json
import os
import sys
import time
import vosk

vosk.SetLogLevel(-1)

MODEL_DIR = sys.argv[1]
if not os.path.isdir(MODEL_DIR):
    sys.stderr.write(f"Model directory not found: {MODEL_DIR}\n")
    sys.exit(1)

MIN_CONFIDENCE = 0.75
MAX_WORD_GAP_SEC = 0.60

model = vosk.Model(MODEL_DIR)
grammar = json.dumps([
    "hey lisbon",
    "hey",
    "lisbon",
    "listen",
    "hey listen",
    "hey there",
    "there",
    "hello",
    "hi",
    "[unk]"
])
rec = vosk.KaldiRecognizer(model, 16000, grammar)
rec.SetWords(True)

sys.stdout.write("READY\n")
sys.stdout.flush()

last_wake = 0.0


def check_wake(result_obj):
    words = result_obj.get("result") or []
    for i in range(len(words) - 1):
        w1 = words[i]
        w2 = words[i + 1]
        if w1.get("word") == "hey" and w2.get("word") == "lisbon":
            c1 = float(w1.get("conf", 0.0))
            c2 = float(w2.get("conf", 0.0))
            gap = float(w2.get("start", 0.0)) - float(w1.get("end", 0.0))
            if c1 >= MIN_CONFIDENCE and c2 >= MIN_CONFIDENCE and 0.0 <= gap <= MAX_WORD_GAP_SEC:
                return True, {"c1": c1, "c2": c2, "gap": round(gap, 3)}
            return False, {"reason": "threshold", "c1": c1, "c2": c2, "gap": round(gap, 3)}
    return False, {"reason": "no_adjacent_hey_lisbon"}


while True:
    data = sys.stdin.buffer.read(4096)
    if not data:
        break

    # Decide only on final results, never partial ones
    if rec.AcceptWaveform(data):
        res = json.loads(rec.Result())
        text = res.get("text", "").strip()
        if text:
            matched, info = check_wake(res)
            sys.stdout.write("LOG:" + json.dumps({"text": text, "matched": matched, **info}) + "\n")
            sys.stdout.flush()
            if matched:
                now = time.monotonic()
                if now - last_wake > 2.5:
                    last_wake = now
                    sys.stdout.write("WAKE\n")
                    sys.stdout.flush()
