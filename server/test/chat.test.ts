import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { loadAddressModel } from '../src/address-model.ts'
import { createAgent } from '../src/agent/agent.ts'
import { findChoices } from '../src/agent/choices.ts'
import { readLanguage, isPlainYes } from '../src/agent/language.ts'
import { pickFirstQuestion, writeQuestion } from '../src/agent/reply.ts'
import { SENTENCES } from '../src/agent/sentences.ts'
import type { ToolCall } from '../src/agent/plan.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from './fake-tms.ts'
import { remindSilentCustomers } from '../src/reminders.ts'
import { finishWrites } from '../src/unfinished.ts'
import { createFakeGemini, createTestClock } from './helpers.ts'
import { createMemoryDb } from './memory-db.ts'

// The clock starts on Monday 28 December 2026, 11:30 AM in India.
let clock: ReturnType<typeof createTestClock>
let tms: Awaited<ReturnType<typeof startFakeTms>>
let db: ReturnType<typeof createMemoryDb>
let gemini: ReturnType<typeof createFakeGemini>
let replies: string[] // what Gemini writes, when a test needs that

const findAddress = await loadAddressModel()
const visit = (args: object) => [{ name: 'propose_visit', args: { ...args } }]
const toolsFor: Record<string, ToolCall[]> = {
  'kal subah aa jao': visit({ date: '2026-12-29', slot: 'morning' }),
  'actually no make it 30': visit({ date: '2026-12-30' }),
  'come on 27': visit({ date: '2026-12-27' }),
  'yes please, tomorrow morning': [...visit({ date: '2026-12-29', slot: 'morning' }), { name: 'confirm', args: {} }],
  'book it now!': [{ name: 'confirm', args: {} }],
  'can i gpay instead': [{ name: 'propose_online_payment', args: {} }],
  'cancel it, i moved out of [NUMBER]': [{ name: 'propose_cancel', args: { message: "You don't want this parcel any more. Shall we cancel it?" } }],
  '[ADDRESS with house and street, landmark, pincode, written in English], come on 30 december evening': [
    { name: 'propose_address', args: {} },
    ...visit({ date: '2026-12-30', slot: 'evening' }),
  ],
  'Cancel it': [{ name: 'propose_cancel', args: {} }],
  'my address is wrong': [{ name: 'propose_address', args: {} }],
  '[ADDRESS with landmark, written in English]': [{ name: 'propose_address', args: {} }],
  'முகவரி தவறு. [ADDRESS with house and street, landmark, written in Tamil, in Tamil letters]': [{ name: 'propose_address', args: {} }],
  'மன்னிக்கவும், [ADDRESS with pincode, written in Tamil, in Tamil letters]': [{ name: 'propose_address', args: {} }],
  'let me talk to a person': [{ name: 'call_desk', args: {} }],
}

beforeEach(async () => {
  clock = createTestClock()
  tms = await startFakeTms({ now: clock.now })
  db = createMemoryDb(clock.now)
  replies = []
  gemini = createFakeGemini(toolsFor, replies)
})
afterEach(() => tms.stop())

async function openChat({ reason = 'CUSTOMER_NOT_REACHABLE', language = null as string | null, tmsKey = null as string | null } = {}) {
  const { awb } = tms.addNdr({ reason_code: reason, language })
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  const agent = createAgent({ db, findAddress, ask: gemini.ask, getTms: () => client, clock })
  const chat = await agent.startChat(awb, tmsKey)
  const finish = () => finishWrites({ db, getTms: () => client, clock })
  return { awb, finish, id: chat!.id, opening: chat!.messages[0]!, say: (text: string) => agent.handleMessage(chat!.id, text) }
}

test('books a new day from start to end', async () => {
  const chat = await openChat()
  assert.equal(await chat.say('kal subah aa jao'), 'Shall we come on Tuesday, 29 December, morning?')
  assert.equal(tms.countBookings(chat.awb), 0)
  assert.equal(await chat.say('Haan sahi hai'), 'Done, your parcel is booked for Tuesday, 29 December, morning.')
  assert.deepEqual(tms.getParcel(chat.awb).next_attempt, { date: '2026-12-29', slot: 'morning' })
})

