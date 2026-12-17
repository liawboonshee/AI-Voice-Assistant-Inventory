import { useEffect, useMemo, useState } from 'react'
import { formatRecordDate, recordProfit } from './Analytics'
import { loadLotCycles, type LotCycle } from './LotCycles'
import { deleteSaleAndRestore, loadRecords, type RecordItem } from './Records'
import { loadInventory } from './Storage'
import PeriodReport from './PeriodReport'

function recordLabel(item: RecordItem): string {
  if (item.type === 'purchase') return item.product === 'red_wine' ? '🍷 红酒进货' : '📥 进货'
  if (item.type === 'adjustment') return '🧮 库存修正'
  if (item.type === 'debt') return '🧾 新增欠款'
  if (item.type === 'income') return item.note === '客户还款' ? '💳 客户还款' : '💰 收入'
  if (item.type === 'expense') return '💸 消费'
  return item.product === 'red_wine' ? '🍷 红酒出货' : '📤 出货'
}

function paymentLabel(item: RecordItem): string {
  if (item.type !== 'sale') return ''
  if (item.paymentMethod === 'none') return '未填金额'
  if (item.paymentMethod === 'mixed') return '混合收款'
  if (item.paymentMethod === 'transfer') return '转账'
  if (item.paymentMethod === 'debt' || (item.debtAmount || 0) > 0) return '欠款'
  return '现金'
}

function lotStatus(cycle: LotCycle): string {
  if (cycle.status === 'active') return '进行中'
  if (cycle.closeReason === 'sold_out') return '已售完'
  if (cycle.closeReason === 'new_purchase') return '新进货时封存'
  return '盘点结束'
}

function LotPackageCard({ cycle }: { cycle: LotCycle }) {
  return (
    <details
      className={`lot-package-card${cycle.status === 'active' ? ' active' : ''}`}
    >
      <summary>
        <span>
          <strong>📦 第{cycle.sequence}批</strong>
          <small>{lotStatus(cycle)}</small>
        </span>
        <strong>已收盈利 RM{cycle.profit.toFixed(2)}</strong>
      </summary>
      <div className="lot-package-meta">
        <span>开始：{formatRecordDate(cycle.startedAt)}</span>
        <span>来源：{cycle.source}</span>
      </div>
      <div className="lot-package-grid">
        <span>本次进货<strong>{cycle.purchaseWeight.toFixed(2)}G</strong></span>
        <span>进货成本<strong>RM{cycle.purchaseCost.toFixed(2)}</strong></span>
        <span>旧包结余带入<strong>{cycle.openingWeight.toFixed(2)}G</strong></span>
        <span>结余本金带入<strong>RM{cycle.openingCost.toFixed(2)}</strong></span>
        <span>本批出货<strong>{cycle.soldWeight.toFixed(2)}G</strong></span>
        <span>出货总售价<strong>RM{cycle.salesAmount.toFixed(2)}</strong></span>
        <span>本批实收<strong>RM{cycle.receivedIncome.toFixed(2)}</strong></span>
        <span>现金 / 转账<strong>RM{cycle.cashIncome.toFixed(2)} / RM{cycle.transferIncome.toFixed(2)}</strong></span>
        <span>本批欠款<strong>RM{cycle.debtAmount.toFixed(2)}</strong></span>
        <span>出货成本<strong>RM{cycle.saleCost.toFixed(2)}</strong></span>
        <span>本批盈利<strong>RM{cycle.profit.toFixed(2)}</strong></span>
        <span>{cycle.status === 'closed' ? '封包结余库存' : '当前结余库存'}<strong>{cycle.remainingWeight.toFixed(2)}G</strong></span>
        <span>{cycle.status === 'closed' ? '封包结余本金' : '当前结余本金'}<strong>RM{cycle.remainingCost.toFixed(2)}</strong></span>
      </div>
    </details>
  )
}

function loadCurrentDebt(): number {
  try {
    const customers: { debt?: number }[] = JSON.parse(localStorage.getItem('customers') || '[]')
    return Array.isArray(customers) ? customers.reduce((sum, customer) => sum + Math.max(0, Number(customer?.debt) || 0), 0) : 0
  } catch { return 0 }
}

