"""Writes the chat messages we train the address model on.

[H ...] is house, street or area. [L ...] is a landmark. [P ...] is a pincode.
"Near" stays outside a landmark. "Behind" and "opposite" stay inside, because they are a different door.

The first version had 12 names per list. The model learned the lists by heart and tripped over every
new name. So names are now put together from parts, and some are pure nonsense: it has to read the
words around a name.

python ml/make_cases.py
"""
import json
import random
import re
from pathlib import Path

HERE = Path(__file__).parent
PER_SENTENCE = 45  # how often each address sentence is filled with new names
PER_PLAIN = 16  # the same for messages without an address
random.seed(7)

NAMES = {
    "en": "Rajiv Nehru Subhash Lakshmi Ganesh Krishna Ashok Vivekananda Tagore Laxmi Defence Railway Model Church Temple Lake River Garden Sunrise Silver Golden Royal Maple Orchid Lotus Ocean Hill Forest Emerald Sapphire Prince Queens Victoria Brigade Residency Whitefield Koramangala Andheri Powai Dwarka Rohini Malviya Kothrud Baner Wakad Hinjewadi Velachery Adyar Banjara Jubilee Madhapur Kondapur Alkapuri Navrangpura Satellite Bopal Hazratganj Aliganj Gomti Boring Kankarbagh Ballygunge Behala Sarojini Lajpat Janak Pitampura".split(),
    "hinglish": "ram sita durga ganesh krishna laxmi saraswati nehru subhash ambedkar indira rajiv azad bhagat tilak ashok vikas adarsh nav jyoti prem anand suraj chandra kamal moti hira sona chandi rani raja sultan akbar hari om sai balaji mahavir buddha guru nanak kabir tulsi amar jawahar patel yadav gupta verma mishra lohia birsa kisan mazdoor sadar kotwali chhota bada upar niche purab paschim".split(),
    "hi": "राम सीता दुर्गा गणेश कृष्ण लक्ष्मी नेहरू सुभाष अंबेडकर इंदिरा राजीव भगत तिलक अशोक विकास आदर्श ज्योति प्रेम आनंद सूरज कमल मोती हीरा रानी साईं बालाजी महावीर गुरु नानक कबीर तुलसी अमर पटेल यादव गुप्ता वर्मा मिश्रा सदर".split(),
    "ta": "ராஜா கண்ணன் நேரு அம்பேத்கர் காமாட்சி மீனாட்சி கணபதி சரஸ்வதி ராமர் சிவன் வள்ளுவர் கம்பர் இந்திரா ராஜாஜி பெரியார் அண்ணா கலைஞர் குமரன் செல்வம் முத்து வேலன் தாமரை மல்லிகை சூரியன் சந்திரன் வடக்கு தெற்கு மேற்கு புதிய பெரிய".split(),
}
NONSENSE = {
    "en": "ka lo mi ra ten vel dor san bri mo pa nu shi gar wen tal".split(),
    "hinglish": "ba du ki ra pur ma lo jha ni ta gu sha ve dhi kho ra".split(),
    "hi": "का रा मी लो पु ता नी गु शा दे खो बा".split(),
    "ta": "கா ரா மி லோ பு தா நி கு வே செ மா பா".split(),
}
# {n} is a number, {x} a name, {c} a letter
HOUSES = {
    "en": "flat {n}|flat no {n}{c}|flat no. {n}|house no {n}|house number {n}|house {n}|h.no {n}|h no {n}/{n2}|{c}-{n}|{c} {n}|{c}{n}|{n}/{n2}|#{n}|no {n}|no. {n}|door no {n}|door number {n}-{n2}|plot {n}|plot no {n}|villa {n2}|bungalow {n2}|room {n}|room no {n2}|shop no {n2}|tower {n2} flat {n}|tower {c} {n}|block {c} {n}|wing {c} {n}|unit {n}|quarter no {n}|{n2}th floor|ground floor|first floor|top floor|{n2}th floor, {c} block|{x} house|{x} villa, {n2}th floor|apartment {n}|pg room {n2}|{n}".split("|"),
    "hinglish": "ghar no {n}|ghar number {n}|ghar {n}|ghar no. {n}|makan {n}|makan no {n}|makaan number {n}|makan sankhya {n}|h no {n}|h.no {n}/{n2}|flat {n}|flat no {n}|plot no {n}|plot {n}|room no {n}|kamra no {n2}|dukan no {n2}|{c}-{n}|{c} {n}|{n}/{n2}|{n}/{c}|quarter no {n}|pehli manzil|teesri manzil|chauthi manzil|upar wala floor|ground floor|{n2} floor|{x} niwas|{x} bhawan|{x} sadan, {n2} floor|{x} kutir|khata no {n}|tower {n2} flat {n}|block {c} flat {n}".split("|"),
    "hi": "मकान नंबर {n}|मकान नं {n}|मकान {n}|घर नंबर {n}|घर {n}|फ्लैट {n}|फ्लैट नंबर {n}|प्लॉट {n}|प्लॉट नंबर {n}|कमरा नंबर {n2}|दुकान नंबर {n2}|पहली मंज़िल|तीसरी मंज़िल|{x} निवास|{x} भवन|{x} सदन|{n}/{n2}|{c}-{n}".split("|"),
    "ta": "வீட்டு எண் {n}|வீடு {n}|எண் {n}|எண் {n}/{n2}|கதவு எண் {n}|பிளாட் {n}|பிளாட் எண் {n}|மனை எண் {n}|அறை {n2}|கடை எண் {n2}|முதல் மாடி|மூன்றாவது மாடி|{x} இல்லம்|{x} நிலையம் {n2}|{n}/{n2}".split("|"),
}
AREAS = {
    "en": "{x} Road|{x} Nagar|{x} Colony|{x} Street|{x} Lane|{x} Apartments|{x} Enclave|{x} Heights|{x} Layout|{x} Extension|{x} Society|{x} Towers|{x} Park|{x} Vihar|{x} Garden|{x} Main Road|{x}|{x} {x2}|{x} Phase {n2}|{x} Sector {n2}|sector {n2}|sector {n2} {x}|{n2}th cross {x}|{n2}th main {x}|{x} {n2}nd stage|{n2}th street {x}|lane {n2}, {x}|{x} village|{x} Campus|{x} Plaza|{x} Chowk|old {x} road|ward {n2}|{x} industrial area|{x} East|{x} West".split("|"),
    "hinglish": "{x} nagar|{x} colony|{x} vihar|{x} mohalla|{x} gali|{x} puram|{x}pur|{x}ganj|{x}garh|{x} gaon|{x} basti|{x} tola|{x} bagh|{x} bazaar|{x} bazar|{x} road|{x} marg|{x} chowk|{x} enclave|{x} apartment|gali no {n2}|gali number {n2} {x} nagar|gali {n2}|sector {n2}|sector {n2} {x} nagar|ward no {n2}|ward {n2} {x}pur|gram {x}pur|village {x}pur post {x2}ganj|{x} {x2} nagar|{x} society|{x} complex|purana {x} road|{x} chauraha road".split("|"),
    "hi": "{x} नगर|{x} कॉलोनी|{x} विहार|{x} मोहल्ला|{x} गली|{x}पुर|{x}गंज|{x} गांव|{x} बस्ती|{x} बाग|{x} बाज़ार|{x} रोड|{x} मार्ग|{x} अपार्टमेंट|गली नंबर {n2}|गली {n2}|सेक्टर {n2}|वार्ड {n2}|ग्राम {x}पुर|ग्राम {x}पुर पोस्ट {x2}गंज|{x} {x2} नगर".split("|"),
    "ta": "{x} தெரு|{x} நகர்|{x} சாலை|{x} வீதி|{x} காலனி|{x} பேட்டை|{x} புரம்|{x} பாளையம்|{x} சந்து|{n2}வது தெரு|{n2}வது தெரு {x} நகர்|{n2}வது குறுக்கு சாலை|வார்டு {n2}|{x} அபார்ட்மெண்ட்|{x} கிராமம்|{x} {x2} தெரு".split("|"),
}
PLACES = {
    "en": "{x} temple|{x} hospital|{x} school|{x} mall|{x} bank|{x} ATM|{x} hotel|{x} medical store|{x} church|{x} college|{x} bakery|{x} sweets|{x} gym|{x} clinic|{x} petrol pump|{x} supermarket|{x} statue|ICICI bank|Axis ATM|PNB|Dominos|KFC|McDonalds|DMart|police station|railway station|fire station|hospital|school|temple|mosque|gas agency|the park|the big banyan tree|the red building|the green gate|the flyover|the signal|the old well|water pump|electricity office|court|library|cinema hall|community hall|tea stall|vegetable market|kids play school|{x} tuition centre|car showroom|the canal|the bridge".split("|"),
    "hinglish": "{x} mandir|{x} masjid|{x} hospital|{x} school|{x} dhaba|{x} hotel|{x} medical|{x} kirana|{x} kirana store|{x} sweets|{x} mishthan|{x} jewellers|{x} tailor|{x} dairy|{x} petrol pump|{x} bank|{x} talkies|{x} statue|{x} murti|{x} gate|mandir|masjid|school|hospital|thana|police chowki|railway phatak|purana kuan|bargad ka ped|neem ka ped|talab|nala|puliya|flyover|ration ki dukaan|doodh ki dairy|nai ki dukaan|pan ki dukaan|cycle wali dukaan|lal makan|hara gate|peeli building|bijli ghar|bijli ka khamba|anganwadi|panchayat bhawan|kabristan|park|cinema hall|ICICI ATM|PNB bank|{x} coaching|{x} hardware|{x} atta chakki wala".split("|"),
    "hi": "{x} मंदिर|{x} मस्जिद|{x} अस्पताल|{x} स्कूल|{x} ढाबा|{x} मेडिकल|{x} किराना|{x} डेयरी|{x} बैंक|मंदिर|मस्जिद|स्कूल|अस्पताल|थाना|पुलिस चौकी|रेलवे फाटक|पुराना कुआं|बरगद का पेड़|नीम का पेड़|तालाब|पुलिया|राशन की दुकान|चाय की दुकान|लाल मकान|हरा गेट|बिजली घर|पंचायत भवन|पार्क|{x} मिठाई".split("|"),
    "ta": "{x} கோவில்|{x} மசூதி|{x} மருத்துவமனை|{x} பள்ளி|{x} ஹோட்டல்|{x} மெடிக்கல்|{x} ஸ்டோர்ஸ்|{x} வங்கி|கோவில்|பள்ளி|மருத்துவமனை|காவல் நிலையம்|ரயில் நிலையம்|ஆலமரம்|குளம்|பாலம்|டீ கடை|மளிகை கடை|பால் கடை|பச்சை கேட்|சிவப்பு கட்டிடம்|பூங்கா|நூலகம்|தபால் நிலையம்|மின்சார அலுவலகம்|{x} சிலை".split("|"),
}
CITIES = {
    "en": "Pune Jaipur Lucknow Indore Mumbai Delhi Surat Noida Gurgaon Hyderabad Chennai Bangalore Kolkata Ranchi Nashik Kochi Vadodara Chandigarh".split(),
    "hinglish": "indore lucknow kanpur jaipur varanasi meerut ranchi gwalior bareilly allahabad delhi surat raipur udaipur kota jhansi".split(),
    "hi": "इंदौर लखनऊ कानपुर जयपुर वाराणसी मेरठ रांची ग्वालियर बरेली दिल्ली सूरत रायपुर".split(),
    "ta": "சென்னை மதுரை திருச்சி வேலூர் ஈரோடு திருநெல்வேலி தஞ்சாவூர் கரூர்".split(),
}
PEOPLE = {
    "en": "Rahul Priya Amit Sneha Arjun Neha Vikram Pooja Imran Fatima John Anita".split(),
    "hinglish": "rahul priya amit sneha pinky guddu sonu imran bhabhi papa mummy chachu".split(),
    "hi": "राहुल प्रिया अमित पिंकी सोनू पापा मम्मी भाई".split(),
    "ta": "ராகுல் பிரியா குமார் செல்வி அப்பா அம்மா அண்ணன்".split(),
}

