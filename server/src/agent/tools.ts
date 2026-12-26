const NO_ARGUMENTS = { type: 'object', properties: {} }

// What Gemini may ask for. plan.ts decides if it happens.
export const TOOLS = [
  {
    name: 'propose_visit',
    description: 'Put a day, a time of day, or both in the plan. Also use it to change them. Leave out what the customer did not say.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        slot: { type: 'string', enum: ['morning', 'afternoon', 'evening'] },
      },
    },
  },
  {
    name: 'propose_address',
    description: 'Start changing the address, or add the address parts from the newest message. Call it whenever the newest message has [ADDRESS ...].',
    parameters: NO_ARGUMENTS,
  },
  { name: 'propose_online_payment', description: 'The customer wants to pay online instead of cash.', parameters: NO_ARGUMENTS },
  { name: 'propose_cancel', description: 'The customer does not want the parcel any more, or never ordered it.', parameters: NO_ARGUMENTS },
  { name: 'drop_plan', description: 'The customer does not want the current plan and has no other one yet.', parameters: NO_ARGUMENTS },
  {
    name: 'confirm',
    description: 'Carry out the plan. Only when your last message showed the plan and the newest message clearly says yes to it.',
    parameters: NO_ARGUMENTS,
  },
  {
    name: 'call_desk',
    description: 'Ask a human colleague to join. When the customer asks for a person, or needs something the other tools cannot do.',
    parameters: NO_ARGUMENTS,
  },
]
