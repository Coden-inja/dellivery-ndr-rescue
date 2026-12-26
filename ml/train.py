"""Teaches a small ready model to split a chat message into house, landmark and pincode.

We start from CobuildX-AI/cbx-indic-pii-extractor-17M (Apache-2.0). It already reads Hindi, Tamil and
Hinglish, but it learned from full addresses and misses chat lines like "pipal mandir ke paas".

python ml/train.py <folder of the ready model> <folder for the new one> <rounds>

Zero rounds only writes the model file again.
"""
import json
import random
import sys
from pathlib import Path

import torch

BASE, OUT = Path(sys.argv[1]), Path(sys.argv[2])
HERE = Path(__file__).parent
SAVED = OUT / "saved.pt"
sys.path.insert(0, str(BASE))
from pii import PIIExtractor  # noqa: E402  the ready model brings its own loader

TAGS = ["O", "B-H", "I-H", "B-L", "I-L", "B-P", "I-P"]
TESTS = ["new_sentences.jsonl", "by_hand.jsonl"]
ROUNDS, BATCH = int(sys.argv[3]), 16
SKIP = -100  # pieces with this tag do not count in training
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
torch.manual_seed(7)
random.seed(7)


def read_cases(name):
    return [json.loads(line) for line in (HERE / name).read_text(encoding="utf8").splitlines()]


def cut_text(tokenizer, text):
    """Piece numbers and where each piece is in the text. A lone space gets an empty place (0, 0)."""
    encoded = tokenizer(text, return_offsets_mapping=True)
    ids = encoded["input_ids"]
    pieces = tokenizer.convert_ids_to_tokens(ids)
    places = [(0, 0) if piece == "▁" else place for piece, place in zip(pieces, encoded["offset_mapping"])]
    return ids, places


def to_tags(tokenizer, case):
    """The model reads pieces of words, so every piece gets the tag of the part it lies in."""
    ids, places = cut_text(tokenizer, case["text"])
    tags = []
    for start, end in places:
        if start == end:
            tags.append(SKIP)  # "ghar no 12" has a lone space before 12. Tagging it cut the house in two.
            continue
        while start < end and case["text"][start].isspace():
            start += 1
        span = next((s for s in case["spans"] if s["start"] <= start < s["end"]), None)
        is_first = span and start == span["start"]
        tags.append(TAGS.index(("B-" if is_first else "I-") + span["label"]) if span else 0)
    return ids, tags


def make_batch(rows, pad_id):
    longest = max(len(ids) for ids, _ in rows)
    ids = torch.tensor([row + [pad_id] * (longest - len(row)) for row, _ in rows])
    tags = torch.tensor([row + [SKIP] * (longest - len(row)) for _, row in rows])
    return ids.to(DEVICE), tags.to(DEVICE)


def run(model, ids, pad_id):
    hidden = model.backbone(input_ids=ids, attention_mask=(ids != pad_id).long()).last_hidden_state
    return model.head(hidden)


def train(model, tokenizer, rows, first_round):
    pad_id = tokenizer.pad_token_id
    # The new last layer knows nothing yet, so it may learn faster than the rest.
    optimizer = torch.optim.AdamW([
        {"params": model.backbone.parameters(), "lr": 5e-5},
        {"params": model.head.parameters(), "lr": 1e-3},
    ])
    model.train()
    for round_number in range(first_round, first_round + ROUNDS):
        random.shuffle(rows)
        total = 0.0
        for start in range(0, len(rows), BATCH):
            ids, tags = make_batch(rows[start:start + BATCH], pad_id)
            loss = torch.nn.functional.cross_entropy(run(model, ids, pad_id).flatten(0, 1), tags.flatten(), ignore_index=SKIP)
            optimizer.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            total += loss.item() * len(ids)
        print(f"round {round_number}: loss {total / len(rows):.4f}", flush=True)
        score_new_model(model, tokenizer, f"round {round_number}")
        torch.save({"round": round_number, "weights": model.state_dict()}, SAVED)