DAYS = {
    "en": "today|tomorrow|day after tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this weekend|next monday".split("|"),
    "hinglish": "aaj|kal|parso|somwar|mangalwar|budhwar|guruwar|shukrawar|shanivar|itwar|monday|tuesday|friday|saturday".split("|"),
    "hi": "आज|कल|परसों|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार".split("|"),
    "ta": "இன்று|நாளை|நாளைக்கு|நாளை மறுநாள்|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி|ஞாயிறு".split("|"),
}
TIMES = {
    "en": "morning|afternoon|evening|night|noon|after lunch|before lunch".split("|"),
    "hinglish": "subah|dopahar|shaam|sham|raat|dopahar ke baad|morning|evening".split("|"),
    "hi": "सुबह|दोपहर|शाम|रात|दोपहर के बाद".split("|"),
    "ta": "காலை|மதியம்|மாலை|இரவு|சாயங்காலம்".split("|"),
}

SENTENCES = {
    "en": """[H {house}], [H {area}], near [L {place}], [P {pin}]|the address is wrong, it is [H {house} {area}] near [L {place}] [P {pin}]|[L {place}]|[H {house}]|[P {pin}]|near [L {place}]|[H {house} {area}]|[H {area}]
[L opposite {place}], [H {area}]|[L behind {place}] [P {pin}]|its [H {house}] , [H {area}] {city}|[P {pin}] , [L {place}]|I moved, new address [H {house}, {area}] {city} [P {pin}]|landmark is [L {place}]|landmark: [L {place}]|pincode is [P {pin}]|pin [P {pin}]
[H {house}] and landmark [L {place}]|come to [H {area}], just ask for [L {place}]|please deliver at [H {house}] [H {area}] tomorrow evening|[H {area}] near the [L {place}]|you can write [L {place}] as landmark|house number is [H {house}]
[H {house}], [H {area}], [H {area2}], {city} - [P {pin}]|[H {house}] [H {area}] [L beside {place}]|[L above {place}], [H {area}]|we live at [H {house}], [H {area}]|I stay near [L {place}] in [H {area}]|there is a [L {place}] close by|closest landmark would be [L {place}]
[P {pin}] [H {area}] {city}|deliver to [H {area}] instead, [H {house}]|not the old flat, now it is [H {house}], [H {area}]|the gate is [L across from {place}]|[H {house}] , [L in front of {place}] , [H {area}] , [P {pin}]|area is [H {area}]|street name [H {area}]
address: [H {house}], [H {area}], [L {place}], {city}, [P {pin}]|{person} here, [H {house}] [H {area}] near [L {place}]|for {person}, [H {house}], [H {area}], [P {pin}], call before coming|turn left at [L {place}], then [H {house}]|come {day} december to [H {house}] [H {area}]
it should say [H {house}] not {n}|{city}, [H {area}], [H {house}]|[H {area}] [P {pin}], reach by {hour} pm|I am staying with {person} at [H {area}], [H {house}]""",
    "hinglish": """[H {house}], [H {area}], [L {place}] ke paas, [P {pin}]|address galat hai, [H {house} {area}] [L {place}] ke paas [P {pin}]|[L {place}]|[H {house}]|[H {area}]|[H {area}] [L {place}]|[L {place}] ke pass|[H {house} {area}]
[L {place} ke samne], [H {area}]|[L {place} ke peeche] [P {pin}]|[H {area}] [L {place} ke piche wali gali]|[P {pin}] , [H {area}] [L {place}]|naya ghar le liya, [H {house}, {area}] {city} [P {pin}]|landmark [L {place}] hai|pincode [P {pin}] hai
bhaiya [L {place}] ke paas aa jao, [H {house}]|[H {area}] me [L {place}] ke bagal me|[H {house}] [H {area}] pe kal shaam ko bhej do|[L {place} ke samne wala ghar]|[H {house}] hai mera, [L {place}] ke pas|ghar [H {area}] me hai
[H {house}] [H {area}] [H {area2}] {city} [P {pin}]|[L {place}] ke nazdeek|[L {place} ke upar], [H {area}]|hum [H {area}] me rehte hai, [H {house}]|[L {place}] ke baju me [H {house}]|[H {area}] aana, wahan [L {place}] milega|bas [L {place}] tak aa jao phir call karna
{person} ka ghar, [H {house}], [H {area}]|[H {house}] {city} me, [H {area}]|purana wala nahi, ab [H {area}] me [H {house}]|[P {pin}] {city} [H {area}]|yaha paas me [L {place}] hai|pin code to [P {pin}] hai, area [H {area}]|address ye hai: [H {house}], [H {area}], [L {place}] ke paas
[L {place}] se left lena, [H {house}]|{hour} baje ke baad [H {house}] [H {area}] pe aana|[H {area}] , [L {place} ki gali me]|[H {house}] , [L {place}] ke pas wali gali , [P {pin}]|{city} ke [H {area}] me, [L {place}] ke paas|gaon [H {area}] me [L {place}] ke pas
{person} ke naam se, [H {house}], [H {area}], [P {pin}]|{n} nahi, [H {house}] hai""",
    "hi": """[H {house}], [H {area}], [L {place}] के पास, [P {pin}]|पता गलत है, [H {house}, {area}], [L {place}] के पास, [P {pin}]|[L {place}]|[H {house}]|[H {area}]|[P {pin}]|[L {place}] के पास|[L {place} के सामने], [H {area}]|[H {area}] {city} [P {pin}]|पिनकोड [P {pin}] है
[L {place} के पीछे] [H {house}]|नया पता [H {house} {area}] {city}|[H {area}], [L {place}]|[H {house}], [H {area}], {city}, [P {pin}]|हम [H {area}] में रहते हैं|[L {place}] के बगल में [H {house}]|[H {area}] में [L {place}] के पास आ जाइए|{person} का घर, [H {house}], [H {area}]
अब [H {area}] में [H {house}] है|पास में [L {place}] है|लैंडमार्क [L {place}]|[P {pin}], [H {area}]|कल [H {house}] [H {area}] पर आना|पुराना नहीं, [H {house}], [H {area}]""",
    "ta": """[H {house}], [H {area}], [L {place}] அருகில், [P {pin}]|முகவரி தவறு. [H {house}, {area}], [L {place}] அருகில், [P {pin}]|[L {place}]|[H {house}]|[H {area}]|[P {pin}]|[L {place}] பக்கத்தில்|[L {place} எதிரில்], [H {area}]|[H {area}] {city} [P {pin}]|பின்கோடு [P {pin}]
[L {place} பின்னால்] [H {house}]|புதிய முகவரி [H {house} {area}] {city}|[H {area}], [L {place}]|[H {house}], [H {area}], {city}, [P {pin}]|நாங்க [H {area}] இருக்கோம்|[L {place}] கிட்ட [H {house}]|[H {area}] வாங்க, [L {place}] பக்கத்தில்
{person} வீடு, [H {house}], [H {area}]|இப்போ [H {area}], [H {house}]|பக்கத்தில் [L {place}] இருக்கு|அடையாளம் [L {place}]|[P {pin}], [H {area}]|நாளைக்கு [H {house}] [H {area}] வாங்க""",
}

