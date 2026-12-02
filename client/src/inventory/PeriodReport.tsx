import { useMemo, useState } from 'react'
import { recordDateParts, recordCashIn, recordCashAmount, recordTransferAmount, recordCashOut, recordProfit } from './Analytics'
import type { RecordItem } from './Records'

function summarize(records: RecordItem[]) {
  const sales = records.filter(r => r.type === 'sale')
  const purchases = records.filter(r => r.type === 'purchase')
  const sum = (rows: RecordItem[], value: (r: RecordItem) => number) => rows.reduce((total, r) => total + value(r), 0)
  const income = sum(records, recordCashIn)
  const expense = sum(records.filter(r => r.type === 'expense'), r => r.amount || 0)
  const profit = sum(records, recordProfit)
  return {
    sales: sum(sales, r => r.amount || 0),
    income, cash: sum(records, recordCashAmount), transfer: sum(records, recordTransferAmount),
    purchase: sum(purchases, r => r.amount || 0), cost: sum(sales, r => r.costAmount ?? ((r.paymentMethod === 'none') ? 0 : Math.max(0, (r.amount || 0) - (r.profitAmount || 0)))),
    expense, profit, net: profit - expense,
    debt: sum(records.filter(r => r.type === 'sale' || r.type === 'debt'), r => r.debtAmount ?? (r.type === 'debt' ? r.amount : 0)),
    repayment: sum(records.filter(r => r.type === 'income' && r.note === '客户还款'), recordCashIn),
    weight: sum(sales.filter(r => r.product !== 'red_wine'), r => r.weight || 0),
    wine: sum(sales.filter(r => r.product === 'red_wine'), r => r.quantity || 0),
    purchaseWeight: sum(purchases.filter(r => r.product !== 'red_wine'), r => r.weight || 0),
    purchaseWine: sum(purchases.filter(r => r.product === 'red_wine'), r => r.quantity || 0),
    flow: income - sum(records, recordCashOut),
  }
}
const money = (value: number) => 'RM' + value.toFixed(2)
export default function PeriodReport({ records }: { records: RecordItem[] }) {
  const now = recordDateParts(new Date().toISOString()) || { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: 1 }
  const [mode, setMode] = useState<'month' | 'quarter'>('month')
  const [year, setYear] = useState(now.year)
  const [month, setMonth] = useState(now.month)
  const [quarter, setQuarter] = useState(Math.ceil(now.month / 3))
  const dated = useMemo(() => records.map(record => ({record, date: recordDateParts(record.date)})), [records])
  const years = Array.from(new Set([now.year, year, ...dated.flatMap(r => r.date ? [r.date.year] : [])])).sort((a,b) => b-a)
  const first = mode === 'month' ? month : (quarter - 1) * 3 + 1
  const last = mode === 'month' ? month : first + 2
  const selected = dated.filter(r => r.date && r.date.year === year && r.date.month >= first && r.date.month <= last).map(r => r.record)
  const totals = summarize(selected)
  const rows = [
    ['销售总额', money(totals.sales)], ['实收总收入', money(totals.income)],
    ['现金', money(totals.cash)], ['转账', money(totals.transfer)],
    ['进货金额', money(totals.purchase)], ['出货成本', money(totals.cost)],
    ['已收利润', money(totals.profit)], ['消费 / 支出', money(totals.expense)],
    ['扣消费后净利润', money(totals.net)], ['资金净流入', money(totals.flow)],
    ['期间新增欠款', money(totals.debt)], ['期间收到还款', money(totals.repayment)],
    ['进货重量', totals.purchaseWeight.toFixed(2) + 'G'], ['出货重量', totals.weight.toFixed(2) + 'G'],
    ['红酒进货', totals.purchaseWine + '粒'], ['红酒出货', totals.wine + '粒'],
  ]
  const invalid = dated.filter(r => !r.date).length
  return <section className="period-report">
    <h2>📊 月报 / 季报</h2>
    <div className="period-report-tabs">
      <button type="button" aria-pressed={mode === 'month'} onClick={() => setMode('month')}>月报</button>
      <button type="button" aria-pressed={mode === 'quarter'} onClick={() => setMode('quarter')}>季度报</button>
    </div>
    <div className="period-report-select">
      <label>年份<select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}年</option>)}</select></label>
      {mode === 'month' ? <label>月份<select value={month} onChange={e => setMonth(Number(e.target.value))}>{Array.from({length:12},(_,i) => i+1).map(m => <option key={m} value={m}>{m}月</option>)}</select></label> : <label>季度<select value={quarter} onChange={e => setQuarter(Number(e.target.value))}>{[1,2,3,4].map(q => <option key={q} value={q}>第{q}季（{(q-1)*3+1}–{q*3}月）</option>)}</select></label>}
    </div>
    <p>{year}年{first}月{first !== last ? '–' + last + '月' : ''} · {selected.length}笔交易</p>
    <div className="records-summary-grid">{rows.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    {mode === 'quarter' && <div className="period-month-breakdown"><h3>每月明细</h3>{[first,first+1,last].map(m => {
      const s = summarize(dated.filter(r => r.date?.year === year && r.date.month === m).map(r => r.record))
      return <div key={m}><strong>{m}月</strong><span>实收 {money(s.income)}</span><span>已收利润 {money(s.profit)}</span><span>净利润 {money(s.net)}</span></div>
    })}</div>}
    <small>按马来西亚日期统计。欠款未收不计收入或利润，实际还款当天计入。新增欠款与还款为期间发生额，并非期末欠款余额。</small>
    {invalid > 0 && <p role="status">有{invalid}笔日期无法识别，未计入期间报表。</p>}
  </section>
}
