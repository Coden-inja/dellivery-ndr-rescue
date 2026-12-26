"""Writes the chat messages we train and test the address model on.

[H ...] is house, street or area. [L ...] is a landmark. [P ...] is a pincode.
"Near" stays outside a landmark. "Behind" and "opposite" stay inside, because they are a different door.

python ml/make_cases.py
"""
import json
import random
import re
from pathlib import Path

HERE = Path(__file__).parent
ROUNDS = 40  # how often each sentence is filled with new names
random.seed(7)

# The last quarter of every list is kept for the test, so the model can't pass by remembering names.
WORDS = {
    "en": {
        "house": ["flat 302", "house no 14", "plot 9", "B-17", "h.no 221", "2nd floor", "door no 5", "No 7", "12/4", "A 404", "flat no 12B", "quarter 8", "villa 23", "C-9/2", "room 6", "tower 3 flat 1102"],
        "area": ["MG Road", "Lake View Apartments", "sector 21", "Gandhi Nagar", "Rose Colony", "4th cross Indiranagar", "Green Park", "Shanti Kunj", "Civil Lines", "Old Market Street", "Salt Lake block C", "Nehru Place", "Palm Residency", "Station Road", "Tilak Nagar", "Hill Top Society"],
        "place": ["SBI ATM", "Hanuman temple", "city mall", "Apollo hospital", "government school", "Reliance Fresh", "petrol pump", "bus stand", "post office", "water tank", "St Mary church", "metro station", "Big Bazaar", "the blue gate", "HDFC bank", "football ground"],
        "city": ["Pune", "Jaipur", "Lucknow", "Indore", "Mumbai", "Delhi", "Bhopal", "Patna"],
    },
    "hinglish": {
        "house": ["ghar no 12", "makan 45", "flat 302", "makan number 7", "plot no 9", "B-17", "ghar number 221", "dusri manzil", "h no 14", "12/4", "quarter 8", "room no 6", "ghar 3", "makaan no 88", "A 404", "tisra floor"],
        "area": ["shiv colony", "gandhi nagar", "ramdhanpur", "gali no 4", "sector 21", "lal bagh", "naya bazaar", "ward 3", "station road", "shanti nagar", "purani basti", "civil lines", "krishna vihar", "rampur gaon", "azad mohalla", "patel chowk road"],
        "place": ["pipal mandir", "hanuman mandir", "badi masjid", "sarkari school", "SBI ATM", "petrol pump", "sabzi mandi", "bus adda", "pani ki tanki", "chai ki dukaan", "gurudwara", "shiv chowk", "sharma medical", "neela gate", "jama masjid", "aata chakki"],
        "city": ["indore", "lucknow", "kanpur", "patna", "jaipur", "bhopal", "nagpur", "agra"],
    },
    "hi": {
        "house": ["मकान नंबर 12", "फ्लैट 302", "घर नंबर 7", "प्लॉट 45", "मकान 9", "दूसरी मंज़िल", "घर 221", "क्वार्टर 8"],
        "area": ["गांधी नगर", "शिव कॉलोनी", "लेक रोड", "सेक्टर 21", "गली नंबर 4", "रामपुर गांव", "पुरानी बस्ती", "आज़ाद मोहल्ला"],
        "place": ["हनुमान मंदिर", "बड़ी मस्जिद", "सरकारी स्कूल", "SBI ATM", "पेट्रोल पंप", "पानी की टंकी", "शिव चौक", "बस अड्डा"],
        "city": ["इंदौर", "लखनऊ", "पटना", "भोपाल"],
    },
    "ta": {
        "house": ["வீட்டு எண் 12", "பிளாட் 302", "எண் 7", "கதவு எண் 45", "மனை 9", "இரண்டாவது மாடி", "வீடு 221", "எண் 5/2"],
        "area": ["காந்தி தெரு", "அண்ணா நகர்", "பாரதி சாலை", "கிழக்கு வீதி", "காமராஜ் நகர்", "ரயில் நிலைய சாலை", "லட்சுமி காலனி", "பழைய தெரு"],
        "place": ["பிள்ளையார் கோவில்", "அரசு பள்ளி", "SBI ATM", "பேருந்து நிலையம்", "பெட்ரோல் பங்க்", "முருகன் கோவில்", "தண்ணீர் தொட்டி", "அப்போலோ மருத்துவமனை"],
        "city": ["சென்னை", "மதுரை", "கோவை", "சேலம்"],
    },
}

