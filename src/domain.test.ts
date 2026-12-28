import { describe, expect, it } from 'vitest'
import {
  defaults,
  durationText,
  earnings,
  effectivePaidDaysInMonth,
  paydayInfo,
  validateConfig,
  weekEarnings,
} from './domain'
import { countWorkdaysInMonth, isEffectiveWorkday } from './holidays'
import { calculateChinaAfterTax } from './tax'
import { newTimer, pauseTimer, remainingMs, restoreTimer, startTimer } from './timer'

const date = (time: string) => new Date(`2026-11-04T${time}:00`)
const config = { ...defaults, salaryCalcMode: 'manual' as const, monthlySalary: 17400 }

describe('absolute-time wage calculation', () => {
  it('calculates daily and hourly wages from paid hours', () => {
    const result = earnings(config, date('10:00'))
    expect(result.daily).toBe(800)
    expect(result.hourly).toBe(100)
    expect(result.amount).toBe(100)
  })
  it('clamps before and after work', () => {
    expect(earnings(config, date('08:59')).amount).toBe(0)
    expect(earnings(config, date('18:00')).amount).toBe(800)
    expect(earnings(config, date('23:59')).amount).toBe(800)
    expect(earnings(config, date('18:00')).status).toBe('已下班')
  })
  it('freezes during lunch and resumes exactly at lunch end', () => {
    expect(earnings(config, date('12:00')).amount).toBe(300)
    expect(earnings(config, date('12:59')).amount).toBe(300)
    expect(earnings(config, date('12:59')).status).toBe('午休中')
    expect(earnings(config, date('13:00')).status).toBe('计薪中')
    expect(earnings(config, date('14:00')).amount).toBe(400)
  })
  it('uses wall time after sleep and does not accumulate interval drift', () => {
    earnings(config, date('09:01'))
    expect(earnings(config, date('17:00')).amount).toBe(700)
  })
  it('does not count a rest day, supports custom workdays', () => {
    const saturday = new Date('2026-11-07T18:00:00')
    expect(earnings(config, saturday).amount).toBe(0)
    expect(earnings(config, saturday).status).toBe('休息日')
    expect(earnings({ ...config, workdays: [6] }, saturday).amount).toBe(800)
  })
  it('counts lunch when unpaid lunch is disabled', () => {
    const result = earnings({ ...config, lunchEnabled: false }, date('12:30'))
    expect(result.duration).toBe(9 * 3600000)
    expect(result.amount).toBeCloseTo((800 * 3.5) / 9)
    expect(result.status).toBe('计薪中')
  })
  it('starts each new workday from zero', () => {
    expect(earnings(config, new Date('2026-11-05T00:00:00')).amount).toBe(0)
  })
})

describe('automatic monthly calendar calculation', () => {
  it('automatically counts actual workdays per month without manual day entry', () => {
    expect(countWorkdaysInMonth(2026, 11, [1, 2, 3, 4, 5], true)).toBe(23)
    const decConfig = {
      ...defaults,
      monthlySalary: 23000,
      salaryCalcMode: 'auto_workdays' as const,
    }
    const snap = earnings(decConfig, new Date('2026-12-28T18:00:00'))
    expect(snap.paidDaysThisMonth).toBe(23)
    expect(snap.daily).toBeCloseTo(1000)
    expect(snap.amount).toBeCloseTo(1000)
  })
  it('respects China statutory holidays and make-up workdays when enabled', () => {
    expect(isEffectiveWorkday(new Date('2026-10-01T10:00:00'), [1, 2, 3, 4, 5], true)).toBe(false)
    expect(isEffectiveWorkday(new Date('2026-10-10T10:00:00'), [1, 2, 3, 4, 5], true)).toBe(true)
    expect(isEffectiveWorkday(new Date('2026-10-10T10:00:00'), [1, 2, 3, 4, 5], false)).toBe(false)
  })
  it('supports calendar-day modes for 28/29/30/31-day months', () => {
    const calWork = {
      ...defaults,
      monthlySalary: 31000,
      salaryCalcMode: 'calendar_workhours' as const,
    }
    expect(effectivePaidDaysInMonth(calWork, new Date('2026-12-15T12:00:00'))).toBe(31)
    expect(effectivePaidDaysInMonth(calWork, new Date('2027-02-15T12:00:00'))).toBe(28)
    expect(effectivePaidDaysInMonth(calWork, new Date('2028-02-15T12:00:00'))).toBe(29)

    const cal24 = { ...defaults, monthlySalary: 31000, salaryCalcMode: 'calendar_24h' as const }
    const noon = earnings(cal24, new Date('2026-12-28T12:00:00'))
    expect(noon.status).toBe('计薪中')
    expect(noon.amount).toBeCloseTo(500, 1)
  })
})

