import { useEffect, useState } from 'react'
import { currentRecordDate, loadRecords, renameCustomerRecords, saveRecord } from './Records'
import { formatRecordDate } from './Analytics'
import { loadInventory, saveInventory } from './Storage'
import { getVoiceAdapter } from '../voice/voiceAdapter'
import { matchCustomerAlias, normalizeCustomerAlias } from './VoiceCommand'
import { deleteCustomerProfile } from './CustomerDeletion'

type CustomerData = { name: string; phone?: string; debt: number; voiceAliases?: string[] }
const KEY = 'customers'

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function loadCustomers(): CustomerData[] {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

function saveCustomers(data: CustomerData[]) {
  localStorage.setItem(KEY, JSON.stringify(data))
}

export default function Customers() {
  const [customers, setCustomers] = useState<CustomerData[]>(loadCustomers())
  const [records, setRecords] = useState(loadRecords())
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [search, setSearch] = useState('')
  const [pay, setPay] = useState<Record<number, string>>({})
  const [newDebt, setNewDebt] = useState<Record<number, string>>({})
  const [historyLimits, setHistoryLimits] = useState<Record<string, number>>({})
  const [editingCustomer, setEditingCustomer] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [message, setMessage] = useState('')
  const [voiceCustomer, setVoiceCustomer] = useState<string | null>(null)
  const [voiceSample, setVoiceSample] = useState('')
  const [voiceMessage, setVoiceMessage] = useState('')
  const [voiceListening, setVoiceListening] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleteMessage, setDeleteMessage] = useState('')

  function confirmDeleteCustomer(customerName: string) {
    if (voiceListening) return
    const result = deleteCustomerProfile<CustomerData>(localStorage, customerName)
    if (!result.ok) { setDeleteMessage(result.message); return }
    setCustomers(result.customers)
    // Index-keyed inputs must be cleared after the list changes.
    setPay({})
    setNewDebt({})
    setEditingCustomer(null)
    setEditName('')
    setEditPhone('')
    setVoiceCustomer(null)
    setVoiceSample('')
    setVoiceMessage('')
    setHistoryLimits(limits => { const next = {...limits}; delete next[customerName]; return next })
    setDeleteTarget(null)
    setDeleteMessage('')
    setMessage('✅ 已删除顾客 ' + customerName + '，历史交易及库存金额不变。')
  }

  async function recordPronunciation(customerName: string) {
    if (voiceListening) return
    setVoiceCustomer(customerName)
    setVoiceSample('')
    setVoiceListening(true)
    setVoiceMessage('请只说这个顾客的名字，不要说金额。')
    try {
      await getVoiceAdapter().start({
        rawTranscript: true,
        onPartial: text => setVoiceSample(text),
        onFinal: text => { setVoiceSample(text); setVoiceListening(false); setVoiceMessage('检查识别结果，确认后保存。') },
        onError: error => { setVoiceListening(false); setVoiceMessage(error) },
      })
    } catch { setVoiceListening(false); setVoiceMessage('语音录制失败，请重试。') }
  }

  function savePronunciation(customerName: string) {
    const sample = voiceSample.trim()
    const key = normalizeCustomerAlias(sample)
    if (!key || key.length > 80 || /拿|拏/.test(sample)) { setVoiceMessage('请只填写顾客名称的发音识别结果。'); return }
    const list = loadCustomers()
    const customer = list.find(item => item.name === customerName)
    if (!customer) { setVoiceMessage('顾客已更名或不存在，请重新选择。'); return }
    const other = matchCustomerAlias(sample, list.filter(item => item.name !== customerName))
    if (other.name || other.ambiguous) { setVoiceMessage('这个发音已用于其他顾客，请录一个不同的叫法。'); return }
    const aliases = Array.isArray(customer.voiceAliases) ? customer.voiceAliases : []
    if (aliases.some(alias => normalizeCustomerAlias(alias) === key)) { setVoiceMessage('这个发音已经保存。'); return }
    if (aliases.length >= 10) { setVoiceMessage('每位顾客最多保存10个发音，请先删除不需要的。'); return }
    customer.voiceAliases = [...aliases, sample]
    saveCustomers(list)
    setCustomers(list)
    setVoiceSample('')
    setVoiceMessage('✅ 发音已绑定到该顾客。')
  }

  function removePronunciation(customerName: string, sample: string) {
    const list = loadCustomers()
    const customer = list.find(item => item.name === customerName)
    if (!customer) return
    customer.voiceAliases = (customer.voiceAliases || []).filter(alias => alias !== sample)
    saveCustomers(list)
    setCustomers(list)
  }

  const searchQuery = search.trim().toLowerCase().replace(/\s+/g, '')
  const visibleCustomers = customers
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      if (!searchQuery) return true
      const customerName = item.name.toLowerCase().replace(/\s+/g, '')
      const customerPhone = (item.phone || '').toLowerCase().replace(/\s+/g, '')
      return customerName.includes(searchQuery) || customerPhone.includes(searchQuery)
    })

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCustomers(loadCustomers())
      setRecords(loadRecords())
    }, 700)
    return () => window.clearInterval(timer)
  }, [])

  function addCustomer() {
    const newName = name.trim()
    if (!newName) {
      setMessage('请输入客户名字')
      return
    }
    const collision = matchCustomerAlias(newName, customers.filter(item => item.name !== newName))
    if (collision.name || collision.ambiguous) { setMessage('这个名称与其他顾客的发音重复，请使用不同名字'); return }
    const list = [...customers]
    const existing = list.find((item) => item.name === newName)
    if (existing) existing.phone = phone.trim() || existing.phone
    else list.push({ name: newName, phone: phone.trim() || undefined, debt: 0 })
    saveCustomers(list)
    setCustomers(list)
    setName('')
    setPhone('')
    setMessage(existing ? '✅ 客户资料已更新' : '✅ 客户已添加')
  }

  function startCustomerEdit(index: number) {
    const customer = customers[index]
    if (!customer) return
    setEditingCustomer(index)
    setEditName(customer.name)
    setEditPhone(customer.phone || '')
    setMessage('')
  }

  function saveCustomerEdit(index: number) {
    const customer = customers[index]
    const nextName = editName.trim()
    if (!customer || !nextName) {
      setMessage('请输入顾客名字')
      return
    }
    if (customers.some((item, itemIndex) => itemIndex !== index && item.name === nextName)) {
      setMessage(`已经有顾客“${nextName}”，请使用其他名字`)
      return
    }

    const conflict = matchCustomerAlias(nextName, customers.filter((_, i) => i !== index))
    if (conflict.name || conflict.ambiguous) { setMessage('这个名称与其他顾客的发音重复，请修改后再保存'); return }
    const previousName = customer.name
    const list = customers.map((item, itemIndex) => itemIndex === index
      ? { ...item, name: nextName, phone: editPhone.trim() || undefined }
      : item)
    saveCustomers(list)
    setCustomers(list)

    if (previousName !== nextName) {
      setRecords(renameCustomerRecords(previousName, nextName))
      setHistoryLimits((limits) => {
        const nextLimits = { ...limits }
        if (nextLimits[previousName] !== undefined) {
          nextLimits[nextName] = nextLimits[previousName]
          delete nextLimits[previousName]
        }
        return nextLimits
      })
    }

    setEditingCustomer(null)
    setEditName('')
    setEditPhone('')
    setMessage(`✅ ${nextName}的资料已修改`)
  }

  function repay(index: number) {
    const amount = round(Number(pay[index]))
    const list = [...customers]
    const customer = list[index]
    if (!customer || !Number.isFinite(amount) || amount <= 0) return
    const actualPayment = Math.min(amount, customer.debt)
    if (actualPayment <= 0) return

    customer.debt = Math.max(0, round(customer.debt - actualPayment))
    saveCustomers(list)
    setCustomers(list)

    const inventory = loadInventory()
    inventory.income = round(inventory.income + actualPayment)
    inventory.profit = round(inventory.profit + actualPayment)
    saveInventory(inventory)
    saveRecord({
      type: 'income',
      date: currentRecordDate(),
      customer: customer.name,
      weight: 0,
      amount: actualPayment,
      paidAmount: actualPayment,
      costAmount: 0,
      profitAmount: actualPayment,
      note: '客户还款',
    })
    setRecords(loadRecords())
    setPay({ ...pay, [index]: '' })
    setMessage(`✅ ${customer.name}已还款RM${actualPayment.toFixed(2)}`)
  }

  function addDebt(index: number) {
    const amount = round(Number(newDebt[index]))
    const list = [...customers]
    const customer = list[index]
    if (!customer || !Number.isFinite(amount) || amount <= 0) {
      setMessage('请输入正确的新增欠款金额')
      return
    }

    customer.debt = round((customer.debt || 0) + amount)
    saveCustomers(list)
    setCustomers(list)
    saveRecord({
      type: 'debt',
      date: currentRecordDate(),
      customer: customer.name,
      weight: 0,
      amount,
      debtAmount: amount,
      paidAmount: 0,
      costAmount: 0,
      profitAmount: 0,
      note: '手动新增欠款',
    })
    setNewDebt({ ...newDebt, [index]: '' })
    setMessage(`✅ 已为${customer.name}新增欠款RM${amount.toFixed(2)}`)
  }

  return (
    <div>
      <h1>👤 客户管理</h1>
      <div className="customer-search-sticky">
      <input
        aria-label="搜索顾客"
        className="customer-search-input"
        inputMode="search"
        placeholder="🔎 搜索顾客名字或电话号码"
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      </div>
      {message && <p>{message}</p>}
      {customers.length === 0 && <p>暂无客户</p>}
      {customers.length > 0 && visibleCustomers.length === 0 && <p>找不到符合“{search.trim()}”的顾客</p>}

      {visibleCustomers.map(({ item, index }) => {
        const purchaseHistory = records.filter(
          (record) => record.type === 'sale' && record.customer === item.name && (record.weight > 0 || record.product === 'red_wine'),
        )
        const repaymentHistory = records.filter(
          (record) => record.type === 'income' && record.note === '客户还款' && record.customer === item.name,
        )
        const history = records.filter(
          (record) => record.customer === item.name && (
            (record.type === 'sale' && (record.weight > 0 || record.product === 'red_wine')) ||
            (record.type === 'income' && record.note === '客户还款')
          ),
        )
        const newestHistory = history.slice().reverse()
        const historyLimit = historyLimits[item.name] || 8
        const visibleHistory = newestHistory.slice(0, historyLimit)
        const totalWeight = purchaseHistory.reduce((sum, record) => sum + record.weight, 0)
        const totalRedWine = purchaseHistory.filter(record => record.product === 'red_wine').reduce((sum, record) => sum + (record.quantity || 0), 0)
        const totalSpend = purchaseHistory.reduce((sum, record) => sum + record.amount, 0)
        const salePaid = purchaseHistory.reduce(
          (sum, record) => sum + (record.paidAmount ?? Math.max(0, record.amount - (record.debtAmount || 0))),
          0,
        )
        const repaymentPaid = repaymentHistory.reduce((sum, record) => sum + record.amount, 0)
        const totalPaid = salePaid + repaymentPaid
        return (
          <details className="customer-card customer-card-collapsible" key={item.name}>
            <summary className="customer-list-summary">
              <span className="customer-list-identity">
                <strong>👤 {item.name}</strong>
                <small>{item.phone || '未填电话'} · {(item.voiceAliases || []).length > 0 ? `已录${item.voiceAliases?.length}个发音` : '未录发音'}</small>
              </span>
              <span className={`customer-list-debt${item.debt > 0 ? ' has-debt' : ''}`}>
                欠款 RM{item.debt.toFixed(2)}
              </span>
            </summary>
            <div className="customer-card-expanded">
              <div className="customer-edit-action-row">
                <button type="button" disabled={voiceListening} onClick={() => startCustomerEdit(index)}>✏️ 修改顾客</button>
                <button type="button" disabled={voiceListening} onClick={() => void recordPronunciation(item.name)}>🎙️ 录制发音</button>
                <button type="button" disabled={voiceListening} style={{background:'#b91c1c',color:'#fff'}} onClick={() => { setDeleteTarget(item.name); setDeleteMessage('') }}>🗑️ 删除顾客</button>
              </div>
              {deleteTarget === item.name && <section className="customer-edit-panel">
                <p>确定删除顾客「{item.name}」？电话号码及专属发音将删除，历史交易和库存金额保留。</p>
                {item.debt !== 0 ? <p>当前欠款 RM{item.debt.toFixed(2)}，请先结清再删除。</p> : <button type="button" disabled={voiceListening} style={{background:'#b91c1c',color:'#fff'}} onClick={() => confirmDeleteCustomer(item.name)}>确认删除</button>}
                <button type="button" onClick={() => { setDeleteTarget(null); setDeleteMessage('') }}>取消</button>
                {deleteMessage && <p>{deleteMessage}</p>}
              </section>}
              <section className="customer-voice-panel">
                {(item.voiceAliases || []).map(alias => <div key={alias}><span>🗣️ {alias}</span> <button type="button" disabled={voiceListening} onClick={() => removePronunciation(item.name, alias)}>删除</button></div>)}
                {voiceCustomer === item.name && <div>
                  <p>{voiceMessage}</p>
                  <input aria-label="发音识别结果" value={voiceSample} disabled={voiceListening} onChange={event => setVoiceSample(event.target.value)} placeholder="识别结果（可修改）" />
                  <button type="button" disabled={voiceListening || !voiceSample.trim()} onClick={() => savePronunciation(item.name)}>保存发音</button>
                  <button type="button" disabled={voiceListening} onClick={() => { setVoiceCustomer(null); setVoiceSample(''); setVoiceMessage('') }}>关闭</button>
                </div>}
              </section>
              {editingCustomer === index && (
                <div className="customer-edit-panel">
                  <input
                    aria-label="修改顾客名字"
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    placeholder="顾客名字"
                  />
                  <input
                    aria-label="修改顾客电话"
                    value={editPhone}
                    onChange={(event) => setEditPhone(event.target.value)}
                    placeholder="电话（可选）"
                    type="tel"
                  />
                  <button type="button" onClick={() => saveCustomerEdit(index)}>保存修改</button>
                  <button className="customer-edit-cancel-button" type="button" onClick={() => setEditingCustomer(null)}>取消</button>
                </div>
              )}
              <div className="customer-summary-grid">
                <span><small>购买</small>{totalWeight.toFixed(2)}G{totalRedWine > 0 ? ` · 红酒${totalRedWine}粒` : ''}</span>
                <span><small>消费</small>RM{totalSpend.toFixed(2)}</span>
                <span><small>已付</small>RM{totalPaid.toFixed(2)}</span>
                <strong><small>欠款</small>RM{item.debt.toFixed(2)}</strong>
              </div>
              <details className="customer-card-details">
                <summary>欠款操作</summary>
                <div className="customer-debt-add-row">
                  <input type="number" min="0" step="0.01" placeholder="新增欠款金额" value={newDebt[index] || ''} onChange={(event) => setNewDebt({ ...newDebt, [index]: event.target.value })} />
                  <button type="button" onClick={() => addDebt(index)}>新增</button>
                </div>
                {item.debt > 0 && (
                  <div className="customer-repay-row">
                    <input type="number" placeholder="还款金额" value={pay[index] || ''} onChange={(event) => setPay({ ...pay, [index]: event.target.value })} />
                    <button type="button" onClick={() => repay(index)}>还款</button>
                  </div>
                )}
              </details>
              <div className="customer-history-panel">
                <h4>购买 / 还款记录（{history.length}）</h4>
                {history.length === 0 ? (
                  <p>暂无购买或还款记录</p>
                ) : (
                  <>
                    {visibleHistory.map((record, recordIndex) => {
                      const isRepayment = record.type === 'income' && record.note === '客户还款'
                      const debtAmount = Math.max(0, record.debtAmount || 0)
                      return (
                        <p
                          className={`customer-history-row${
                            isRepayment
                              ? ' customer-history-repayment'
                              : debtAmount > 0
                                ? ' customer-history-debt'
                                : ''
                          }`}
                          key={`${record.date}-${recordIndex}`}
                        >
                          <span>{formatRecordDate(record.date)}</span>
                          <strong className="customer-history-value">
                            <span className="customer-history-main">
                              {isRepayment
                                ? `💳 还款 RM${record.amount.toFixed(2)}`
                                : `${record.product === 'red_wine' ? `红酒 ${record.quantity || 0}粒` : `${record.weight.toFixed(2)}G`} · RM${record.amount.toFixed(2)}`}
                            </span>
                            {!isRepayment && (
                              <small className="customer-history-status">
                                {debtAmount > 0 ? `欠款 RM${debtAmount.toFixed(2)}` : '已付清'}
                              </small>
                            )}
                          </strong>
                        </p>
                      )
                    })}
                    {historyLimit < newestHistory.length && (
                      <button
                        className="customer-history-more-button"
                        type="button"
                        onClick={() => setHistoryLimits((limits) => ({
                          ...limits,
                          [item.name]: Math.min((limits[item.name] || 8) + 8, newestHistory.length),
                        }))}
                      >
                        查看更早记录（剩余{newestHistory.length - historyLimit}笔）
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </details>
        )
      })}
      <details className="customer-manual-add">
        <summary>➕ 手动添加 / 更新客户</summary>
      <div className="customer-add-grid">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="客户名字" />
        <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="电话（可选）" type="tel" />
      </div>
      <button type="button" onClick={addCustomer}>➕ 添加 / 更新客户</button>
      </details>
    </div>
  )
}