# The same places and numbers, but the customer is not telling us where they live.
PLAIN = {
    "en": """I was at {place} when he came|I am at {place} right now|I will be at {place} till {hour}|stuck at {place}, come tomorrow|going to {place} in the evening|my kid is in {place}|I work at {place}|{person} is in the hospital|we are in {city} till {day}|out of station till {day}
back from {city} on the {day}th|{day}|{day} please|not {day}, {day2}|make it {day}|no {day2} is better|{day} december morning|the {day2}th after {hour}|after {hour}|before {hour} pm|between {hour} and {hour2}|at {hour}:30|{hour} o clock|come at {hour} sharp|my shift ends at {hour}
{person} will take it|give it to {person}|this is {person} not {person2}|who is {person}?|wrong person|call {phone}|my new number is {phone}|{phone}|order {order}|where is order {order}|tracking id {order}|otp is {n}|my otp {n} came|{money} only?|I have {money} cash|I paid {money} by upi|refund my {money}
bill says {money} not {money2}|can I pay {money} online|{n2} items missing|I ordered {n2} pieces|size {n2} please|I need size {n2} not {hour}|it weighs {n2} kg|{n2} days late already|waited {n2} hours|he called {n2} times|nobody came|nobody called me|no one rang the bell|the bell is not working
the address is same|same address|address is fine|you have the wrong address|let me send the address|which address do you have?|what address is on it|can I change the pincode|is my pincode wrong|the landmark is wrong|I will share location|same house|I am home all day|I am at home now|not at home|I live alone
come to my house|come home|leave it at the door|leave it at the gate|keep it with the neighbour|the guard will take it|the lift is broken|I don't want it any more|too late, I bought it from a shop|cheaper in the market|why so late|very bad service|you people are useless|hello|hi|ok|yes|no|thanks|sorry|wait|who is this|is this a bot
send me a photo|can I open it first|is it fragile|return it|please return the parcel|I want to talk to someone|talk to a human|evening works|morning is fine|any time|tomorrow|day after|next week|sunday|monday after lunch|on saturday between {hour} and {hour2}|I sleep till {hour}
the {place} is closed today|I went to {place} to buy it|{place} sells it for {money}|met him near the door|the road is blocked|traffic is bad today|it is raining here|power cut here|I am in a meeting|driving, talk later|in the train|flight at {hour}
{weekday}|{weekday} {time}|{weekday} {time} please|come {weekday} {time}|yes {weekday} {time} is good|not {weekday}, {weekday2}|{weekday} I am out, {weekday2} at home|send it {weekday} in the {time}|{weekday} after {hour}|I still want it, send it {weekday}|deliver it {weekday} {time}|after {place} I am free|pick up from {place} at {hour}
my phone was off|my phone was switched off|I missed the call|I could not pick up|I was asleep|stop messaging me|stop calling|do not disturb me|you are all idiots|what nonsense is this|this is a joke|worst company|I will complain|are you mad|leave me alone|why do you keep asking|I already told you|he shouted at me|somebody took it|everybody was home""",
    "hinglish": """{place} gaya hu|{place} me hu abhi|{place} pe hu, baad me aana|kal {place} jana hai|{place} se {hour} baje aaunga|{place} me kaam karta hu|baccha {place} me hai|{person} {place} gaye hai|abhi {city} me hu|{city} se {day} ko aaunga|gaon gaya hu {day} tak|bahar hu {day2} din|shaadi hai {city} me
{day}|{day} ko|{day} ko aao|{day} nahi {day2} ko|{day2} theek rahega|{day} december ko subah|{hour} baje|{hour} baje aana|{hour} baje ke baad|{hour} baje se pehle|{hour} se {hour2} ke beech|sham {hour} baje|subah {hour} baje tak|saade {hour} baje|{hour} baje so ke uthta hu|duty {hour} baje khatam hoti hai
{person} ko de dena|{person} le lega|main {person} bol raha hu|{person} kaun hai|galat number|{phone} pe phone karo|naya number {phone}|{phone}|order {order}|order {order} kaha hai|{order} ka kya hua|otp {n}|otp {n} aaya|{money} dene hai na|{money} cash hai mere paas|{money} upi kar diya|paise wapas karo {money}
{money} nahi {money2} likha hai|gpay se {money} de du|{n2} cheez kam hai|{n2} piece mangaye the|size {n2} chahiye|{n2} number ka joota|{n2} kilo ka hai|{n2} din ho gaye|{n2} ghante wait kiya|{n2} baar call aaya|koi nahi aaya|kisi ne call nahi kiya|kisi ne ghanti nahi bajayi|ghanti kharab hai
address same hai|wahi address hai|pata theek hai|galat address dala hai|address bhejta hu|kaunsa address hai|address kya likha hai|pincode galat hai kya|landmark galat hai|location bhej du|wahi ghar hai|ghar pe hu|ghar pe hi hu aaj|ghar pe koi nahi|main akela rehta hu|ghar aa jao
darwaze pe rakh do|gate pe chhod do|padosi ko de do|guard le lega|lift kharab hai|nahi chahiye ab|dukaan se le liya|bazaar me sasta hai|itna late kyu|bekar service hai|kya bakwas hai|namaste|haan|ji|nahi|theek hai|ok bhai|accha|ruko|kaun|bot ho kya
photo bhejo|khol ke dekh sakta hu|wapas kar do|parcel wapas bhej do|kisi se baat karao|insaan se baat karni hai|shaam ko|subah aana|kabhi bhi|kal|parso|agle hafte|itwar ko|somwar ko dopahar ke baad|shanivar ko {hour} baje|kal nahi parso
{place} band hai aaj|{place} se kharid liya|{place} me {money} ka mil raha hai|raasta band hai|traffic bahut hai|baarish ho rahi hai|light nahi hai|meeting me hu|gaadi chala raha hu|train me hu|{hour} baje ki train hai|puja hai ghar me|mehman aaye hai ghar pe|tabiyat kharab hai|so raha tha
{weekday}|{weekday} {time}|{weekday} {time} ko|{weekday} {time} ko aana|{weekday} {time} ko bhej do|haan {weekday} {time} theek hai|{weekday} nahi {weekday2}|{weekday} bahar hu, {weekday2} ghar pe|{weekday} {time} me aa jana bhai|{weekday} {hour} baje ke baad|chahiye mujhe, {weekday} bhej do|{place} ke baad free hu|{place} khatam hone ke baad
phone band tha|phone switch off tha|call miss ho gaya|call nahi utha paya|bhaiya phone silent pe tha|baar baar call mat karo|message mat karo|pareshan mat karo|dimag kharab mat karo|pagal samjha hai kya|tum log chor ho|ghatiya company|complaint karunga|mazaak hai kya|time barbaad mat karo|kitni baar bolu|pehle hi bata diya|kyu puch rahe ho baar baar""",
    "hi": """{place} गया हूँ|अभी {place} में हूँ|{place} से {hour} बजे आऊँगा|{person} {place} गए हैं|अभी {city} में हूँ|{day} तक बाहर हूँ|{day}|{day} को|{day} को आओ|{day} नहीं {day2} को|{hour} बजे|{hour} बजे आना|{hour} बजे के बाद|{hour} से {hour2} के बीच|सुबह {hour} बजे|{person} को दे देना|मैं {person} बोल रहा हूँ
{phone} पर फोन करो|{phone}|ऑर्डर {order}|ऑर्डर {order} कहाँ है|ओटीपी {n}|{money} देने हैं|{money} दे दिए|{money} नहीं {money2}|{n2} दिन हो गए|साइज़ {n2} चाहिए|कोई नहीं आया|किसी ने फोन नहीं किया|वही पता है|पता ठीक है|पता भेजता हूँ|पिनकोड गलत है क्या|घर पर हूँ|घर पर कोई नहीं
गेट पर रख दो|पड़ोसी को दे दो|नहीं चाहिए|दुकान से ले लिया|नमस्ते|हाँ|जी|नहीं|ठीक है|कौन|वापस कर दो|किसी से बात कराओ|शाम को|कल|परसों|रविवार को|{place} बंद है आज|रास्ता बंद है|बारिश हो रही है|ट्रेन में हूँ|तबीयत खराब है
{weekday}|{weekday} {time}|{weekday} {time} को|{weekday} {time} को आना|{weekday} {time} को भेजिए|हाँ, {weekday} {time} ठीक है|{weekday} नहीं, {weekday2}|{weekday} बाहर हूँ|मुझे चाहिए, {weekday} भेज दो|{weekday} {hour} बजे के बाद|{place} के बाद खाली हूँ|{place} में था
फ़ोन बंद था|फ़ोन साइलेंट पर था|फ़ोन नहीं उठा पाया|कॉल मिस हो गई|माफ़ करना|परेशान मत करना|बार बार फ़ोन मत करो|मैसेज मत करो|बेकार कंपनी है|शिकायत करूँगा|दिमाग मत खाओ|पागल हो क्या|मज़ाक है क्या|कितनी बार बताऊँ|दुकान बंद करके आऊँगा""",
    "ta": """{place} போயிருக்கேன்|இப்போ {place} இருக்கேன்|{person} {place} போயிருக்காங்க|இப்போ {city} இருக்கேன்|{day} வரை ஊரில் இல்லை|{day}|{day} வாங்க|{day} இல்லை {day2}|{hour} மணிக்கு|{hour} மணிக்கு வாங்க|{hour} மணிக்கு பிறகு|{hour} முதல் {hour2} வரை|காலை {hour} மணி|{person} கிட்ட கொடுங்க|நான் {person} பேசுறேன்
{phone} கூப்பிடுங்க|{phone}|ஆர்டர் {order}|ஆர்டர் {order} எங்கே|ஓடிபி {n}|{money} கொடுக்கணுமா|{money} கொடுத்துட்டேன்|{n2} நாள் ஆச்சு|சைஸ் {n2} வேணும்|யாரும் வரல|யாரும் கூப்பிடல|அதே முகவரி|முகவரி அனுப்புறேன்|வீட்டில் இருக்கேன்|வீட்டில் யாரும் இல்லை|வாசலில் வைங்க
வேண்டாம்|கடையில் வாங்கிட்டேன்|வணக்கம்|ஆமா|சரி|இல்லை|யார்|திருப்பி அனுப்புங்க|மாலை|நாளை|நாளை மறுநாள்|ஞாயிறு|{place} இன்று மூடியிருக்கு|மழை பெய்யுது|ரயிலில் இருக்கேன்|உடம்பு சரியில்லை
{weekday}|{weekday} {time}|{weekday} {time} வாங்க|{weekday} {time} அனுப்புங்க|{weekday} {time} வரலாம்|ஆமா, {weekday} {time} சரி|{weekday} வேண்டாம், {weekday2}|{weekday} வெளியே இருப்பேன்|எனக்கு வேணும், {weekday} அனுப்புங்க|{weekday} {hour} மணிக்கு பிறகு|{day} தேதி {time}|{day} தேதி அனுப்புங்க|{place} முடிஞ்சு வரேன்
போன் ஆஃப்ல இருந்தது|போன் எடுக்க முடியல|கால் மிஸ் ஆயிடுச்சு|மன்னிச்சிடுங்க|தொந்தரவு செய்யாதீங்க|திரும்ப திரும்ப கூப்பிடாதீங்க|மெசேஜ் அனுப்பாதீங்க|மோசமான சேவை|புகார் கொடுப்பேன்|பைத்தியமா|எத்தனை தடவை சொல்றது|ஏன் இவ்வளவு லேட்""",
}