def read_parts(case, tags, places):
    """The text the model marked, per label. Pieces that touch are one part."""
    parts = {"H": [], "L": [], "P": []}
    previous = 0
    for tag, (start, end) in zip(tags, places):
        if tag and start < end:
            label = TAGS[tag][-1]
            is_new = TAGS[tag][0] == "B" or not previous or TAGS[previous][-1] != label
            if is_new:
                parts[label].append([start, end])
            else:
                parts[label][-1][1] = end
        if start < end:
            previous = tag
    return {label: clean(" ".join(case["text"][a:b] for a, b in spans)) for label, spans in parts.items()}


def clean(text):
    return " ".join(text.lower().replace(",", " ").replace(".", " ").split())


@torch.inference_mode()
def score(guess_parts, cases, stage, name):
    """A part counts only when the whole part is right. Also: do we notice an address at all?"""
    result = {"stage": stage, "test": name}
    guesses = [guess_parts(case) for case in cases]
    wanted = [{label: clean(" ".join(case["text"][s["start"]:s["end"]] for s in case["spans"] if s["label"] == label)) for label in "HLP"} for case in cases]
    for label, title in (("H", "house"), ("L", "landmark"), ("P", "pincode")):
        right = sum(guess[label] == want[label] != "" for guess, want in zip(guesses, wanted))
        total = sum(guess[label] != "" for guess in guesses) + sum(want[label] != "" for want in wanted)
        result[title] = round(2 * right / max(total, 1), 2)
    noticed = [any(guess.values()) for guess in guesses]
    has_address = [any(want.values()) for want in wanted]
    result["noticed"] = f"{sum(n and h for n, h in zip(noticed, has_address))}/{sum(has_address)}"
    result["false alarms"] = f"{sum(n and not h for n, h in zip(noticed, has_address))}/{len(cases) - sum(has_address)}"
    print(json.dumps(result), flush=True)
    with open(HERE / "results.jsonl", "a", encoding="utf8") as file:
        file.write(json.dumps(result) + "\n")


def score_new_model(model, tokenizer, stage):
    def guess_parts(case):
        ids, places = cut_text(tokenizer, case["text"])
        hidden = model.backbone(input_ids=torch.tensor([ids], device=DEVICE)).last_hidden_state
        return read_parts(case, model.head(hidden)[0].argmax(-1).tolist(), places)

    model.eval()
    for name in TESTS:
        score(guess_parts, read_cases(name), stage, name)
    model.train()


def score_ready_model(ready):
    """It only knows "address", not the parts, so only the last two numbers mean something."""
    for name in TESTS:
        score(lambda case: {"H": " ".join(s["text"] for s in ready.extract(case["text"], ["ADDRESS"])), "L": "", "P": ""}, read_cases(name), "ready model", name)


class ForExport(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, input_ids):
        hidden = self.model.backbone(input_ids=input_ids, attention_mask=torch.ones_like(input_ids)).last_hidden_state
        return self.model.head(hidden)


def export(model, tokenizer):
    model.to("cpu").eval()
    example = torch.tensor([tokenizer("ghar no 12, pipal mandir ke paas")["input_ids"]])
    length = torch.export.Dim("length", min=2, max=512)
    torch.onnx.export(ForExport(model).eval(), (example,), str(OUT / "address.onnx"), dynamo=True, external_data=False,
                      input_names=["input_ids"], output_names=["scores"], dynamic_shapes={"input_ids": {1: length}})


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    ready = PIIExtractor(str(BASE), device=DEVICE)
    model, tokenizer = ready.model, ready.tok
    tokenizer.save_pretrained(OUT)
    first_round = 1
    if not SAVED.exists():
        score_ready_model(ready)
    model.head = torch.nn.Linear(model.head.in_features, len(TAGS)).to(DEVICE)
    if SAVED.exists():  # run it again to train further
        saved = torch.load(SAVED, map_location=DEVICE)
        model.load_state_dict(saved["weights"])
        first_round = saved["round"] + 1
    rows = [to_tags(tokenizer, case) for case in read_cases("train.jsonl")]
    train(model, tokenizer, rows, first_round)
    export(model, tokenizer)
