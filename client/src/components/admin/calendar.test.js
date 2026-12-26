import { describe, expect, it } from 'vitest'
import { addMonths, byInstallDate, monthGrid, monthLabel } from './calendar'

describe('calendar', () => {
  it('shows whole weeks around the month, Sunday first', () => {
    const days = monthGrid('2026-12') // Dec 1, 2026 is a Tuesday; Dec 31 a Thursday
    expect(days[0]).toBe('2026-11-29')
    expect(days.at(-1)).toBe('2027-01-02')
    expect(days).toHaveLength(35)
    expect(monthGrid('2026-02')).toHaveLength(28) // starts on a Sunday, ends on a Saturday: exactly 4 weeks
  })

  it('moves between months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(monthLabel('2027-01')).toBe('January 2027')
  })

  it('groups orders by installation day, leaving out canceled and unscheduled ones', () => {
    const days = byInstallDate([
      { id: 1, installDate: '2026-12-10', status: 'scheduled' },
      { id: 2, installDate: '2026-12-10', status: 'in_progress' },
      { id: 3, installDate: '2026-12-11', status: 'canceled' },
      { id: 4, installDate: null, status: 'unscheduled' },
    ])
    expect(Object.keys(days)).toEqual(['2026-12-10'])
    expect(days['2026-12-10'].map((o) => o.id)).toEqual([1, 2])
  })
})