# The last quarter of every list is kept for the test here too.
SENTENCES = {
    "en": [
        "[H {house}], [H {area}], near [L {place}], [P {pin}]", "the address is wrong, it is [H {house} {area}] near [L {place}] [P {pin}]", "[L {place}]", "[H {house}]", "[P {pin}]",
        "near [L {place}]", "[H {house} {area}]", "[L opposite {place}], [H {area}]", "[L behind {place}] [P {pin}]", "its [H {house}] , [H {area}] {city}", "[P {pin}] , [L {place}]",
        "I moved, new address [H {house}, {area}] {city} [P {pin}]", "landmark is [L {place}]", "pincode is [P {pin}]", "sorry the pin is [P {pin}] not 4000", "[H {house}] and landmark [L {place}]",
        "come to [H {area}], just ask for [L {place}]", "please deliver at [H {house}] [H {area}] tomorrow evening", "[H {area}] near the [L {place}]", "you can write [L {place}] as landmark", "house number is [H {house}]",
        "[H {area}] {city} [P {pin}]", "it is the house [L next to {place}]", "send it to my office, [H {house}, {area}], [L opposite {place}]", "it's [H {house}], street is [H {area}], pin [P {pin}]", "the lane is right after [L {place}], [H {house}]",
        "my new place is [H {house}] in [H {area}], call me when you reach [L {place}]", "[L {place}], [H {area}], [P {pin}], come after 5",
    ],
    "hinglish": [
        "[H {house}], [H {area}], [L {place}] ke paas, [P {pin}]", "address galat hai, [H {house} {area}] [L {place}] ke paas [P {pin}]", "[L {place}]", "[H {house}]", "[H {area}] [L {place}]",
        "[L {place}] ke pass", "[H {house} {area}]", "[L {place} ke samne], [H {area}]", "[L {place} ke peeche] [P {pin}]", "[H {area}] [L {place} ke piche wali gali]", "[P {pin}] , [H {area}] [L {place}]",
        "naya ghar le liya, [H {house}, {area}] {city} [P {pin}]", "landmark [L {place}] hai", "pincode [P {pin}] hai", "sorry pin [P {pin}] hai", "bhaiya [L {place}] ke paas aa jao, [H {house}]",
        "[H {area}] me [L {place}] ke bagal me", "[H {house}] [H {area}] pe kal shaam ko bhej do", "[L {place} ke samne wala ghar]", "[H {house}] hai mera, [L {place}] ke pas", "ghar [H {area}] me hai",
        "[H {area}] {city} [P {pin}]", "[L {place}] pucho koi bhi bata dega, [H {house}]", "pata likho [H {house} {area}] [L {place} ke saamne]", "[L {place}] se aage [H {house}], pin [P {pin}]", "mera ghar [L {place}] ke theek paas hai",
        "ab hum [H {area}] shift ho gaye, [H {house}], [L {place}] wahi hai", "[H {house}] likh lo aur [L {place}] landmark daal do",
    ],
    "hi": [
        "[H {house}], [H {area}], [L {place}] के पास, [P {pin}]", "पता गलत है, [H {house}, {area}], [L {place}] के पास, [P {pin}]", "[L {place}]", "[H {house}]", "[L {place}] के पास", "[L {place} के सामने], [H {area}]",
        "[H {area}] {city} [P {pin}]", "पिनकोड [P {pin}] है", "[L {place} के पीछे] [H {house}]", "नया पता [H {house} {area}] {city}", "[H {area}], [L {place}]", "माफ़ कीजिए, [P {pin}] है",
        "मेरा घर [L {place}] के पास है", "[H {house}] [H {area}] पर कल भेज दो", "[L {place}] से आगे [H {house}]", "लिख लीजिए [H {house}], [H {area}], [P {pin}]",
    ],
    "ta": [
        "[H {house}], [H {area}], [L {place}] அருகில், [P {pin}]", "முகவரி தவறு. [H {house}, {area}], [L {place}] அருகில், [P {pin}]", "[L {place}]", "[H {house}]", "[L {place}] பக்கத்தில்", "[L {place} எதிரில்], [H {area}]",
        "[H {area}] {city} [P {pin}]", "பின்கோடு [P {pin}]", "[L {place} பின்னால்] [H {house}]", "புதிய முகவரி [H {house} {area}] {city}", "[H {area}], [L {place}]", "மன்னிக்கவும், [P {pin}]",
        "என் வீடு [L {place}] பக்கத்தில் இருக்கு", "[H {house}] [H {area}] நாளை அனுப்புங்க", "[L {place}] தாண்டி [H {house}]", "எழுதிக்கோங்க [H {house}], [H {area}], [P {pin}]",
    ],
}

