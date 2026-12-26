# Build log

Problems we hit, what we tried, and what we chose. Newest at the bottom.

## 1. Reading an address without showing it to the AI

Status: direction agreed, not built yet

The brief wants the agent to collect a corrected address from chat. It also says no customer addresses in third-party AI logs. So the one message that most needs understanding is the one we can't send to the LLM.

**First we thought of regex.** It's free, and nothing leaves our server. On the 55 address chats in the pack it got 49. All six misses were Tamil: the code that drops the opening sentence ("the address is wrong.") expected a letter before the full stop, and Tamil words can end in a vowel sign, which Python doesn't count as a letter. After a small fix it got 55 of 55.

**Then we stopped trusting that score.** The 55 messages come from only 6 sentence patterns, all with neat commas. We made up 8 messier ones and it got 1. Then we typed two the way we'd really send them. "the address is wrong , correct address is 45 Gandhi Road..., sorry for inconvenience" was saved with the complaint and the apology inside the address. "address badal do, raj colony..." kept "address badal do" as part of the street.

So regex finds pincodes well, and landmarks when there's a word like "near" or "ke paas". It is bad at knowing where the address starts and ends.

**Next idea: use the conversation.** If we ask "what's the landmark?", the whole reply is the landmark. Much less to parse.

That raised a fair question: how do we know a part is missing, or sitting in the wrong field? Each field gets its own test:

- Pincode: 6 digits, and the TMS says we deliver there.
- Landmark: filled only when a clue word points to it. No clue, no guess, we ask.
- House and street: needs a number or a word like flat, house, plot or makaan, and must not contain leftovers like "wrong", "sorry" or "badal do".

If a field fails its test, we ask for that field only. Then we read the address back with labels (House, Landmark, Pincode), so a value in the wrong place is easy for the customer to see. Nothing is saved without their yes. After two failed tries the chat goes to the desk.

**Then: can a small model of our own spot the address?** Running it in the browser doesn't work for us: the graders' tests talk straight to our server, and real WhatsApp wouldn't run our code either. The ready-made models we found for the server were either [mostly English](https://huggingface.co/knowledgator/gliner-pii-edge-v1.0) or [139 MB](https://huggingface.co/onnx-community/nym-pii-multilingual-ONNX) with no proof on Hindi or Tamil addresses.

So we made the question smaller. Not "find every part of the address", just "is there an address in this message, yes or no?" A tiny classifier trained on the pack takes about 50 KB. We tried it on 12 new addresses and 14 ordinary messages it had never seen:

| | Addresses caught | False alarms |
|---|---|---|
| Classifier | 9 of 12 | 0 of 14 |
| Keyword rules | 10 of 12 | 2 of 14 |
| Both together | 11 of 12 | 2 of 14 |

They miss different things, so together they do better. The one that got past both was "Verma ji ka ghar, purani tanki ke peeche, Kankarbagh". The conversation covers that case: if we have just asked for the address, we treat the reply as one, whatever it looks like. It's a small test and we wrote the messages ourselves, so we'll repeat it with more.

Names are easier. The NDR already tells us the customer's name, so we look for that name and hide it.

**The address form: yes, no, then yes again.** We dropped it as too complex, then came back with a better version: search for your area on a map or use your current location, then type the house number and landmark. The search saves typing, but it can't know the flat number, and "current location" is wrong if the customer is at the office. So those fields stay. [Nominatim](https://operations.osmfoundation.org/policies/nominatim/), the free OpenStreetMap search, bans autocomplete. [Ola Maps](https://maps.olakrutrim.com/pricing) lists 100,000 free calls a month per API, so we try that first. We send it only the area text, never the name, phone or house number.

Text comes first and the form second, because the automated tests can only send text.

We are not chasing 100%. We are making sure a bad read gets noticed before the courier leaves.

## 2. Free text or buttons

Status: decided

Buttons are quick but box people in. Free text is natural but harder to read. We take both. Free text always works. Buttons sit next to the common answers and the final yes, purely for convenience, and typing "haan" does the same thing as tapping Yes.

We don't open with "which of these five problems did you have?", because the NDR already tells us the courier's reason. We start from that, and the customer can still correct us.

## 3. What STOP covers

Status: decided

After STOP we call the TMS opt-out and never message that person again. The NDR has no customer id, so we remember the phone number. That way their other parcels stay quiet too.

At first we only thought about the agent. Then we noticed the desk can take over a chat and type, and that is also a message from Dellivery. So STOP blocks our console too.

There was no client to ask about phone calls, so we made the call ourselves: the case shows up on the desk's screen marked "customer said STOP", and what they do outside our product is up to them.

## 4. The STOP list met the test data

Status: decided