test('asks about the payment before the day, so a yes means the payment', async () => {
  const chat = await openChat({ reason: 'COD_NOT_READY' })
  replies.push('Yes, you can pay online. Which day should we come?')
  assert.equal(await chat.say('can i gpay instead'), SENTENCES.confirmPrepaid.en)
  assert.match((await chat.say('yes'))!, /https:/)
})

test('"tmrw mrng" is not a place, but a village name is when we ask for the address', async () => {
  const visitChat = await openChat()
  await visitChat.say('nobody came!! send tmrw mrng')
  assert.match(JSON.stringify(gemini.questions.at(-1)!.contents.at(-1)), /tmrw mrng/)

  const addressChat = await openChat({ reason: 'ADDRESS_ISSUE' })
  await addressChat.say('Ramdhanpur village')
  assert.doesNotMatch(JSON.stringify(gemini.questions.at(-1)!.contents.at(-1)), /Ramdhanpur/)
})

test('a yes in their own words cancels, also when Gemini only says that it will', async () => {
  toolsFor['(Our system did not send this. Nothing is done yet. If they said yes to the plan, call confirm now. If not, answer them. Write the message again.)'] = [{ name: 'confirm', args: {} }]
  const chat = await openChat({ reason: 'CUSTOMER_REFUSED' })
  replies.push('Should we really cancel it?', 'Understood, shall we cancel it then?', 'We will not bring it again.')
  await chat.say('Cancel it')
  await chat.say('yes, send it back')
  assert.equal(tms.getParcel(chat.awb).status, 'RTO_CONFIRMED')
})

test('"yes cancel it" cancels a cancel plan, and never books a visit', async () => {
  const cancelChat = await openChat({ reason: 'CUSTOMER_REFUSED' })
  replies.push('Should we really cancel it?')
  await cancelChat.say('Cancel it')
  await cancelChat.say('yes cancel it')
  assert.equal(tms.getParcel(cancelChat.awb).status, 'RTO_CONFIRMED')

  const visitChat = await openChat()
  await visitChat.say('kal subah aa jao')
  await visitChat.say('yes cancel it')
  assert.equal(tms.countBookings(visitChat.awb), 0)
})

test('two quick yeses make one booking', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  await Promise.all([chat.say('haan'), chat.say('haan')])
  assert.equal(tms.countBookings(chat.awb), 1)
})

test('the TMS saves the booking but loses the answer: still one booking', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('lose-answer')
  assert.match((await chat.say('haan'))!, /is booked/)
  assert.equal(tms.countBookings(chat.awb), 1)
})

test('a second yes to the same visit, while the first has no answer, is still one booking', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push(...Array(6).fill('lose-answer'))
  assert.match((await chat.say('haan'))!, /noted/)
  await chat.say('kal subah aa jao')
  assert.match((await chat.say('haan'))!, /is booked|book hai/)
  await chat.finish()
  assert.equal(tms.countBookings(chat.awb), 1)
})

test('morning, evening, morning is three bookings, also when no answer comes', async () => {
  const chat = await openChat()
  for (const slot of ['morning', 'evening', 'morning']) {
    toolsFor[`come in the ${slot}`] = visit({ date: '2026-12-29', slot })
    await chat.say(`come in the ${slot}`)
    tms.trouble.push(...Array(6).fill('lose-answer'))
    await chat.say('haan')
  }
  assert.equal(tms.countBookings(chat.awb), 3)
  assert.equal(tms.getParcel(chat.awb).next_attempt.slot, 'morning')
})

test('never says booked while the TMS is down', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  assert.match((await chat.say('haan'))!, /have noted/)
  assert.equal(db.writes[0]!.state, 'pending')
  assert.equal(db.chats.get(chat.id)!.needsDesk, true)
})

test('finishes the booking when the TMS is back, and tells the customer', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  await chat.say('haan')
  await chat.finish()
  await chat.finish()
  assert.equal(tms.countBookings(chat.awb), 1)
  assert.match(db.messages.at(-1)!.text, /is booked for Tuesday/)
})

test('does not send a late booking for a slot that has passed', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  await chat.say('haan')
  await clock.sleep(24 * 3_600_000) // Tuesday, 11:30 AM
  await chat.finish()
  assert.equal(tms.countBookings(chat.awb), 0)
  assert.equal(db.writes[0]!.state, 'rejected')
})