export default function RecordsPage() {
  const [records, setRecords] = useState(loadRecords())
  const [inventory, setInventory] = useState(loadInventory())
  const [lotCycles, setLotCycles] = useState(() => loadLotCycles(loadInventory()))
  const [historyOpen, setHistoryOpen] = useState(false)
  const [selectedHistoryId, setSelectedHistoryId] = useState('')
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRecords(loadRecords())
      setInventory({ ...loadInventory() })
      setLotCycles([...loadLotCycles(loadInventory())])
    }, 700)
    return () => window.clearInterval(timer)
  }, [])

  const orderedLots = [...lotCycles].sort((a, b) => b.sequence - a.sequence)
  const latestLot = orderedLots.find(cycle => cycle.status === 'active') ?? orderedLots[0]
  const historyLots = orderedLots.filter(cycle => cycle.id !== latestLot?.id)
  const selectedHistoryLot = historyLots.find(cycle => cycle.id === selectedHistoryId) ?? historyLots[0]

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return records
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => !keyword ||
        [item.date, item.customer, item.source, item.note, recordLabel(item)]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(keyword)),
      )
  }, [records, search])

  function removeSale(originalIndex: number, item: RecordItem) {
    const confirmed = window.confirm(
      `确定删除这笔旧出货吗？\n${item.customer || '未填写顾客'} · ${item.product === 'red_wine' ? `红酒 ${item.quantity || 0}粒` : `${item.weight.toFixed(2)}G`} · RM${item.amount.toFixed(2)}\n\n删除后${item.product === 'red_wine' ? (item.redWineStockAfter !== undefined ? '会回补红酒库存，不改变G库存' : '不改变G库存') : '会回补库存'}，并撤销这笔收入、利润和欠款。`,
    )
    if (!confirmed) return
    setMessage(deleteSaleAndRestore(originalIndex))
    setRecords(loadRecords())
    setInventory({ ...loadInventory() })
  }

  return (
    <div>
      <h1>📋 报表 / 交易记录</h1>
      <PeriodReport records={records} inventory={inventory} currentDebt={loadCurrentDebt()} />

      <section className="lot-package-section">
        <h2>📦 一批货一个包</h2>
        {!latestLot ? (
          <p>还没有批次包，下一次进货会自动建立第1批。</p>
        ) : (
          <div className="lot-package-list">
            <LotPackageCard key={latestLot.id} cycle={latestLot} />
            {historyLots.length > 0 && (
              <>
                <button className="lot-history-toggle" type="button" aria-expanded={historyOpen} onClick={() => setHistoryOpen(value => !value)}>
                  <span>历史批次（{historyLots.length}批）</span><span>{historyOpen ? '收起 ▴' : '查看 ▾'}</span>
                </button>
                {historyOpen && selectedHistoryLot && (
                  <div className="lot-history-panel">
                    <label>
                      <span>选择批次</span>
                      <select value={selectedHistoryLot.id} onChange={event => setSelectedHistoryId(event.target.value)}>
                        {historyLots.map(cycle => <option key={cycle.id} value={cycle.id}>第{cycle.sequence}批 · {lotStatus(cycle)}</option>)}
                      </select>
                    </label>
                    <LotPackageCard key={selectedHistoryLot.id} cycle={selectedHistoryLot} />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      <input className="record-search-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索客户、供应来源或日期，例如：阿明" />
      {message && <p className="record-delete-message">{message}</p>}
      {filtered.length === 0 && <p>暂无符合记录</p>}

      {filtered.slice().reverse().map(({ item, originalIndex }) => (
        <section className="record-entry" key={`${item.date}-${originalIndex}`}>
          <div className="record-entry-header">
            <h3>{recordLabel(item)}</h3>
            {item.type === 'sale' && (
              <button className="record-delete-button" type="button" onClick={() => removeSale(originalIndex, item)}>
                删除旧出货
              </button>
            )}
          </div>
          <p>日期：{formatRecordDate(item.date)}</p>
          {item.customer && (
            <p>客户：<strong className={item.type === 'sale' ? 'sale-record-customer' : undefined}>{item.customer}</strong></p>
          )}
          {item.source && <p>供应来源：{item.source}</p>}
          {item.type === 'adjustment' && <p>库存变化：{item.weight >= 0 ? '+' : ''}{item.weight.toFixed(2)}G</p>}
          {item.type !== 'adjustment' && item.weight > 0 && (
            <p>重量：<strong className={item.type === 'sale' ? 'sale-record-weight' : undefined}>{item.weight.toFixed(2)}G</strong></p>
          )}
          {item.product === 'red_wine' && <p>红酒：<strong className="sale-record-weight">{item.quantity || 0}粒</strong> · 本金 RM{(item.costAmount || 0).toFixed(2)}</p>}
          <p>金额：<strong className={item.type === 'sale' ? 'sale-record-amount' : undefined}>RM{Math.abs(item.amount).toFixed(2)}</strong></p>
          {item.type === 'sale' && <p>收款方式：{paymentLabel(item)}</p>}
          {item.type === 'sale' && (item.cashAmount || 0) > 0 && <p>现金：RM{item.cashAmount?.toFixed(2)}</p>}
          {item.type === 'sale' && (item.transferAmount || 0) > 0 && <p>转账：RM{item.transferAmount?.toFixed(2)}</p>}
          {(item.debtAmount || 0) > 0 && <p>欠款：RM{item.debtAmount?.toFixed(2)}</p>}
          {item.type === 'purchase' && item.unitCost !== undefined && <p>本批成本：RM{item.unitCost.toFixed(2)}/{item.product === 'red_wine' ? '粒' : 'G'}</p>}
          {item.averageCostAfter !== undefined && <p>重算平均成本：RM{item.averageCostAfter.toFixed(2)}/G</p>}
          {item.product !== 'red_wine' && item.stockAfter !== undefined && <p>完成后库存：{item.stockAfter.toFixed(2)}G</p>}
          {item.redWineStockAfter !== undefined && <p>完成后红酒库存：{item.redWineStockAfter}粒</p>}
          {item.type === 'sale' && (item.weight > 0 || item.product === 'red_wine') && <p>单笔利润：RM{recordProfit(item).toFixed(2)}</p>}
          {item.note && <p>备注：{item.note}</p>}
        </section>
      ))}
    </div>
  )
}