MARK = re.compile(r"\[([HLP]) ([^\]]*)\]")


def split_sentences(text):
    return text.replace("\n", "|").split("|")


def make_name(language):
    """One name in three is nonsense. No list has every colony in India."""
    if random.random() < 0.33:
        name = "".join(random.sample(NONSENSE[language], random.randint(2, 3)))
        return name.capitalize()
    return random.choice(NAMES[language])


def make_place_words(patterns, language):
    numbers = {"n": random.choice([random.randint(1, 99), random.randint(100, 1999)]), "n2": random.randint(1, 40)}
    return random.choice(patterns).format(x=make_name(language), x2=make_name(language), c=random.choice("ABCDEFGH"), **numbers)


def make_words(language):
    """Everything a sentence can ask for, new every time."""
    pin = str(random.randint(110001, 855999))
    return {
        "house": make_place_words(HOUSES[language], language),
        "area": make_place_words(AREAS[language], language),
        "area2": make_place_words(AREAS[language], language),
        "place": make_place_words(PLACES[language], language),
        "city": random.choice(CITIES[language]),
        "person": random.choice(PEOPLE[language]), "person2": random.choice(PEOPLE[language]),
        "weekday": random.choice(DAYS[language]), "weekday2": random.choice(DAYS[language]), "time": random.choice(TIMES[language]),
        "pin": random.choice([pin, pin, f"{pin[:3]} {pin[3:]}"]),
        "day": random.randint(1, 31), "day2": random.randint(1, 31),
        "hour": random.randint(1, 12), "hour2": random.randint(1, 12),
        "n": random.randint(10, 9999), "n2": random.randint(2, 40),
        "money": random.randint(49, 4999), "money2": random.randint(49, 4999),
        "order": random.randint(10000, 9999999), "phone": random.randint(6 * 10**9, 10**10 - 1),
    }


