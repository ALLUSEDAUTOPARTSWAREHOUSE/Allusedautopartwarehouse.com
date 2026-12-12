// Display options shared by the CRM server and screen. No runtime dependencies, so the client bundle stays small.
export const CRM_CALL_DISPOSITIONS = {
  answered: 'Answered', voicemail: 'Left voicemail', no_answer: 'No answer', callback: 'Callback requested',
  interested: 'Interested', quote: 'Quote requested', not_interested: 'Not interested', wrong_number: 'Wrong number', closed: 'Closed',
} as const
export type CrmCallDisposition = keyof typeof CRM_CALL_DISPOSITIONS
export const CRM_SCHEDULE_LABELS = {
  m15: 'In 15 minutes', m30: 'In 30 minutes', m60: 'In 1 hour', m120: 'In 2 hours', tomorrow: 'Tomorrow at 10:00', custom: 'Choose a date and time',
} as const
export const CRM_TASK_HISTORY_LABELS = {
  created: 'Follow-up created', updated: 'Follow-up edited', snoozed: 'Follow-up snoozed', rescheduled: 'Follow-up rescheduled',
  completed: 'Follow-up completed', cancelled: 'Follow-up cancelled', reopened: 'Follow-up reopened',
} as const
