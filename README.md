# Dellivery NDR Rescue

<img src="web/public/at-the-door.webp" alt="Santa at the door with a parcel, checking his phone" width="700">

I have been the angry customer. "Tell me when can I expect it next, I have been waiting." You type that, and a bot sends you five buttons and none of them is your problem.

This is the chat I wanted instead. The courier couldn't deliver, so Dellivery writes to you first, in your language. You answer like a normal person, "kal shaam ko aa jao", and it's booked.

**Live:** https://ghar-pe-ho.vercel.app

More to read: [discovery note](docs/discovery.md), [architecture](ARCHITECTURE.md)

## What it does

Today 40 people call these customers from a spreadsheet and reach about 35% of them. Here, every new failed delivery gets a chat within about five minutes. The customer picks another day, fixes the address, pays online or cancels. After their yes, it goes into Dellivery's transport system (TMS), and a retry never books it twice. If someone gets stuck, or angry, the desk can step into the same chat.

My rule for the AI: it can propose, only code can approve. It reads "bade masjid ke samne wali gali" better than any regex I could write, so it does the talking. It never gets to book, cancel or promise anything by itself.

![System design: the pages, my server with the six steps of the agent, the database, Gemini and the TMS](docs/system-design.png)

## Try it

**Password for the desk:** `giveme1lac@#job`

1. Open the [live page](https://ghar-pe-ho.vercel.app) on a laptop and log in.
2. Pick a parcel that nobody has written to and press **Start chat**.
3. Press **Customer's page**. It opens in a new tab, and now you're both people.
4. Type as the customer. Some of these are things I have really sent to delivery companies:
   - `tell me when can i expect it next, i have been waiting`
   - `kal shaam ko aa jao`, then `haan`
   - `address galat hai, flat 302 gandhi nagar, sbi atm ke paas, 411021`
   - `i need a discount for wasting my time`
   - `aaj match kaun jeeta?`
5. Back on the desk, press **Take over** and answer as a person.
6. As the customer, type `STOP` and then anything else. Nobody answers any more.

**The test endpoints** are on https://ndr-rescue-api-6s65.onrender.com:

```
POST /api/eval/conversations               {"awb": "...", "tms_api_key": "..."}
POST /api/eval/conversations/{id}/messages {"text": "..."}
```

A STOP in one of these test chats only silences that chat, so one test can't spoil the next.

## Run it yourself

You need Node 22.18 or newer, a free Supabase project, and free keys for [Gemini](https://aistudio.google.com/apikey) and [Groq](https://console.groq.com/keys).

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in. Every line says where its value comes from.
3. Run `server/db/schema.sql` once in Supabase's SQL editor.
4. `npm run dev` starts the server on port 3000, `npm run dev:web` starts the pages.

| Command | What it does |
|---|---|
| `npm test` | Every test that needs no internet, in a few seconds |
| `npm run typecheck` | TypeScript for the server and the pages |
| `npm run test:live` | The same TMS checks against the real sandbox |
| `npm run test:db` | The database code, against your Supabase |
| `npm run chat -- ADDRESS_ISSUE hi` | Talk to the real AI in the terminal, with a fake TMS |
| `npm run eval -- 20` | Play 20 of the 300 sample chats with the real AI. Needs the pilot pack in `pilot-pack/`. |

## What works

| | Status |
|---|---|
| TMS client: retries, 30 calls a minute, pages, no double bookings | Done |
| Chat in English, Hindi, Hinglish and Tamil: day, address, online payment, cancel, one reminder | Done |
| Write-back and a timeline per parcel | Done |
| Desk console: live list, filters, takeover, numbers | Done, made for a laptop screen |
| Private details hidden, no promises about money, STOP | Done |
| The 300 sample chats, with cost | First full run: 273 of 300 right, ₹21.66 of AI in total, about 14 paise per parcel marked for redelivery. The mistakes it found are fixed. Then I wrote 30 messier chats, because the 300 are too polite: `npm run eval -- messy`. They broke things the 300 never did. |
| Settings per brand | Not built |
| Pincode check, replies in Hindi and Tamil letters | Done |

What I know isn't right yet is at the end of [ARCHITECTURE.md](ARCHITECTURE.md#known-gaps).

## How I used AI

Claude Code wrote most of the code, the tests and the first drafts of these documents. I decided what to build, read it, played the customer and sent a lot of it back. The [test plan](docs/test-plan.md) came before the app, and after its first TMS client arrived with classes and generics just to call one API, I gave it rules: plain functions, one job each, nothing unused, a test for every fixed bug.

In the product, Gemini 3.5 Flash-Lite talks to customers and gpt-oss-120b on Groq takes over when Gemini is busy. Names, phone numbers and addresses are taken out first. A small model that I trained on Google Colab finds the addresses, on my own server.

The worst thing the AI did: it told a customer "your parcel has been cancelled", and nothing was cancelled. Now code reads every reply before it goes out.

---

<h3 align="center">Thank you for reading.<br>I hope your next parcel finds you at home.</h3>

<img src="web/public/houses.webp" alt="" width="100%">
