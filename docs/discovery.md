# Discovery note

For Ritu Malhotra (operations), Fatima (NDR desk) and Karan (TMS), Dellivery.
From the brief, the kick-off call, 2,000 failed deliveries and 300 sample chats.

## The problem

About 18% of cash-on-delivery parcels fail on the first try. A desk of 40 people calls those customers from a spreadsheet and reaches about 35% of them, usually after the courier has already sent the parcel back. Each return costs the brand ₹150 to ₹200, and brands are leaving over it.

So the desk is late, and it can't reach people. That is what I fix first.

## Who I build for

| Who | What they need |
|---|---|
| The customer | A short chat in their own language, that ends with a day they chose |
| Fatima's desk | One screen with every chat, and a way to step in |
| Ritu | How many parcels were saved, and what one costs |
| Karan | A client that keeps to 30 calls a minute and never books twice |
| The brand | Nobody promises money in its name |

## Today, and in the pilot

Today: delivery fails → spreadsheet → the desk calls → 65% aren't reached → the parcel goes back.

In the pilot: delivery fails → a chat within about five minutes → the customer picks a fix and says yes → the TMS has it. The desk gets the chats that need a person.

## What the data told me

| Why it failed | Of 2,000 | What usually saves it |
|---|---|---|
| Customer not reachable | 757 (38%) | A new day |
| Wrong address | 462 (23%) | House number, landmark, pincode, then a day |
| Asked for a later day | 270 (14%) | That day, if Dellivery delivers then |
| Refused | 266 (13%) | Often nothing. If they mean it, it goes back. |
| No cash ready | 245 (12%) | A payment link |

The TMS doesn't know the language of 613 customers (31%), so the agent starts in English and follows whatever they write.

## How I know it works

| Number | Today | After 4 weeks |
|---|---|---|
| RTO rate on pilot brands | 31% | under 24% |
| Re-attempts that end in a delivery | not known yet | over 70% |
| Median time to a fix | not known yet | under 2 hours |
| Customers contacted within 30 minutes | not known yet | nearly all |
| Cost per saved parcel | not known yet | under ₹10 |

One thing to be careful with. The TMS shows that a new visit is booked. It doesn't show if the parcel was handed over. So the console says "marked for redelivery" and not "rescued".

### In week 1 I would measure

1. How many people answer at all, per language and per reason.
2. How many booked visits really end in a delivery, compared with parcels the desk handles the old way. I'd keep a small group on the old way for that.
3. Wrong bookings. I'd read every chat where the customer or the courier complains, and 50 random ones.
4. How often the desk takes over, and why.

## In the pilot

A chat in English, Hindi, Hinglish and Tamil that ends in a new day, a new address, a payment link, a return or an opt-out, written back to the TMS. One reminder after 4 hours, and after 4 more the desk gets it. A desk console with filters, takeover, a timeline and the numbers.

## Not in the pilot

| Left out | Why |
|---|---|
| Real WhatsApp messages | Needs a business account and approved templates. The web chat has the same conversation behind it. |
| Voice calls | First I want to know how many people never read the chat |
| Settings per brand | All brands share the same rules for now: polite, no promises |

The old backlog gets no automatic messages either. 2,000 at once is a bad first day. The desk picks whom to start with.

## What can go wrong

| Risk | What I do about it |
|---|---|
| A parcel is booked twice | Every change has its own key, and a retry uses the same one, so the TMS does it once |
| The AI says something wrong | It can only suggest. Code decides what happens, and checks every reply before it goes out. |
| Someone gets promised money | Code blocks replies about refunds, discounts and free delivery and sends a fixed sentence instead |
| Private details reach an AI company | Names, phone numbers and addresses are taken out first. A small model on the project's own server finds the addresses. It isn't perfect. |
| Someone who said STOP gets a message | The phone number is blocked for all their parcels, for the agent and for the desk. The TMS is asked before a chat starts. |
| The TMS is down | The customer hears that it's noted, never "booked". It is finished when the TMS is back. |
| The free AI plan runs out | A second provider takes over, then the desk. A real rollout needs a paid plan. |
| Tamil or Hindi sounds odd | No native Tamil speaker has read the replies yet. That comes before the pilot. |

## What I need from Dellivery

1. The delivery result per parcel, from Karan. Without it, nobody can prove a rescue.
2. A decision from Legal on how long to keep phone numbers, addresses and chats.
3. Two people from Fatima's team to read chats with me in week 1.