# Messages with numbers and places in them that are not an address.
NOT_ADDRESS = """
actually no make it {day}|come on {day}|{day} works for me|not {day}, {day2} please|is the date confirmed?|you never asked the time|I reach home at {hour}|after {hour} pm only|how much do I pay, {money}?|give me {money} off
order {order} when will it come|I am at the hospital, come tomorrow|kids come from school at {hour}|I will be at the bank in the morning|my address is wrong|I want to change the address|the address is correct|what is the pincode you have?|my number is {phone}|call me on {phone}
I never ordered this|cancel it|yes, correct|no, evening|{day} december evening|the {day}th is fine|I was at the temple when he came|can he come at {hour}?|I paid {money} already|is it {money} or {money2}?|{day}|the courier was rude|why {day} messages|no one is home till {day}|leave it with the guard|my office closes at {hour}
{day} ko aana|{day} tarikh shaam ko|kal subah|parso {hour} baje ke baad|{hour} baje ghar aata hu|kitna paisa dena hai, {money}?|{money} discount de do|order {order} kab aayega|address galat hai bhai|naya ghar le liya|pata badalna hai|address sahi hai|haan sahi hai|nahi yaar|mera number {phone} hai|{phone} pe call karna
kal mandir ja raha hu, parso aao|school ke baad aana|bank me paise nahi hai|hospital me hu abhi|office se {hour} baje nikalta hu|{day} nahi {day2}|{money} online kar du?|{day2} din baad aana|bazaar gaya tha|masjid me tha jab aaye|guard ko de do|{day} ko ghar pe nahi hu|bhai {hour} baje tak ruko|station pe hu abhi|{money} zyada hai
{day} तारीख को आना|कल शाम {hour} बजे के बाद|पता गलत है|पता सही है|मैं मंदिर में था|कल स्कूल के बाद आना|{money} रुपये देने हैं क्या?|मेरा नंबर {phone} है|हाँ, सही है|अभी अस्पताल में हूँ|ऑर्डर {order} कब आएगा|{day} नहीं, {day2}|बैंक में पैसे नहीं हैं|{hour} बजे घर आता हूँ
{day} தேதி வாங்க|நாளை மாலை {hour} மணிக்கு மேல்|முகவரி தவறு|முகவரி சரி|கோவிலில் இருந்தேன்|பள்ளி முடிந்து வாங்க|{money} ரூபாயா?|என் எண் {phone}|ஆம், சரி|மருத்துவமனையில் இருக்கேன்|ஆர்டர் {order} எப்போ வரும்|{day} வேண்டாம், {day2}|{hour} மணிக்கு வீட்டுக்கு வருவேன்|வங்கியில் பணம் இல்லை
""".strip().replace("\n", "|").split("|")

MARK = re.compile(r"\[([HLP]) ([^\]]*)\]")


def split_for_test(items):
    """Every fourth sentence and the last quarter of the names are for the test."""
    cut = len(items) * 3 // 4
    return items[:cut], items[cut:]


def make_numbers():
    order, phone = random.randint(10000, 9999999), random.randint(6 * 10**9, 10**10 - 1)
    pin = str(random.randint(110001, 855999))
    return {
        "pin": random.choice([pin, pin, f"{pin[:3]} {pin[3:]}"]),
        "day": random.randint(1, 31), "day2": random.randint(1, 31), "hour": random.randint(1, 11),
        "money": random.choice([50, 100, 399, 499, 649, 1299]), "money2": random.choice([549, 999, 2499]), "order": order, "phone": phone,
    }


def make_messy(text):
    """People type fast on a phone. The marks and the letters H, L, P must survive."""
    if random.random() < 0.4:
        text = MARK.sub(lambda m: f"[{m[1]} {m[2].lower()}]", text)
    if random.random() < 0.3:
        text = text.replace(",", "")
    if random.random() < 0.2:
        text = re.sub(r"([a-z])\1", r"\1", text)  # "dukaan" -> "dukan"
    if random.random() < 0.2:
        text += random.choice([" please", " ok", " ?", "...", " jaldi", " thanks"])
    return text


def read_marks(marked):
    """'near [L SBI ATM]' -> the plain text and where the landmark is in it."""
    text, spans, end = "", [], 0
    for match in MARK.finditer(marked):
        text += marked[end:match.start()]
        spans.append({"start": len(text), "end": len(text) + len(match[2]), "label": match[1]})
        text += match[2]
        end = match.end()
    return {"text": text + marked[end:], "spans": spans}


def make_part(part):
    cases = []
    for language, sentences in SENTENCES.items():
        words = {kind: split_for_test(names)[part] for kind, names in WORDS[language].items()}
        for sentence in split_for_test(sentences)[part]:
            for _ in range(ROUNDS):
                names = {kind: random.choice(options) for kind, options in words.items()}
                cases.append(read_marks(make_messy(sentence.format(**names, **make_numbers()))))
    plain = split_for_test(random.Random(3).sample(NOT_ADDRESS, len(NOT_ADDRESS)))[part]
    for sentence in plain:
        for _ in range(ROUNDS // 2):
            cases.append(read_marks(make_messy(sentence.format(**make_numbers()))))
    unique = {case["text"]: case for case in cases}
    return list(unique.values())


def write(name, cases):
    lines = [json.dumps(case, ensure_ascii=False) for case in cases]
    (HERE / name).write_text("\n".join(lines) + "\n", encoding="utf8")
    print(name, len(cases), "messages,", sum(not case["spans"] for case in cases), "without an address")


if __name__ == "__main__":
    lines = (HERE / "by_hand.txt").read_text(encoding="utf8").splitlines()
    by_hand = [read_marks(line) for line in lines if line.strip()]
    seen = {case["text"].lower() for case in by_hand}
    write("train.jsonl", [case for case in make_part(0) if case["text"].lower() not in seen])
    write("new_sentences.jsonl", make_part(1))
    write("by_hand.jsonl", by_hand)
