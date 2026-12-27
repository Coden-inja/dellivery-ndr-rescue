# Architecture

## The idea

The AI proposes, the code approves.

Customers write "actually no make it 28" and "bade masjid ke samne wali gali me". Rules can't keep up with that, and an AI can. But an AI can also say "cancelled" when nothing was. So the AI understands and writes, and plain code decides everything that ends up in the TMS.

![System design: the pages, my server with the six steps of the agent, the database, Gemini and the TMS](docs/system-design.png)

## One message, step by step

1. The message waits for its turn. Two quick "haan"s must not both see the same plan.
2. STOP is checked first, by code. It works when every AI is down.
3. The message is saved, so the desk sees it even if the rest fails.
4. A tapped button or a plain "yes" under a plan skips the AI. The button came from my code, so its meaning is known.
5. My small model marks the address. Code cuts it out, with names and phone numbers. If the message is only an address with a pincode, code answers it. If there is more in it, like "cancel it" or "come on the 30th", the AI reads the rest. Code still checks the pincode, because the AI once accepted one Dellivery doesn't serve, and I only found out at the last yes.
6. Gemini gets the rules, the parcel, the open days and the chat so far. It answers with text or calls a tool, like `propose_visit`.
7. `plan.ts` approves or refuses the call. A refusal goes back with the reason, so Gemini can offer something else.
8. `check.ts` reads the reply before it goes out. Wrong date, wrong price, a promise about money, "booked" when nothing is, or a finished plan that isn't shown: Gemini gets one more try, and after that a fixed sentence goes out. The wrong language gets one more try too, but then the answer goes out anyway. A good answer in the wrong language still beats no answer.
9. Only a yes to a complete plan that the last message showed becomes a write to the TMS.

| Question | Who decides |
|---|---|
| What does the customer mean? | AI |
| How should the reply sound? | AI, then checked by code |
| Is this day possible? | Code |
| Did they really say yes to this plan? | AI or a plain "yes" suggests it. Code checks that the plan was complete, shown, and less than a day old. |
| What goes to the TMS? | Code |
| Did they say STOP? | Code |

## Never booking twice

The TMS sometimes saves a booking and loses the answer. Then nobody can know if it worked.

- Each change gets a random key and is saved in `writes` before it is sent.
- A retry sends the same key, and the TMS does it once.
- After six tries the agent tells the customer it's noted, and flags the chat for the desk. A job tries again every minute, also after a restart, with the same key.
- If the customer says yes to the same visit again before the TMS answered, the old key is used again.
- That job only sends the newest plan of a chat, and only if its day hasn't passed.

The key is random because a key made from the date and slot breaks for someone who goes morning, evening, morning. The parcel's AWB is in the key because the TMS remembers keys per account and not per parcel. The client also checks that the answer is about the right parcel.

## Living with 30 calls a minute

Each TMS key has its own limit. Background work stops at 20 calls, so a customer in a chat always has some left. Each has its own queue, so a long sync never blocks a chat. A 429 pauses both for as long as the TMS asks.

The server polls and doesn't use the webhook. Karan said in the kick-off call that it drops events, so polling is needed anyway.

## Data

| Table | What it holds |
|---|---|
| `ndrs` | A failed delivery, copied from the TMS |
| `chats` | One per failed delivery: the open plan, who is answering (agent or desk), the outcome |
| `messages` | Everything anyone said |
| `writes` | Every change for the TMS, with its key: pending, done or rejected |
| `stopped_phones` | People who must never get a message again |
| `settings` | What the server learns while it runs, like which AI model still works |

The timeline in the console is the TMS's own timeline, plus the chat and the changes that were sent. The schema is in [server/db/schema.sql](server/db/schema.sql).

## Private details

- Names, phone numbers, emails and addresses are replaced before anything goes to Gemini or Groq. For an address, the AI only hears which parts are known. When it wants to show the address, it writes `[ADDRESS]` and my code fills it in.
- Addresses are found by a 17M model that I trained further on 11,348 messages. It runs on my own server and takes about 6 ms on my laptop. The training and all its scores are in [ml/](ml/).
- Logs have one line per message with the steps and the time. Never the text.
- The desk needs a password. The customer's link has a random id that can't be guessed.

## Trade-offs

| I chose | I gave up |
|---|---|
| A web chat that looks like WhatsApp | Real WhatsApp, which needs business approval |
| One server process, with the turn order in memory | Running two servers at once. That would need a lock in the database. |
| Asking for a yes before every change | One message less |
| My own model for addresses | About 145 MB of the server's 512 MB, and a 67 MB file in the repo |
| Free plans for AI and hosting | Guaranteed speed. A paid plan is the first thing to change for a real rollout. |
| The console asks for news every few seconds | A little freshness, for much less code |
| One password for the whole desk | Knowing which person did what |
| "Marked for redelivery" as the main number | A nicer word. The TMS doesn't say if the parcel arrived. |

## Known gaps

- Nothing goes to the customer's phone yet. The first message waits on the chat page, and the desk has to open or share the link. A real rollout would send the link by SMS or WhatsApp, and the TMS already gives us the number.
- An address without a number or a word like "nagar" or "ke paas", written when nobody asked for one, can reach the AI. My model used to hide "tmrw mrng" as a place, so outside address questions it now needs that second sign.
- "kya hua?" can still get an English answer. The code only checks the letters, the AI picks the language.
- If the AI asks "which day?" again without naming the days, the buttons can still show times.
- If a customer sends half of a new address and then says "same address, only another day", the agent can keep asking for the other half.
- A house without a number, like "Krishna Bhawan, MG Road", is not accepted. An address without a landmark can be read wrong.
- My model can take a day word right after the address, like "411021, parso subah", for a part of the house line. The customer sees it before saying yes.
- "No" to a plan drops all of it, so the customer starts from the menu again.
- If the new pincode is in another city, the TMS still gets the old city name.
- TMS keys sent to the test endpoints are stored in the database as they are. In a real system they'd be encrypted.
- Nothing deletes old chats yet. Legal has to say when.
- There are no alerts. First I'd want one for AI failures, slow replies, and how many chats go to the desk.
