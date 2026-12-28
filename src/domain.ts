import type { Language, Message } from './i18n'
import { countWorkdaysInMonth, daysInMonth, isEffectiveWorkday } from './holidays'
import { calculateChinaAfterTax, type TaxBreakdown } from './tax'

export type SalaryCalcMode = 'auto_workdays' | 'calendar_workhours' | 'calendar_24h' | 'manual'
export type SalaryInputMode = 'net' | 'gross'

export interface Config {
  language: Language
  monthlySalary: number
  salaryInputMode: SalaryInputMode
  socialSecurityRate: number
  housingFundRate: number
  specialDeduction: number
  includeHousingFund: boolean
  salaryCalcMode: SalaryCalcMode
  chinaHolidays: boolean
  workDaysPerMonth: number
  payday: number
  workStart: string
  workEnd: string
  lunchStart: string
  lunchEnd: string
  lunchEnabled: boolean
  workdays: number[]
  focusMinutes: number
  breakMinutes: number
  notifications: boolean
  theme: 'light' | 'dark' | 'system'
}

export const defaults: Config = {
  language: 'system',
  monthlySalary: 12000,
  salaryInputMode: 'net',
  socialSecurityRate: 10.5,
  housingFundRate: 12,
  specialDeduction: 1500,
  includeHousingFund: true,
  salaryCalcMode: 'auto_workdays',
  chinaHolidays: true,
  workDaysPerMonth: 21.75,
  payday: 10,
  workStart: '09:00',
  workEnd: '18:00',
  lunchStart: '12:00',
  lunchEnd: '13:00',
  lunchEnabled: true,
  workdays: [1, 2, 3, 4, 5],
  focusMinutes: 25,
  breakMinutes: 5,
  notifications: false,
  theme: 'light',
}

export const minuteOfDay = (value: string) => {
  const [h, m] = value.split(':').map(Number)
  return h * 60 + m
}

export function validateConfig(c: Config): Message | null {
  if (!Number.isFinite(c.monthlySalary) || c.monthlySalary <= 0 || c.monthlySalary > 100000000)
    return '月薪须在 0 至 100,000,000 元之间'
  if (!['net', 'gross'].includes(c.salaryInputMode)) return '设置格式无效'
  if (
    !Number.isFinite(c.socialSecurityRate) ||
    c.socialSecurityRate < 0 ||
    c.socialSecurityRate > 30
  )
    return '社保比例须在 0 至 30% 之间'
  if (!Number.isFinite(c.housingFundRate) || c.housingFundRate < 0 || c.housingFundRate > 24)
    return '公积金比例须在 0 至 24% 之间'
  if (!Number.isFinite(c.specialDeduction) || c.specialDeduction < 0 || c.specialDeduction > 100000)
    return '专项附加扣除须在 0 至 100,000 元之间'
  if (!['auto_workdays', 'calendar_workhours', 'calendar_24h', 'manual'].includes(c.salaryCalcMode))
    return '设置格式无效'
  if (!Number.isFinite(c.workDaysPerMonth) || c.workDaysPerMonth < 1 || c.workDaysPerMonth > 31)
    return '月计薪天数须在 1 至 31 天之间'
  if (!Number.isInteger(c.payday) || c.payday < 1 || c.payday > 31)
    return '发薪日须在 1 至 31 日之间'
  if (
    ![c.workStart, c.workEnd, c.lunchStart, c.lunchEnd].every((t) =>
      /^([01]\d|2[0-3]):[0-5]\d$/.test(t),
    )
  )
    return '请输入有效时间'
  const [start, end, lunchStart, lunchEnd] = [c.workStart, c.workEnd, c.lunchStart, c.lunchEnd].map(
    minuteOfDay,
  )
  if (end <= start) return '下班时间须晚于上班时间（同一天）'
  if (
    c.lunchEnabled &&
    (lunchStart < start ||
      lunchEnd > end ||
      lunchEnd <= lunchStart ||
      lunchEnd - lunchStart >= end - start)
  )
    return '午休须位于工作时段内，并保留有效工作时间'
  if (
    !Array.isArray(c.workdays) ||
    !c.workdays.length ||
    c.workdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6) ||
    new Set(c.workdays).size !== c.workdays.length
  )
    return '请至少选择一个工作日'
  if (![c.focusMinutes, c.breakMinutes].every((n) => Number.isInteger(n) && n >= 1 && n <= 180))
    return '专注与休息时长须在 1 至 180 分钟之间'
  if (
    !['light', 'dark', 'system'].includes(c.theme) ||
    !['system', 'en', 'zh-CN'].includes(c.language) ||
    typeof c.lunchEnabled !== 'boolean' ||
    typeof c.notifications !== 'boolean' ||
    typeof c.chinaHolidays !== 'boolean' ||
    typeof c.includeHousingFund !== 'boolean'
  )
    return '设置格式无效'
  return null
}