test('fixes an address without showing it to the LLM', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE', language: 'ta' })
  assert.match(chat.opening, /^வணக்கம் Kavya/)
  await chat.say('முகவரி தவறு. Plot 9, Lane 4, Shivaji Colony, SBI ATM அருகில், பின்கோடு 60002')
  assert.match((await chat.say('மன்னிக்கவும், 600020'))!, /Plot 9, Lane 4, Shivaji Colony\nLandmark: SBI ATM\nPincode: 600020/)
  await chat.say('ஆம், சரி')
  const { line1, landmark, pincode } = tms.getParcel(chat.awb).address
  assert.deepEqual({ line1, landmark, pincode }, { line1: 'Plot 9, Lane 4, Shivaji Colony', landmark: 'SBI ATM', pincode: '600020' })
  assert.doesNotMatch(JSON.stringify(gemini.questions), /Shivaji|SBI|60002/)
})

test('says no to every pincode we do not serve, not only the first', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE' })
  const { hinglish, en } = SENTENCES.pincodeNotServed
  assert.equal(await chat.say('78 paint street near hanuman statue, 999999'), en)
  assert.equal(await chat.say('999999 hai'), hinglish)
  // The old street must not move to the new pincode.
  assert.match((await chat.say('600020'))!, /ghar ka number aur gali, paas ka landmark/)
  assert.match((await chat.say('Flat 12 lake view, near SBI ATM, 600020'))!, /Flat 12 lake view\nLandmark: SBI ATM\nPincode: 600020/)
})

test('a number in the address chat does not hide what else they want', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE' })
  assert.match((await chat.say('cancel it, i moved out of 560038'))!, /don't want this parcel/)
  await chat.say('No')

  const otpChat = await openChat({ reason: 'ADDRESS_ISSUE' })
  replies.push('We never ask for an OTP here, so please do not share it.')
  assert.equal(await otpChat.say('the courier asked me for otp 482913, is it a fraud?'), 'We never ask for an OTP here, so please do not share it.')
  assert.doesNotMatch(JSON.stringify(gemini.questions), /482913/)
})

test('an address with a day in the same message keeps both apart', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE' })
  assert.match((await chat.say('34 Bijli Gali, near Ram Mandir, 560038, come on 30 december evening'))!, /House: 34 Bijli Gali\nLandmark: Ram Mandir/)
  assert.equal(await chat.say('Yes'), 'Your new address is saved. Shall we come on Wednesday, 30 December, evening?')
  assert.equal(tms.getParcel(chat.awb).address.line1, '34 Bijli Gali')
})

test('takes nothing from a message with two pincodes', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE' })
  replies.push('Which pincode is right?')
  await chat.say('34 Bijli Gali, near Ram Mandir, not 560038, its 560001')
  assert.equal((await db.getChat(chat.id))!.draft, null)
})

test('tells the AI when we do not deliver to a pincode they ask about', async () => {
  const chat = await openChat()
  replies.push('Sorry, we do not deliver there. Which day should we come?')
  await chat.say('do you deliver to 999999?')
  assert.match(JSON.stringify(gemini.questions.at(-1)!.contents.at(-1)), /where we do not deliver/)
})

test('a booked visit stays when the address or the payment changes', async () => {
  const chat = await openChat()
  for (const text of ['Tuesday, 29 December', 'morning', 'Yes', 'my address is wrong', '34 Bijli Gali, near Ram Mandir, 560038']) await chat.say(text)
  assert.equal(await chat.say('Yes'), SENTENCES.addressSaved.en)
  await chat.say('can i gpay instead')
  assert.match((await chat.say('Yes'))!, /^You can pay online here: \S+$/)
  assert.deepEqual(tms.getParcel(chat.awb).next_attempt, { date: '2026-12-29', slot: 'morning' })
})

test('a customer with a booked visit gets day buttons too', async () => {
  const chat = await openChat()
  for (const text of ['Tuesday, 29 December', 'morning', 'Yes']) await chat.say(text)
  replies.push('Sure. We can also come on Wednesday, 30 December or Thursday, 31 December. Which day?')
  await chat.say('can i change the date')
  assert.equal(await chat.say('Wednesday, 30 December'), 'Shall we come on Wednesday, 30 December, morning?')
})

test('does not offer online payment for a parcel that is already paid', () => {
  const question = pickFirstQuestion('CUSTOMER_REFUSED', 0, clock.now())
  assert.equal(writeQuestion(question, 'en'), SENTENCES.askWhatToDoPaid.en)
})

