export interface TaxBreakdown {
  gross: number
  socialPersonal: number
  housingPersonal: number
  housingCompany: number
  housingTotal: number
  taxableMonthly: number
  monthlyTax: number
  netCash: number
  effectiveMonthly: number
}

const ANNUAL_BRACKETS: Array<{ limit: number; rate: number; quickDeduction: number }> = [
  { limit: 36000, rate: 0.03, quickDeduction: 0 },
  { limit: 144000, rate: 0.1, quickDeduction: 2520 },
  { limit: 300000, rate: 0.2, quickDeduction: 16920 },
  { limit: 420000, rate: 0.25, quickDeduction: 31920 },
  { limit: 660000, rate: 0.3, quickDeduction: 52920 },
  { limit: 960000, rate: 0.35, quickDeduction: 85920 },
  { limit: Infinity, rate: 0.45, quickDeduction: 181920 },
]

const MONTHLY_EXEMPTION = 5000

export function calculateChinaAfterTax(params: {
  grossMonthly: number
  socialSecurityRate: number
  housingFundRate: number
  specialDeduction: number
  includeHousingFund: boolean
}): TaxBreakdown {
  const gross = Math.max(0, Number(params.grossMonthly) || 0)
  const socialRate = Math.max(0, Math.min(30, Number(params.socialSecurityRate) || 0)) / 100
  const housingRate = Math.max(0, Math.min(24, Number(params.housingFundRate) || 0)) / 100
  const deduction = Math.max(0, Number(params.specialDeduction) || 0)

  const socialPersonal = gross * socialRate
  const housingPersonal = gross * housingRate
  const housingCompany = housingPersonal
  const housingTotal = housingPersonal + housingCompany

  const taxableMonthly = Math.max(
    0,
    gross - socialPersonal - housingPersonal - MONTHLY_EXEMPTION - deduction,
  )
  const annualTaxable = taxableMonthly * 12
  const bracket =
    ANNUAL_BRACKETS.find((b) => annualTaxable <= b.limit) ??
    ANNUAL_BRACKETS[ANNUAL_BRACKETS.length - 1]
  const annualTax = Math.max(0, annualTaxable * bracket.rate - bracket.quickDeduction)
  const monthlyTax = annualTax / 12

  const netCash = Math.max(0, gross - socialPersonal - housingPersonal - monthlyTax)
  const effectiveMonthly = params.includeHousingFund ? netCash + housingTotal : netCash

  return {
    gross,
    socialPersonal,
    housingPersonal,
    housingCompany,
    housingTotal,
    taxableMonthly,
    monthlyTax,
    netCash,
    effectiveMonthly,
  }
}
