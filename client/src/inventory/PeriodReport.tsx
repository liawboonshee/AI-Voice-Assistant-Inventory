import { useMemo, useState } from 'react'
import { recordDateParts, recordCashIn, recordCashAmount, recordTransferAmount, recordCashOut, recordProfit } from './Analytics'
import type { RecordItem } from './Records'
import type { InventoryData } from './Storage'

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
const money = (value: number) => 'RM ' + value.toFixed(2)
type Mode = 'day' | 'month' | 'quarter' | 'all'
const tabs: { mode: Mode; name: string }[] = [
  { mode: 'day', name: '今日' }, { mode: 'month', name: '月报' },
  { mode: 'quarter', name: '季报' }, { mode: 'all', name: '全部' },
]

export default function PeriodReport({ records, inventory, currentDebt }: {
  records: RecordItem[]; inventory: InventoryData; currentDebt: number
}) {
  const now = recordDateParts(new Date().toISOString()) || { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate() }
  const [mode, setMode] = useState<Mode>('day')
  const [year, setYear] = useState(now.year)
  const [month, setMonth] = useState(now.month)
  const [quarter, setQuarter] = useState(Math.ceil(now.month / 3))
  const dated = useMemo(() => records.map(record => ({record, date: recordDateParts(record.date)})), [records])
  const years = Array.from(new Set([now.year, year, ...dated.flatMap(r => r.date ? [r.date.year] : [])])).sort((a,b) => b-a)
  const first = mode === 'month' ? month : (quarter - 1) * 3 + 1
  const last = mode === 'month' ? month : first + 2
  const selected = dated.filter(({date}) => {
    if (mode === 'all') return true
    if (!date) return false
    if (mode === 'day') return date.year === now.year && date.month === now.month && date.day === now.day
    return date.year === year && date.month >= first && date.month <= last
  }).map(r => r.record)
  const totals = summarize(selected)
  const invalid = dated.filter(r => !r.date).length
  const periodLabel = mode === 'all' ? '全部交易' : mode === 'day'
    ? `${now.year}年${now.month}月${now.day}日`
    : `${year}年${first}月${first !== last ? '–' + last + '月' : ''}`
  const details = [
    ['销售总额', money(totals.sales)], ['进货金额', money(totals.purchase)],
    ['出货成本', money(totals.cost)], ['扣消费后净利润', money(totals.net)],
    ['资金净流入', money(totals.flow)], ['期间新增欠款', money(totals.debt)],
    ['期间收到还款', money(totals.repayment)], ['进货重量', totals.purchaseWeight.toFixed(2) + ' G'],
    ['红酒进货', totals.purchaseWine + ' 粒'], ['红酒出货', totals.wine + ' 粒'],
  ]
  return <section className="period-report compact-report">
    <div className="period-report-tabs compact-report-tabs" aria-label="选择报表期间">
      {tabs.map(tab => <button key={tab.mode} type="button" aria-pressed={mode === tab.mode} onClick={() => setMode(tab.mode)}>{tab.name}</button>)}
    </div>
    {(mode === 'month' || mode === 'quarter') && <div className="period-report-select">
      <label>年份<select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}年</option>)}</select></label>
      {mode === 'month' ? <label>月份<select value={month} onChange={e => setMonth(Number(e.target.value))}>{Array.from({length:12},(_,i) => i+1).map(m => <option key={m} value={m}>{m}月</option>)}</select></label> : <label>季度<select value={quarter} onChange={e => setQuarter(Number(e.target.value))}>{[1,2,3,4].map(q => <option key={q} value={q}>第{q}季（{(q-1)*3+1}–{q*3}月）</option>)}</select></label>}
    </div>}
    <p className="compact-report-period">{periodLabel} · {selected.length}笔交易</p>
    <div className="records-summary-grid compact-report-grid">
      <div className="report-income"><span>实收总收入</span><strong>{money(totals.income)}</strong></div>
      <div className={totals.profit < 0 ? 'report-debt' : 'report-income'}><span>已收利润</span><strong>{money(totals.profit)}</strong></div>
      <div><span>出货重量</span><strong>{totals.weight.toFixed(2)} G</strong><small>红酒 {totals.wine} 粒</small></div>
      <div><span>当前剩余库存</span><strong>{inventory.stock.toFixed(2)} G</strong><small>红酒 {inventory.redWineStock ?? 0} 粒</small></div>
      <div className="report-debt"><span>当前顾客欠款</span><strong>{money(currentDebt)}</strong></div>
      <div className="report-expense"><span>消费支出</span><strong>{money(totals.expense)}</strong></div>
    </div>
    <div className="compact-report-funds">
      <div><span>现金</span><strong>{money(totals.cash)}</strong></div>
      <div><span>转账</span><strong>{money(totals.transfer)}</strong></div>
      <div><span>期间新增欠款</span><strong>{money(totals.debt)}</strong></div>
    </div>
    <details className="compact-report-more">
      <summary>查看详细报表</summary>
      <div className="compact-report-funds">{details.filter(([label]) => label !== '期间新增欠款').map(([label,value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      {mode === 'quarter' && <div className="period-month-breakdown"><h3>每月明细</h3>{[first,first+1,last].map(m => {
        const s = summarize(dated.filter(r => r.date?.year === year && r.date.month === m).map(r => r.record))
        return <div key={m}><strong>{m}月</strong><span>实收 {money(s.income)}</span><span>已收利润 {money(s.profit)}</span><span>净利润 {money(s.net)}</span></div>
      })}</div>}
      <small>按马来西亚日期统计；欠款未收不计收入或利润，实际还款当天计入。当前库存和当前顾客欠款为实时余额，不随期间切换。</small>
    </details>
    {mode !== 'all' && invalid > 0 && <small role="status">有{invalid}笔日期无法识别，未计入期间报表，可在全部中查看。</small>}
  </section>
}