test('keeps a good answer in the wrong language when the second try is wrong too', async () => {
  const chat = await openChat({ language: 'hi' })
  replies.push('Sure, when can we come?', 'Of course, which day is better for you?')
  assert.equal(await chat.say('nahi date badalna hai'), 'Of course, which day is better for you?')
})

test('a silent customer gets one reminder, then the desk takes it', async () => {
  const chat = await openChat()
  const remind = () => remindSilentCustomers({ db, clock })
  await remind()
  assert.equal(db.messages.length, 1) // too early

  await clock.sleep(4.5 * 3_600_000) // Monday, 4 PM
  await remind()
  await remind()
  assert.match(db.messages.at(-1)!.text, /still waiting for you\. Which day/)
  assert.equal(db.messages.length, 2)

  await clock.sleep(6 * 3_600_000) // 10 PM, everyone is asleep
  await remind()
  assert.equal(db.chats.get(chat.id)!.needsDesk, false)
  await clock.sleep(12 * 3_600_000)
  await remind()
  assert.equal(db.chats.get(chat.id)!.needsDesk, true)
  assert.equal(db.messages.length, 2)
})

test('cancels only after a yes', async () => {
  const chat = await openChat({ reason: 'CUSTOMER_REFUSED' })
  await chat.say('Cancel it')
  assert.equal(tms.getParcel(chat.awb).status, 'NDR')
  await chat.say('Yes, correct')
  assert.equal(tms.getParcel(chat.awb).status, 'RTO_CONFIRMED')
})

test('STOP: one goodbye, then silence, also for their next parcel', async () => {
  const chat = await openChat()
  assert.match((await chat.say('STOP'))!, /START/)
  assert.equal(await chat.say('hello?'), undefined)
  assert.equal(tms.getParcel(chat.awb).opted_out, true)

  const { awb } = tms.addNdr()
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  const agent = createAgent({ db, findAddress, ask: gemini.ask, getTms: () => client, clock })
  assert.equal(await agent.startChat(awb, null), undefined)
})

test('does not write to someone who opted out in the TMS', async () => {
  const { awb } = tms.addNdr()
  tms.getParcel(awb).opted_out = true
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  const agent = createAgent({ db, findAddress, ask: gemini.ask, getTms: () => client, clock })
  assert.equal(await agent.startChat(awb, null), undefined)
})

test('Gemini gets the chat as real turns, and its own words go out', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  replies.push('Sure, Wednesday the 30th then. Is morning still fine?')
  assert.equal(await chat.say('actually no make it 30'), 'Sure, Wednesday the 30th then. Is morning still fine?')
  const roles = gemini.questions.at(-1)!.contents.map(content => content.role)
  assert.deepEqual(roles, ['user', 'model', 'user', 'model', 'user', 'model', 'user'])
  assert.match(gemini.questions.at(-1)!.instructions, /date: 2026-12-30, slot: morning/)
})

test('an approved plan with a good message needs one Gemini call', async () => {
  const chat = await openChat()
  const message = 'Shall we come on Tuesday, 29 December, evening?'
  toolsFor['evening is better'] = visit({ date: '2026-12-29', slot: 'evening', message })
  assert.equal(await chat.say('evening is better'), message)
  assert.equal(gemini.questions.length, 1)
})

test('a new plan is always shown before a yes can count', async () => {
  const chat = await openChat()
  await chat.say('book it now!')
  assert.equal(tms.countBookings(chat.awb), 0)
  await chat.say('kal subah aa jao')
  replies.push('Okay, noted.') // hides the plan, so it must not go out
  assert.match((await chat.say('actually no make it 30'))!, /Wednesday, 30 December, morning\?/)
  await chat.say('yes')
  assert.deepEqual(tms.getParcel(chat.awb).next_attempt, { date: '2026-12-30', slot: 'morning' })
})

test('a yes still counts when Gemini proposes the same plan again', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  await chat.say('yes please, tomorrow morning')
  assert.equal(tms.countBookings(chat.awb), 1)
})

