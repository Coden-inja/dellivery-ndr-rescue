import type { Slot } from './tms/types.ts'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const INDIA_OFFSET_MS = 5.5 * HOUR_MS
const MAX_DAYS_AHEAD = 3
const HOURS_COURIER_NEEDS = 2
const DAY_STARTS = 9
const DAY_ENDS = 20

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

// The TMS never says when a slot ends. These hours are our guess, on a 24 hour clock.
const SLOT_ENDS: { slot: Slot; hour: number }[] = [
  { slot: 'morning', hour: 12 },
  { slot: 'afternoon', hour: 17 },
  { slot: 'evening', hour: 21 },
]

export const DAY_WORDS = ['today', 'tomorrow', 'day after tomorrow', ...WEEKDAYS] as const
export type DayWord = (typeof DAY_WORDS)[number]

export type DayCheck = 'ok' | 'past' | 'sunday' | 'too far' | 'no slots left'

export function toDate(now: number, word: DayWord) {
  if (word === 'today') return dateAfter(now, 0)
  if (word === 'tomorrow') return dateAfter(now, 1)
  if (word === 'day after tomorrow') return dateAfter(now, 2)

  const today = weekdayOf(dateAfter(now, 0))
  const daysUntil = (WEEKDAYS.indexOf(word) - today + 7) % 7
  return dateAfter(now, daysUntil)
}

// "28 tarikh" is easy to match against a list, and hard to work out without one.
export function listNextWeek(now: number) {
  return [0, 1, 2, 3, 4, 5, 6].map(days => {
    const date = dateAfter(now, days)
    return `${WEEKDAYS[weekdayOf(date)]} ${date}`
  })
}

export function checkDay(now: number, date: string): DayCheck {
  if (date < dateAfter(now, 0)) return 'past'
  if (weekdayOf(date) === 0) return 'sunday'
  if (date > dateAfter(now, MAX_DAYS_AHEAD)) return 'too far'
  if (findOpenSlots(now, date).length === 0) return 'no slots left'
  return 'ok'
}

// The TMS happily books "today, morning" at 9 PM, so we have to say no ourselves.
export function findOpenSlots(now: number, date: string): Slot[] {
  const isToday = date === dateAfter(now, 0)
  const hour = indiaTime(now).getUTCHours()
  const open = SLOT_ENDS.filter(end => !isToday || hour < end.hour - HOURS_COURIER_NEEDS)
  return open.map(end => end.slot)
}

export function findOpenDays(now: number) {
  const days: string[] = []
  for (let ahead = 0; ahead <= MAX_DAYS_AHEAD; ahead++) {
    const date = dateAfter(now, ahead)
    if (checkDay(now, date) === 'ok') days.push(date)
  }
  return days
}

// Nobody wants a message about a parcel at 3 AM.
export function isDaytime(now: number) {
  const hour = indiaTime(now).getUTCHours()
  return hour >= DAY_STARTS && hour < DAY_ENDS
}

function dateAfter(now: number, days: number) {
  return indiaTime(now + days * DAY_MS).toISOString().slice(0, 10)
}

function weekdayOf(date: string) {
  return new Date(date).getUTCDay()
}

// Shifted by 5:30, so the UTC methods of this Date read as India time wherever the server runs.
function indiaTime(ms: number) {
  return new Date(ms + INDIA_OFFSET_MS)
}