def make_messy(text):
    """People type fast on a phone. The marks must survive."""
    if random.random() < 0.3:
        text = text.replace(",", "")
    if random.random() < 0.2:
        text = re.sub(r"([a-z])\1", r"\1", text)  # "dukaan" -> "dukan"
    if random.random() < 0.2:
        text += random.choice([" please", " ok", " ?", "...", " jaldi", " thanks", " bhai", "!"])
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


def add_plain_talk(sentence, language):
    """"Sorry, my phone was off. 12 MG Road." People say two things in one message."""
    plain = random.choice(split_sentences(PLAIN[language]))
    both = [sentence, plain] if random.random() < 0.5 else [plain, sentence]
    return random.choice([". ", ", ", " "]).join(both)


def make_cases(sentences_by_language, times):
    cases = []
    for language, sentences in sentences_by_language.items():
        for sentence in split_sentences(sentences):
            for _ in range(times):
                whole = add_plain_talk(sentence, language) if random.random() < 0.3 else sentence
                case = read_marks(make_messy(whole.format(**make_words(language))))
                if random.random() < 0.4:
                    case["text"] = case["text"].lower()
                cases.append(case)
    return cases


def read_cases(name):
    return [json.loads(line) for line in (HERE / name).read_text(encoding="utf8").splitlines()]


def shape(text):
    """'come at 5?' and 'Come at 7' are the same message for us."""
    return re.sub(r"[\W\d_]+", " ", text.lower()).strip()


def write(name, cases):
    lines = [json.dumps(case, ensure_ascii=False) for case in cases]
    (HERE / name).write_text("\n".join(lines) + "\n", encoding="utf8")
    print(name, len(cases), "messages,", sum(not case["spans"] for case in cases), "without an address")


if __name__ == "__main__":
    lines = (HERE / "by_hand.txt").read_text(encoding="utf8").splitlines()
    write("by_hand.jsonl", [read_marks(line) for line in lines if line.strip()])

    # new_sentences.jsonl comes from the first version of this script and stays as it is,
    # so every training is scored on the same messages. Nothing from a test may be trained on.
    tests = read_cases("by_hand.jsonl") + read_cases("new_sentences.jsonl")
    tested = {shape(case["text"]) for case in tests if shape(case["text"])}
    cases = make_cases(SENTENCES, PER_SENTENCE) + make_cases(PLAIN, PER_PLAIN)
    unique = {case["text"]: case for case in cases}
    write("train.jsonl", [case for case in unique.values() if shape(case["text"]) not in tested])