test('the buttons offer days again when Gemini does', async () => {
  const chat = await openChat()
  const listButtons = async () => findChoices((await db.getChat(chat.id))!, clock.now()).map(choice => choice.text)
  const days = ['Monday, 28 December', 'Tuesday, 29 December', 'Wednesday, 30 December', 'Thursday, 31 December']
  await chat.say('Wednesday, 30 December')
  assert.deepEqual(await listButtons(), ['morning', 'afternoon', 'evening'])

  replies.push('Sure. We can come on Tuesday, 29 December or Thursday, 31 December. Which day and time?')
  await chat.say('can i change date')
  assert.deepEqual(await listButtons(), days)

  await chat.say('Thursday, 31 December')
  await chat.say('morning')
  assert.deepEqual(await listButtons(), ['Yes', 'No'])
  replies.push('We can also come on Monday, 28 December and Tuesday, 29 December. Which one?')
  await chat.say('hmm what else is there')
  assert.deepEqual(await listButtons(), days)
  assert.equal(await chat.say('Monday, 28 December'), SENTENCES.askSlot.en.replace('[DAY]', 'Monday, 28 December').replace('[SLOTS]', 'afternoon / evening'))
})

test('a saved address stays when they start to change it and then only want a new day', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE' })
  await chat.say('34 Bijli Gali, near Ram Mandir, 560038')
  await chat.say('Yes')
  const saved = structuredClone(tms.getParcel(chat.awb).address)
  await chat.say('Tuesday, 29 December')
  await chat.say('morning')
  await chat.say('No')
  await chat.say('Change address')
  assert.equal(await chat.say('actually no make it 30'), 'What time suits you on Wednesday, 30 December: morning / afternoon / evening?')
  assert.equal(saved.pincode, '560038')
  assert.deepEqual(tms.getParcel(chat.awb).address, saved)
})

test('a refused day goes back to Gemini with the reason', async () => {
  const chat = await openChat()
  await chat.say('come on 27')
  const answer = gemini.questions[1]!.contents.at(-1)!.parts[0]!.functionResponse!.response
  assert.match(JSON.stringify(answer), /"ok":false.*past.*2026-12-28/)
})

test('a customer can ask for a person', async () => {
  const chat = await openChat()
  replies.push('Sure, a colleague will write to you here.')
  await chat.say('let me talk to a person')
  assert.equal(db.chats.get(chat.id)!.needsDesk, true)
})

test('reads a bare temple name when we asked for a landmark, and keeps it from the LLM', async () => {
  const chat = await openChat()
  await chat.say('my address is wrong')
  await chat.say('ramdhanpur pipal mandir')
  assert.equal(db.chats.get(chat.id)!.draft!.address!.landmark, 'ramdhanpur pipal mandir')
  assert.doesNotMatch(JSON.stringify(gemini.questions), /pipal/)
})

test('STOP is silent even when the TMS is down', async () => {
  const chat = await openChat()
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  await chat.say('STOP')
  assert.equal(await chat.say('kal subah aa jao'), undefined)
})

test('says goodbye in the language of the STOP', async () => {
  const chat = await openChat()
  assert.equal(await chat.say('Band karo ye messages'), SENTENCES.stopped.hinglish)
})

test('START brings them back', async () => {
  const chat = await openChat()
  await chat.say('STOP')
  assert.match((await chat.say('start'))!, /Welcome back/)
  assert.ok(await chat.say('kal subah aa jao'))
})

test('goes to the desk when the LLM cannot be reached', async () => {
  const chat = await openChat()
  assert.match((await chat.say('something nobody taught us'))!, /our team/)
  assert.equal(db.chats.get(chat.id)!.needsDesk, true)
})

test('a plain yes needs no AI', () => {
  for (const text of ['Yes, correct', 'Haan sahi hai', 'हाँ, सही है', 'ஆம், சரி', 'haan', 'ok', 'yes please', 'yes correct', 'haan kardo', 'ha bhai pakka', 'हाँ कर दो', 'aama sari']) assert.equal(isPlainYes(text), true, text)
  for (const text of ['haan par shaam ko', 'haan, aaj match kaun jeeta?', 'yes no', 'no', '?', 'is it ok', 'ok?', 'yes cancel it', 'please', 'theek nahi hai']) assert.equal(isPlainYes(text), false, text)
})

test('keeps the language of the chat when a message gives no clue', () => {
  assert.equal(readLanguage('411021'), undefined)
  assert.equal(readLanguage('Sorry, 411021 hai'), 'hinglish')
  assert.equal(readLanguage('I never ordered this. Cancel it.'), 'en')
})
