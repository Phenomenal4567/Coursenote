export const AGENDA_CATEGORIES = [
  'Lecture announcement',
  'Examination timetable',
  'Assignment reminder',
  'Practical schedule',
  'Academic deadline',
  'Timetable change',
  'School event',
  'Emergency announcement',
  'General information',
] as const

export type AgendaCategory = (typeof AGENDA_CATEGORIES)[number]

export const NOTICE_PRIORITIES = ['low', 'normal', 'important', 'urgent'] as const
export type NoticePriority = (typeof NOTICE_PRIORITIES)[number]

export const noticeTypes = [
  'General announcement',
  'Emergency alert',
  'Examination reminder',
  'Assignment reminder',
  'New course materials',
  'Platform update',
  'Advertisement campaign',
  'Student engagement',
  'Custom notification',
] as const

export type NoticeType = (typeof noticeTypes)[number]