describe('after-tax and housing fund calculation', () => {
  it('computes China progressive tax, net cash, and double housing fund accurately', () => {
    const res = calculateChinaAfterTax({
      grossMonthly: 20000,
      socialSecurityRate: 10.5,
      housingFundRate: 12,
      specialDeduction: 1500,
      includeHousingFund: true,
    })
    expect(res.socialPersonal).toBeCloseTo(2100)
    expect(res.housingPersonal).toBeCloseTo(2400)
    expect(res.housingTotal).toBeCloseTo(4800)
    expect(res.monthlyTax).toBeCloseTo(690)
    expect(res.netCash).toBeCloseTo(14810)
    expect(res.effectiveMonthly).toBeCloseTo(19610)

    const cashOnly = calculateChinaAfterTax({
      grossMonthly: 20000,
      socialSecurityRate: 10.5,
      housingFundRate: 12,
      specialDeduction: 1500,
      includeHousingFund: false,
    })
    expect(cashOnly.effectiveMonthly).toBeCloseTo(14810)
  })
  it('uses after-tax + housing fund inside earnings when gross mode is enabled', () => {
    const grossCfg = {
      ...defaults,
      monthlySalary: 20000,
      salaryInputMode: 'gross' as const,
      socialSecurityRate: 10.5,
      housingFundRate: 12,
      specialDeduction: 1500,
      includeHousingFund: true,
      salaryCalcMode: 'auto_workdays' as const,
    }
    const snap = earnings(grossCfg, new Date('2026-12-28T18:00:00'))
    expect(snap.effectiveMonthly).toBeCloseTo(19610)
    expect(snap.daily).toBeCloseTo(19610 / 23)
  })
})

describe('payday calendar', () => {
  it('returns zero throughout payday', () => {
    expect(paydayInfo(config, new Date('2026-11-10T23:59:00')).days).toBe(0)
  })
  it('moves to the next month only after payday', () => {
    const next = paydayInfo(config, new Date('2026-11-11T00:00:00'))
    expect(next.date.getMonth()).toBe(11)
    expect(next.days).toBe(29)
  })
  it('clamps to the last day of a short month', () => {
    expect(
      paydayInfo({ ...config, payday: 31 }, new Date('2027-02-01T12:00:00')).date.getDate(),
    ).toBe(28)
    expect(
      paydayInfo({ ...config, payday: 31 }, new Date('2028-02-01T12:00:00')).date.getDate(),
    ).toBe(29)
  })
  it('handles the year boundary', () => {
    const next = paydayInfo(config, new Date('2026-12-31T12:00:00'))
    expect(next.date.getFullYear()).toBe(2027)
    expect(next.days).toBe(10)
  })
})

describe('week projection', () => {
  it('includes previous workdays and partial today, excludes future', () => {
    const week = weekEarnings(config, date('10:00'))
    expect(week.map((d) => d.amount)).toEqual([800, 800, 100, 0, 0, 0, 0])
    expect(week[2].isToday).toBe(true)
    expect(week[3].future).toBe(true)
  })
  it('finds Monday correctly on Sunday across month boundaries', () => {
    const week = weekEarnings(config, new Date('2026-11-01T12:00:00'))
    expect(week[0].day.getDate()).toBe(26)
    expect(week[0].day.getMonth()).toBe(9)
    expect(week[6].isToday).toBe(true)
  })
})

describe('settings validation', () => {
  it('accepts defaults and fractional paid days', () => {
    expect(validateConfig(defaults)).toBeNull()
  })
  it.each([
    { monthlySalary: 0 },
    { monthlySalary: NaN },
    { monthlySalary: Infinity },
    { socialSecurityRate: -1 },
    { housingFundRate: 25 },
    { specialDeduction: -100 },
    { salaryCalcMode: 'invalid' as never },
    { workDaysPerMonth: 0 },
    { workDaysPerMonth: 32 },
    { payday: 0 },
    { payday: 2.5 },
    { workStart: '9:00' },
    { workEnd: '08:00' },
    { lunchStart: '08:00' },
    { lunchEnd: '19:00' },
    { lunchEnd: '11:00' },
    { workdays: [] },
    { workdays: [8] },
    { workdays: [1, 1] },
    { focusMinutes: 0 },
    { breakMinutes: 181 },
  ])('rejects invalid input %j', (change) => {
    expect(validateConfig({ ...defaults, ...change })).not.toBeNull()
  })
})

describe('focus clock', () => {
  it('stays accurate while suspended and after restoring from storage', () => {
    const running = startTimer(newTimer(25), 100000)
    const restored = restoreTimer(JSON.parse(JSON.stringify(running)))!
    expect(remainingMs(restored, 100000 + 20 * 60000)).toBe(5 * 60000)
    expect(remainingMs(restored, 100000 + 30 * 60000)).toBe(0)
  })
  it('pauses without counting the paused period and resumes correctly', () => {
    const running = startTimer(newTimer(25), 0)
    const paused = pauseTimer(running, 5 * 60000)
    expect(remainingMs(paused, 100 * 60000)).toBe(20 * 60000)
    const resumed = startTimer(paused, 100 * 60000)
    expect(remainingMs(resumed, 110 * 60000)).toBe(10 * 60000)
  })
  it('rejects corrupted persisted timers', () => {
    expect(restoreTimer({ ...newTimer(25), deadline: 'bad', state: 'running' })).toBeNull()
    expect(restoreTimer({ ...newTimer(25), remaining: -1 })).toBeNull()
    expect(restoreTimer({ ...newTimer(25), duration: 0 })).toBeNull()
    expect(restoreTimer(null)).toBeNull()
  })
  it('formats time without negative values', () => {
    expect(durationText(-1000, true)).toBe('00:00')
    expect(durationText(25 * 60000, true)).toBe('25:00')
    expect(durationText(2 * 3600000 + 5 * 60000)).toBe('02 : 05')
  })
})