We had just decided to remember STOP by phone number. Then we created test NDRs in the sandbox, and every one came back with the same phone number. If a tester says STOP in one chat and then starts another, a phone-only list would keep us silent in the second one and we'd fail a test for following our own rule.

The main feed is fine: 2,000 NDRs, 2,000 different numbers.

We thought about blocking only the one order, since people order again. But the client's words are "we never message them again", and "them" is a person, not a parcel. So STOP covers every order on that phone number, and the customer can type START to come back, like in a Telegram bot. It has to be their choice, not ours.

Only the test endpoints block by parcel, because of the shared number. We say so in the README.

## 5. What counts as rescued

Status: decided

Our first answer was "when it is delivered". A yes in chat is a promise, and the parcel can still fail again.

Then we checked the sandbox. We never saw a delivered status, so that number could sit at zero for the whole demo.

That made us look at the API again. It only covers the stretch from a failed delivery to a new attempt or a return. What happens at the door may not be ours to see.

So the main number is "Marked for redelivery": the customer agreed and the TMS has the new date. If a delivered status ever turns up, we add it as a second number. We won't call the first one "delivered", because it isn't.

## 6. Testing against a TMS that allows 30 calls a minute

Status: built

One run of the 300 sample chats would take more than half an hour on the sandbox. Worse, the bug that matters most, a booking that is saved but whose answer gets lost, never happened once while we were poking at it. You can't fix what you can't make happen.

So we built our own small copy of the TMS. It follows the rules we saw in the real one, has no speed limit unless we ask for it, and can lose an answer on command. The risk is a copy that behaves differently from the original, so a few tests always run on the real sandbox too.

## 7. Who writes the replies

Status: decided, not built yet

The safest agent never lets the LLM talk to the customer: we write every reply ourselves and code picks one. That was the first plan. It can't promise a discount, but it also answers someone who has been waiting for three days in the same flat voice as everyone else.

So the LLM writes, inside a fence. Our code decides what the reply is for ("confirm Monday morning") and hands over only the facts it may use. The LLM puts that in the customer's language and tone. Before it goes out, code checks it: right date and slot, right language, no money promises, and no "it's booked" unless the TMS said so. A bad draft gets one more try, then a plain reply we wrote ourselves.

Addresses stay out of it. The LLM writes `[ADDRESS]` and our server fills in the real one.

It costs a second LLM call for most messages, so we'll have to watch the free limits.

## 8. A "haan" that arrives late

Status: built

We ask "This evening, sahi hai?" at 10 AM. The customer answers "haan" at 7:30 PM. The answer is fine, but the evening isn't: a courier can't get there any more. The TMS won't save us here. It let us book "today, morning" at 9:40 at night.

The first idea was a timer: after 24 hours, the same window WhatsApp uses, an old question no longer counts and we ask again. That catches the customer who comes back two days later. It misses the one above, who was only nine hours late. And 23 hours and 59 minutes would still pass.

So the timer isn't the real check. Every "haan" is checked against the clock at the moment it arrives: is that day still allowed, and is there time left in that slot? We close a slot two hours before it ends, so the courier has a chance. If the plan no longer works, nothing is booked and we offer what is still open. The 24 hours stays as a second limit, for a plan that is still possible but that the customer has probably forgotten.

"Kal" has the same trap. We turn it into a date when the customer says it. If we kept the word and read it again at the "haan", tomorrow could have moved by a day.

## 9. Which Gemini model to call

Status: built

Google retires models every few months, and this app has to stay up without anyone watching it. A model name written in the code will stop working one day.

So first we asked Google for its list of models and took the newest. Two surprises. The list still had the 2.5 models, but Google refused them for our key. And the three newest full models hadn't answered after 20 seconds, while the "flash-lite" ones took about 2. Being on the list doesn't mean it works, and newest doesn't mean best for a chat.

Asking for the list also added a slow call in front of the first message. On a bad connection that call timed out, and the customer's message was never even sent.

Now we stay on one model that works, and look at the list only when Google refuses it. The next question was where to remember the switch. In memory it's gone after a restart. The server can't change its own env settings, and Render's free plan wipes files. So it's one row in the database.

One more trap: Google also refuses us when we hit the free limit, and that passes. If we saved the switch then, one busy minute would leave us on an older model for good. So "busy" uses another model for that message only, and only "gone" (a 404) changes what we saved.

## 10. Finishing a booking we never got an answer for

Status: built

Sometimes the TMS stays down through all six tries. The customer has said yes, and we can't tell if the booking was saved. So we say "we have noted this", keep the booking as pending in our database, and a job looks for pending ones every minute. It resends them with the key they already had, so one that did arrive isn't booked twice.

