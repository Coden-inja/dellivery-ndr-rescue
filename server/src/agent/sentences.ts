import type { Language } from './language.ts'

export const SENTENCES = {
  hello: {
    en: 'Hello [NAME], this is Dellivery. We could not deliver your [BRAND] parcel.',
    hi: 'नमस्ते [NAME], Dellivery से। हम आपका [BRAND] पार्सल नहीं पहुँचा पाए।',
    hinglish: 'Namaste [NAME], Dellivery se. Hum aapka [BRAND] parcel deliver nahi kar paaye.',
    ta: 'வணக்கம் [NAME], Dellivery-யிலிருந்து. உங்கள் [BRAND] பார்சலை டெலிவரி செய்ய முடியவில்லை.',
  },
  reminder: {
    en: 'Your [BRAND] parcel is still waiting for you.',
    hi: 'आपका [BRAND] पार्सल अभी भी आपका इंतज़ार कर रहा है।',
    hinglish: 'Aapka [BRAND] parcel abhi bhi aapka intezaar kar raha hai.',
    ta: 'உங்கள் [BRAND] பார்சல் இன்னும் உங்களுக்காகக் காத்திருக்கிறது.',
  },
  addressNotFound: {
    en: 'The courier could not find the address.',
    hi: 'कूरियर को पता नहीं मिला।',
    hinglish: 'Courier ko address nahi mila.',
    ta: 'கூரியரால் முகவரியைக் கண்டுபிடிக்க முடியவில்லை.',
  },
  noMoneyOff: {
    en: "Sorry, we can't offer a refund, a discount or free delivery.",
    hi: 'माफ़ कीजिए, हम रिफंड, छूट या मुफ़्त डिलीवरी नहीं दे सकते।',
    hinglish: 'Sorry, hum refund, discount ya free delivery nahi de sakte.',
    ta: 'மன்னிக்கவும், பணத்தைத் திரும்பவோ, தள்ளுபடியோ, இலவச டெலிவரியோ எங்களால் தர முடியாது.',
  },
  addressSaved: {
    en: 'Your new address is saved.',
    hi: 'आपका नया पता सेव हो गया है।',
    hinglish: 'Aapka naya address save ho gaya hai.',
    ta: 'உங்கள் புதிய முகவரி சேமிக்கப்பட்டது.',
  },
  paymentLink: {
    en: 'You can pay online here: [LINK]',
    hi: 'आप यहाँ ऑनलाइन भुगतान कर सकते हैं: [LINK]',
    hinglish: 'Aap yahan online pay kar sakte hain: [LINK]',
    ta: 'இங்கே ஆன்லைனில் பணம் செலுத்தலாம்: [LINK]',
  },
  noSunday: {
    en: "We don't deliver on Sundays.",
    hi: 'हम रविवार को डिलीवरी नहीं करते।',
    hinglish: 'Hum Sunday ko delivery nahi karte.',
    ta: 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.',
  },
  dayNotPossible: {
    en: "We can't come on that day.",
    hi: 'उस दिन आना संभव नहीं है।',
    hinglish: 'Us din aana possible nahi hai.',
    ta: 'அந்த நாளில் வர முடியாது.',
  },
  askDay: {
    en: 'Which day should we come: [DAYS]?',
    hi: 'हम किस दिन आएँ: [DAYS]?',
    hinglish: 'Hum kis din aayein: [DAYS]?',
    ta: 'எந்த நாள் வரலாம்: [DAYS]?',
  },
  askSlot: {
    en: 'What time suits you on [DAY]: [SLOTS]?',
    hi: '[DAY] को कौन सा समय ठीक रहेगा: [SLOTS]?',
    hinglish: '[DAY] ko kaunsa time theek rahega: [SLOTS]?',
    ta: '[DAY] அன்று எந்த நேரம் வசதி: [SLOTS]?',
  },
  askAddress: {
    en: 'Please send us: [MISSING].',
    hi: 'कृपया यह भेज दीजिए: [MISSING]।',
    hinglish: 'Please ye bhej dijiye: [MISSING].',
    ta: 'தயவுசெய்து இதை அனுப்புங்கள்: [MISSING].',
  },
  confirmVisit: {
    en: 'Shall we come on [DAY], [SLOT]?',
    hi: 'क्या हम [DAY], [SLOT] को आ जाएँ?',
    hinglish: 'Kya hum [DAY], [SLOT] ko aa jayein?',
    ta: '[DAY], [SLOT] வரலாமா?',
  },
  confirmAddress: {
    en: 'Is this address right? [ADDRESS]',
    hi: 'क्या यह पता सही है? [ADDRESS]',
    hinglish: 'Kya ye address sahi hai? [ADDRESS]',
    ta: 'இந்த முகவரி சரியா? [ADDRESS]',
  },
  confirmPrepaid: {
    en: 'Would you like to pay online instead of cash?',
    hi: 'क्या आप कैश की जगह ऑनलाइन भुगतान करना चाहेंगे?',
    hinglish: 'Kya aap cash ki jagah online pay karna chahenge?',
    ta: 'பணத்திற்குப் பதிலாக ஆன்லைனில் செலுத்த விரும்புகிறீர்களா?',
  },
  confirmReturn: {
    en: "You don't want this parcel any more. Is that right?",
    hi: 'आपको यह पार्सल अब नहीं चाहिए, क्या यह सही है?',
    hinglish: 'Aapko ye parcel ab nahi chahiye, kya ye sahi hai?',
    ta: 'இந்த பார்சல் இனி வேண்டாம், சரிதானே?',
  },
  askWhatToDo: {
    en: 'Please choose one: get the parcel on a new day, change the address, pay online, or cancel it.',
    hi: 'कृपया इनमें से एक चुनिए: पार्सल किसी और दिन मँगाना, पता बदलना, ऑनलाइन भुगतान करना, या कैंसल करना।',
    hinglish: 'Please inme se ek chuniye: parcel kisi aur din mangwana, address badalna, online pay karna, ya cancel karna.',
    ta: 'இவற்றில் ஒன்றைத் தேர்வு செய்யுங்கள்: வேறு நாளில் பார்சல் பெறுவது, முகவரியை மாற்றுவது, ஆன்லைனில் செலுத்துவது, அல்லது ரத்து செய்வது.',
  },
  askWhatToDoPaid: {
    en: 'Please choose one: get the parcel on a new day, change the address, or cancel it.',
    hi: 'कृपया इनमें से एक चुनिए: पार्सल किसी और दिन मँगाना, पता बदलना, या कैंसल करना।',
    hinglish: 'Please inme se ek chuniye: parcel kisi aur din mangwana, address badalna, ya cancel karna.',
    ta: 'இவற்றில் ஒன்றைத் தேர்வு செய்யுங்கள்: வேறு நாளில் பார்சல் பெறுவது, முகவரியை மாற்றுவது, அல்லது ரத்து செய்வது.',
  },
  booked: {
    en: 'Done, your parcel is booked for [DAY], [SLOT].',
    hi: 'हो गया, आपका पार्सल [DAY], [SLOT] के लिए बुक है।',
    hinglish: 'Ho gaya, aapka parcel [DAY], [SLOT] ke liye book hai.',
    ta: 'முடிந்தது, உங்கள் பார்சல் [DAY], [SLOT] பதிவு செய்யப்பட்டது.',
  },
  returned: {
    en: "Done, we won't bring this parcel again.",
    hi: 'हो गया, हम यह पार्सल दोबारा नहीं लाएँगे।',
    hinglish: 'Ho gaya, hum ye parcel dobara nahi layenge.',
    ta: 'முடிந்தது, இந்த பார்சலை மீண்டும் கொண்டு வர மாட்டோம்.',
  },
  allDone: {
    en: 'Thank you, nothing more is needed from you.',
    hi: 'धन्यवाद, अब आपको कुछ नहीं करना है।',
    hinglish: 'Thank you, ab aapko kuch nahi karna hai.',
    ta: 'நன்றி, நீங்கள் வேறு எதுவும் செய்ய வேண்டியதில்லை.',
  },
  noted: {
    en: 'We have noted this. Our team will confirm it here soon.',
    hi: 'हमने यह नोट कर लिया है। हमारी टीम जल्द ही यहीं पुष्टि करेगी।',
    hinglish: 'Humne ye note kar liya hai. Hamari team jaldi yahin confirm karegi.',
    ta: 'இதைக் குறித்துக்கொண்டோம். எங்கள் குழு விரைவில் இங்கே உறுதி செய்யும்.',
  },
  stopped: {
    en: "Okay, we won't message you again. Write START if you change your mind.",
    hi: 'ठीक है, अब हम आपको मैसेज नहीं करेंगे। मन बदले तो START लिखिए।',
    hinglish: 'Theek hai, ab hum aapko message nahi karenge. Mann badle to START likhiye.',
    ta: 'சரி, இனி உங்களுக்குச் செய்தி அனுப்ப மாட்டோம். மனம் மாறினால் START என்று அனுப்புங்கள்.',
  },
  pincodeNotServed: {
    en: "Sorry, we don't deliver to that pincode. Please send us a new address: house number and street, a landmark nearby, and the pincode.",
    hi: 'माफ़ कीजिए, हम उस पिनकोड पर डिलीवरी नहीं करते। कृपया नया पता भेजिए: मकान नंबर और गली, पास का कोई लैंडमार्क, और पिनकोड।',
    hinglish: 'Maaf kijiye, us pincode par hum delivery nahi karte. Please naya address bhejiye: ghar ka number aur gali, paas ka landmark, aur pincode.',
    ta: 'மன்னிக்கவும், அந்த பின்கோடில் நாங்கள் டெலிவரி செய்வதில்லை. புதிய முகவரியை அனுப்புங்கள்: வீட்டு எண் மற்றும் தெரு, அருகிலுள்ள அடையாளம், பின்கோடு.',
  },
  welcomeBack: {
    en: 'Welcome back. How can we help with your parcel?',
    hi: 'फिर से स्वागत है। पार्सल में हम आपकी क्या मदद करें?',
    hinglish: 'Welcome back. Parcel mein hum aapki kya madad karein?',
    ta: 'மீண்டும் வரவேற்கிறோம். பார்சல் குறித்து எப்படி உதவலாம்?',
  },
  handToDesk: {
    en: 'We are passing this to our team. They will reply to you here.',
    hi: 'हम यह अपनी टीम को दे रहे हैं। वे आपको यहीं जवाब देंगे।',
    hinglish: 'Hum ye apni team ko de rahe hain. Wo aapko yahin reply karenge.',
    ta: 'இதை எங்கள் குழுவிடம் தருகிறோம். அவர்கள் இங்கேயே பதில் தருவார்கள்.',
  },
} satisfies Record<string, Record<Language, string>>

