import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadAddressModel } from '../src/address-model.ts'
import { findProblem, findWrongLanguage, showsPlan } from '../src/agent/check.ts'
import type { Draft } from '../src/agent/plan.ts'
import { hidePrivate, toContents } from '../src/agent/privacy.ts'
import type { StoredChat } from '../src/db.ts'

const now = Date.parse('2026-12-26T10:00:00+05:30') // a Saturday
const draft: Draft = { fix: 'visit', date: '2026-12-28', slot: 'evening' }
const chat = { draft, visit: null, outcome: null, codAmount: 1399, customerName: 'Kavya Sharma' } as StoredChat

const check = (reply: string, more: object = {}) => {
  const facts = { chat, customerText: 'ok', customerLanguage: undefined, now, hasDoneSomething: false, mustShowLink: false, mustShowPlan: false, ...more }
  return findProblem(reply, facts) ?? findWrongLanguage(reply, facts)
}

test('lets natural replies through', () => {
  const good = [
    'Sure, Monday the 28th then. Is evening okay?',
    'You pay ₹1,399 when it comes. Shall we come on Monday, 28 December, evening?',
    "It isn't booked yet. Shall I book Monday, 28 December, evening?",
    'Are you free on Tuesday, 29 December?',
    'Theek hai, 28 December ko shaam mein aa jayein?',
    'ठीक है, सोमवार, 28 दिसंबर की शाम को आएँ?',
    "I don't know if he will call before he comes, sorry.",
  ]
  for (const reply of good) assert.equal(check(reply), undefined, reply)
})

test('stops false facts and promises', () => {
  const bad = [
    'You get a refund for this.', 'Delivery will be free!', 'You pay ₹999 when it comes.', 'We come on Monday, 29 December.',
    'Your parcel is booked for Monday.', 'Ho gaya, 28 December ko aayenge.', 'He comes at 7 pm.', 'See you on the 3rd.',
    'Is [ADDRESS] right?', 'Hello [CUSTOMER]', '',
  ]
  for (const reply of bad) assert.ok(check(reply), reply)
  assert.ok(check('Sure, which day do you want? We can come.', { customerLanguage: 'ta' }))
  assert.ok(check('Kya hum ise cancel kar dein? Aap batao.', { customerLanguage: 'en' }))
  assert.equal(check('Kaun sa din theek hai?', { customerLanguage: 'hinglish' }), undefined)
  assert.ok(check('Pay online please.', { mustShowLink: true }))
})

test('a Tamil reply has no Malayalam letters in it', () => {
  const mixed = 'തീർച്ചയായും, ஆன்லைனில் പണം അടയ്ക്കാം.'
  assert.match(check(mixed, { customerLanguage: 'ta' })!, /Tamil/)
  assert.equal(check('நிச்சயமாக. எந்த நாள் வசதி? 🙂', { customerLanguage: 'ta' }), undefined)
})

test('cannot say yes to online payment without a plan for it', () => {
  const reply = 'हाँ, आप ऑनलाइन भुगतान कर सकते हैं। किस दिन आएँ?'
  const asked = { customerText: 'क्या मैं ऑनलाइन भुगतान कर सकता हूँ?' }
  assert.match(check(reply, { ...asked, chat: { ...chat, draft: null } })!, /propose_online_payment/)
  assert.equal(check(reply, { ...asked, chat: { ...chat, draft: { fix: 'prepaid' } } }), undefined)
  assert.equal(check(reply, { ...asked, chat: { ...chat, draft: null, outcome: 'booked' } }), undefined)
})

test('answers in the letters the customer typed in', () => {
  const inHindi = 'आप किस दिन पार्सल लेना चाहेंगे?'
  for (const customerText of ['kya hua?', 'mujhe batao', 'ohh sorry wednesday']) assert.match(check(inHindi, { customerText })!, /write Hinglish/)
  for (const customerText of ['411021', 'क्या हुआ?', '[ADDRESS with landmark, written in Hindi]']) assert.equal(check(inHindi, { customerText }), undefined)
})

test('may say booked once it is', () => {
  assert.equal(check('Your parcel is booked for Monday, 28 December.', { hasDoneSomething: true }), undefined)
})

test('never says cancelled before it is', () => {
  for (const reply of ['Your parcel has been cancelled.', 'Parcel cancel kar diya hai.', 'आपका पार्सल रद्द कर दिया गया है।']) {
    assert.ok(check(reply), reply)
    assert.equal(check(reply, { hasDoneSomething: true }), undefined, reply)
  }
  assert.equal(check('Shall we cancel your parcel and send it back?'), undefined)
})

test('a complete plan has to be in the message', () => {
  assert.ok(check('Which day would you like?', { mustShowPlan: true }))
  assert.equal(check('Shall we come on Monday, 28 December, evening?', { mustShowPlan: true }), undefined)
})

test('knows when a message really showed the plan', () => {
  assert.equal(showsPlan('Shall we come on Monday, 28 December, evening?', chat), true)
  assert.equal(showsPlan('28 December ko shaam mein theek hai?', chat), true)
  for (const text of ['Shall we come on Monday?', 'Is evening okay?', 'Monday, 28 December, evening.']) assert.equal(showsPlan(text, chat), false, text)
  assert.equal(showsPlan('Anything else?', { ...chat, draft: { fix: 'return' } }), false)
})

test('Gemini never sees a name, a phone or an address, also not in old messages', async () => {
  assert.equal(hidePrivate('I am Kavya, call +91 98765 43210 or a@b.in', 'Kavya Sharma'), 'I am [NAME], call [PHONE] or [EMAIL]')
  const old = [{ sender: 'agent', text: 'Hello Kavya' }, { sender: 'customer', text: 'ramdhanpur pipal mandir' }, { sender: 'desk', text: 'House: 12 Lake Road' }] as const
  const sent = JSON.stringify(await toContents([...old], 'Kavya Sharma', await loadAddressModel()))
  assert.doesNotMatch(sent, /Kavya|pipal|Lake/)
})
