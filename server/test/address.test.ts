import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadAddressModel } from '../src/address-model.ts'
import { readAddress, readMessage } from '../src/address.ts'
import { hideAddress } from '../src/agent/privacy.ts'

const flat = { line1: 'Flat 302, Shanti Apartments, Sector 21', landmark: 'SBI ATM', pincode: '560038' }

test('reads the same address in four languages', () => {
  const address = 'Flat 302, Shanti Apartments, Sector 21, '
  assert.deepEqual(readAddress(`The address is wrong. It is ${address}near SBI ATM, pincode 560038`), flat)
  assert.deepEqual(readAddress(`Address galat hai. ${address}SBI ATM ke paas, pincode 560038`), flat)
  assert.deepEqual(readAddress(`पता गलत है। ${address}SBI ATM के पास, पिनकोड ५६००३८`), flat)
  assert.deepEqual(readAddress(`முகவரி தவறு. ${address}SBI ATM அருகில், பின்கோடு 560038`), flat)
})

test('keeps the complaint and the apology out of the address', () => {
  const message = 'the address is wrong , correct address is 45 Gandhi Road, near city mall, 560 038, sorry for inconvenience'
  assert.deepEqual(readAddress(message), { line1: '45 Gandhi Road', landmark: 'city mall', pincode: '560038' })
})

test('keeps the word that says which side of the landmark', () => {
  const message = 'address badal do, raj colony, makaan 12, shiv mandir ke peeche, 226010'
  assert.deepEqual(readAddress(message), {
    line1: 'raj colony, makaan 12',
    landmark: 'shiv mandir ke peeche',
    pincode: '226010',
  })
})

test('a five digit pincode is neither a pincode nor part of the street', () => {
  const { line1, pincode } = readAddress('B-17, Green Park Extension, landmark SBI ATM, 40002')
  assert.equal(line1, 'B-17, Green Park Extension')
  assert.equal(pincode, undefined)
})

test('finds a pincode right after another number', () => {
  assert.equal(readAddress('plot 5 sector 21 560038').pincode, '560038')
})

test('never takes a phone number for a pincode or a street', () => {
  const { line1, pincode } = readAddress('my number is 98765 43210, house 7, lake road')
  assert.equal(line1, 'house 7, lake road')
  assert.equal(pincode, undefined)
  assert.equal(readAddress('call 9876543210').pincode, undefined)
})

test('leaves out what it is not sure about', () => {
  assert.equal(readAddress('raj colony, 411021').line1, undefined)
  assert.equal(readAddress('not 560038, it is 560001').pincode, undefined)
})

test('a sentence with a number in it is not a house', () => {
  assert.equal(readAddress('actually no make it 28').line1, undefined)
  assert.equal(readAddress('302, Lake View').line1, '302, Lake View')
})

test('a temple counts as a landmark without the word "near"', () => {
  const { line1, landmark, pincode } = readAddress('334342 , ramdhanpur pipal mandir')
  assert.deepEqual({ line1, landmark, pincode }, { line1: undefined, landmark: 'ramdhanpur pipal mandir', pincode: '334342' })
  assert.equal(readAddress('12 Temple Road').line1, '12 Temple Road')
})

const findAddress = await loadAddressModel()
const read = async (text: string) => readMessage(text, await findAddress(text))
const hide = async (text: string) => hideAddress(text, await findAddress(text), '[ADDRESS]', 'Kavya Sharma')

test('the model reads addresses the way people type them', async () => {
  const { line1, landmark } = await read('ghar number 12 shiv nagar, badi masjid ke paas')
  assert.deepEqual({ line1, landmark }, { line1: 'ghar number 12 shiv nagar', landmark: 'badi masjid' })
  assert.deepEqual(await read('ramdhanpur pipal mandir'), { landmark: 'ramdhanpur pipal mandir', pincode: undefined })
})

test('hides the address and keeps the day', async () => {
  const hidden = await hide('kal shaam ko aana, flat 302 gandhi nagar, sbi atm ke paas')
  assert.match(hidden, /^kal shaam ko aana, \[ADDRESS\]/)
  assert.doesNotMatch(hidden, /302|gandhi|sbi/)
})

test('a day, a time or a hospital is not an address', async () => {
  const messages = ['actually no make it 28', 'நாளை மாலை வாருங்கள்', 'कल शाम 5 बजे के बाद', 'I am at the hospital, come tomorrow', 'order 12345 kab aayega']
  for (const message of messages) assert.equal(await hide(message), message)
})