That looked finished until we played it through with a customer who changes their mind. Monday morning is pending. They move to Monday evening, and that one goes through. A minute later the job finds the old morning booking and sends it. If the TMS never got it the first time, the parcel is back on the morning, and nobody asked for that.

The key can't help here, because these really are two different bookings. So the job only sends the newest plan of a chat. It also checks the clock first, for the same reason as in number 8: a booking for this morning is useless in the evening, and the TMS would accept it.

## 11. "Actually no make it 28" became a house

Status: built

The first real chat on the live site went wrong in four messages. The customer picked Tuesday, then wrote "actually no make it 28". We answered by asking for a landmark and a pincode. They asked "is date confirmed? you never asked time" and got the landmark question again.

The first fix was a list of small rules: how to read a date number, what a house looks like, that "mandir" is a landmark. It fixed that chat and would have broken on the next one. The real problem was the design. We gave the AI one lonely message without the conversation, let it pick a label, and then let it reword a sentence we had already chosen. It could understand a question like "how much do I pay?" and still had no way to answer it.

So we looked at how others build this (OpenAI's airline demo, the agent in Sierra's tau2-bench) and turned it around. Gemini now gets the whole chat as real turns, the rules, the open days and the parcel. It writes its own replies and calls tools like `propose_visit`. Our code approves each call: is the day open, is the plan complete, did our last message really show it. Only a yes to a plan the customer has seen reaches the TMS. Before a reply goes out, code checks it for wrong dates, wrong prices, promises about money, and "booked" when nothing is. If something is wrong, Gemini hears why and gets one more try.

Two things we only found by playing real chats. When the customer said "ok do it", Gemini sometimes proposed the same plan again. We counted that as a new plan that nobody had seen, and booked nothing. And it liked to promise that the courier will call first, which nobody knows.

A tap on a button skips the AI. We made the button, so we know what it means, and the answer is instant.

The same evening showed that the TMS had two parcels marked as opted out, and we would still have written to them. We only checked our own STOP list. Now we ask the TMS too before the first message.

## 12. The model that learned our word list by heart

Status: trained, going into the server next

We hide addresses before anything goes to Gemini, so our own server has to spot them. Our word lists miss a lot of them. So we took a small ready model (17M, Apache licence) and trained it to mark house, landmark and pincode. Claude wrote the training messages. Two test files stay out of training: 851 messages filled in by a script, and 66 typed one by one.

After four rounds the training looked perfect, with an error of almost zero. The test did not. It noticed all 35 typed addresses (the word lists find 27), but it also saw an address in 12 of 31 messages that had none. The word lists do that twice. "I am at the hospital, come tomorrow" became a landmark.

The reason was our cases, not the number of rounds. Each language had about 12 streets and 12 landmarks, repeated thousands of times. The model memorized them and fell over the first "neela gate" it met. Now names are put together from parts, one in three is pure nonsense, and there are many more messages where someone is only at a hospital or a temple.

Reading the mistakes one by one also showed a bug of ours. In "ghar no 12" the model sees a lone space before the 12, and we had marked that space as "not an address". So it learned to cut house numbers in two.

That helped a lot: false alarms went from 12 to 5 of 31. Then we tried it on the customer messages of the pilot pack and it called "tomorrow evening" in Tamil a house. Hiding that would hide the day from Gemini. We had hardly any messages with a day, none that were angry, and none that said two things at once. After a third training with those, it finds 34 of 35 typed addresses (the word lists 27) with 0 false alarms (the word lists 2). On the pilot pack it still marks one harmless word in 2 of 83 messages.

We thought about one model per language and kept one for all four. People mix languages in a single message, and four models don't fit in 512 MB.

Every training is scored on the same two files, and all scores are in `ml/results.jsonl`. To be honest about them: we read the mistakes before writing new cases, so real life will be a bit worse than the test.

## 13. "Your parcel has been cancelled." It wasn't.

Status: built

We wrote a script that plays the 300 sample chats against the real agent with a fake TMS, and compares what the TMS got with what it should have got. The first five chats already found two bugs that 96 tests had missed.

A customer said they never ordered the parcel. Our agent answered "please reply with yes to confirm", they said yes, and we said "Your parcel has been cancelled." The TMS never heard about it. Our code only counts a yes when the last message really showed the plan as a question, and that one had no question. So it refused the yes, which is right, and then let Gemini claim the opposite. We checked for a false "booked", but nobody had thought of a false "cancelled".

The other one was quieter. A customer sent a full new address, and we asked for a day without showing the address back. Their "yes, correct" was then a yes to nothing.

Now a new, complete plan always has to be in the message, or the message doesn't go out. And because Gemini can't see addresses, our code shows the address itself.

The replies also showed an English customer getting an answer in Hinglish. We hide the whole address message, so Gemini had to guess the language. Now we tell it, and the check before sending compares the two languages.