export function atTime(day: Date, time: string): number {
  const result = new Date(day)
  const [hours, minutes] = time.split(':').map(Number)
  result.setHours(hours, minutes, 0, 0)
  return result.getTime()
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function effectivePaidDaysInMonth(c: Config, date: Date): number {
  const year = date.getFullYear()
  const month = date.getMonth()
  if (c.salaryCalcMode === 'manual') return c.workDaysPerMonth
  if (c.salaryCalcMode === 'calendar_workhours' || c.salaryCalcMode === 'calendar_24h') {
    return daysInMonth(year, month)
  }
  const autoCount = countWorkdaysInMonth(year, month, c.workdays, c.chinaHolidays)
  return autoCount > 0 ? autoCount : daysInMonth(year, month)
}

export function isPaidDay(c: Config, date: Date): boolean {
  if (c.salaryCalcMode === 'calendar_workhours' || c.salaryCalcMode === 'calendar_24h') {
    return true
  }
  const useChinaHolidays = c.salaryCalcMode === 'auto_workdays' && c.chinaHolidays
  return isEffectiveWorkday(date, c.workdays, useChinaHolidays)
}

export function effectiveMonthlyIncome(c: Config): {
  effectiveMonthly: number
  breakdown: TaxBreakdown | null
} {
  if (c.salaryInputMode === 'gross') {
    const breakdown = calculateChinaAfterTax({
      grossMonthly: c.monthlySalary,
      socialSecurityRate: c.socialSecurityRate,
      housingFundRate: c.housingFundRate,
      specialDeduction: c.specialDeduction,
      includeHousingFund: c.includeHousingFund,
    })
    return { effectiveMonthly: breakdown.effectiveMonthly, breakdown }
  }
  return { effectiveMonthly: c.monthlySalary, breakdown: null }
}

export function earnings(c: Config, date: Date) {
  const now = date.getTime()
  const start = atTime(date, c.workStart),
    end = atTime(date, c.workEnd)
  const lunchStart = atTime(date, c.lunchStart),
    lunchEnd = atTime(date, c.lunchEnd)
  const lunchMs = c.lunchEnabled ? lunchEnd - lunchStart : 0
  const workDuration = end - start - lunchMs
  const paidDaysThisMonth = effectivePaidDaysInMonth(c, date)
  const { effectiveMonthly, breakdown: taxBreakdown } = effectiveMonthlyIncome(c)
  const daily = effectiveMonthly / paidDaysThisMonth
  const is24h = c.salaryCalcMode === 'calendar_24h'
  const workingDay = isPaidDay(c, date)

  let duration = workDuration
  let paidMs = 0
  let status: '休息日' | '未上班' | '已下班' | '午休中' | '计薪中' = '休息日'

  if (is24h) {
    const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    duration = 86400000
    paidMs = Math.min(duration, Math.max(0, now - dayStart))
    status = '计薪中'
  } else {
    const elapsed = Math.max(0, Math.min(now, end) - start)
    const lunchElapsed = c.lunchEnabled ? Math.max(0, Math.min(now, lunchEnd) - lunchStart) : 0
    paidMs = workingDay ? Math.min(duration, Math.max(0, elapsed - lunchElapsed)) : 0
    status = !workingDay
      ? '休息日'
      : now < start
        ? '未上班'
        : now >= end
          ? '已下班'
          : c.lunchEnabled && now >= lunchStart && now < lunchEnd
            ? '午休中'
            : '计薪中'
  }

  return {
    amount: (daily * paidMs) / duration,
    daily,
    hourly: daily / (duration / 3600000),
    paidDaysThisMonth,
    effectiveMonthly,
    taxBreakdown,
    paidMs,
    duration,
    progress: paidMs / duration,
    status,
    start,
    end,
    workingDay,
    remaining: workingDay && !is24h ? Math.max(0, end - now) : 0,
  }
}

export function paydayInfo(c: Config, now: Date) {
  const paydayFor = (year: number, month: number) =>
    new Date(year, month, Math.min(c.payday, new Date(year, month + 1, 0).getDate()))
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let next = paydayFor(today.getFullYear(), today.getMonth())
  if (next < today) next = paydayFor(today.getFullYear(), today.getMonth() + 1)
  // Calendar-day arithmetic stays correct over daylight saving changes.
  const calendar = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return { date: next, days: Math.round((calendar(next) - calendar(today)) / 86400000) }
}

export function weekEarnings(c: Config, now: Date) {
  const monday = new Date(now)
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
  monday.setHours(0, 0, 0, 0)
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday)
    day.setDate(day.getDate() + index)
    const isToday = dayKey(day) === dayKey(now)
    const future = dayKey(day) > dayKey(now)
    const endOfDay =
      c.salaryCalcMode === 'calendar_24h'
        ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999)
        : new Date(atTime(day, c.workEnd))
    return {
      day,
      isToday,
      future,
      amount: future ? 0 : earnings(c, isToday ? now : endOfDay).amount,
      working: isPaidDay(c, day),
    }
  })
}

export function durationText(ms: number, seconds = false) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600),
    minutes = Math.floor((total % 3600) / 60)
  return seconds
    ? `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
    : `${String(hours).padStart(2, '0')} : ${String(minutes).padStart(2, '0')}`
}