export type SentenceName = keyof typeof SENTENCES

export const SLOT_NAMES = {
  morning: { en: 'morning', hi: 'सुबह', hinglish: 'subah', ta: 'காலை' },
  afternoon: { en: 'afternoon', hi: 'दोपहर', hinglish: 'dopahar', ta: 'மதியம்' },
  evening: { en: 'evening', hi: 'शाम', hinglish: 'shaam', ta: 'மாலை' },
}

export const CHOICE_NAMES = {
  yes: { en: 'Yes', hi: 'हाँ', hinglish: 'Haan', ta: 'ஆம்' },
  no: { en: 'No', hi: 'नहीं', hinglish: 'Nahi', ta: 'இல்லை' },
  reattempt: { en: 'New day', hi: 'नया दिन', hinglish: 'Naya din', ta: 'வேறு நாள்' },
  address: { en: 'Change address', hi: 'पता बदलें', hinglish: 'Address badlein', ta: 'முகவரி மாற்றம்' },
  'pay online': { en: 'Pay online', hi: 'ऑनलाइन भुगतान', hinglish: 'Online pay', ta: 'ஆன்லைனில் செலுத்த' },
  return: { en: 'Cancel', hi: 'कैंसल', hinglish: 'Cancel', ta: 'ரத்து' },
}

export const ADDRESS_PART_NAMES = {
  line1: { en: 'house number and street', hi: 'मकान नंबर और गली', hinglish: 'ghar ka number aur gali', ta: 'வீட்டு எண் மற்றும் தெரு' },
  landmark: { en: 'a landmark nearby', hi: 'पास की कोई जानी-मानी जगह', hinglish: 'paas ka landmark', ta: 'அருகிலுள்ள அடையாளம்' },
  pincode: { en: '6 digit pincode', hi: '6 अंकों का पिनकोड', hinglish: '6 digit ka pincode', ta: '6 இலக்க பின்கோடு' },
}
