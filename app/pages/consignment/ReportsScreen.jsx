/* eslint-disable react/prop-types */
import { useState } from 'react';
import { CircleDollarSign, Download, Store, TrendingUp, Users } from 'lucide-react';
import Header from '../../components/consignment/Header';
import WhoTag, { isOnlineSeller } from '../../components/consignment/WhoTag';
import {
  PERIODS, csvValue, money, saleAmount, commissionRate, consignorEarning, dateWithinPeriod, isSold,
  paidToDate, recordedPayoutGroups, soldWithinPeriod,
} from '../../lib/consignmentHelpers';
import { labelCostOf } from '../../lib/earnings.js';
import { salesBuckets } from '../../lib/salesBuckets.js';
import '../../styles/consignment-dashboard.css';
import '../../styles/consignment-reports.css';

// Local, not shared: the summary needs section headings and blank rows that
// don't fit the headers+rows CSV helper in consignmentHelpers.js.
function downloadCsv(fileName, rows) {
  const csv = rows.map((row) => row.map(csvValue).join(',')).join('\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const sum = (list, value) => list.reduce((total, entry) => total + value(entry), 0);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const nameOf = (consignor) => [consignor?.firstName, consignor?.lastName].filter(Boolean).join(' ') || 'No consignor';
// Whole-dollar steps for the chart's side labels.
const shortMoney = (value) => `$${Math.round(value).toLocaleString('en-CA')}`;

function niceDate(value) {
  const date = new Date(`${String(value || '').slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
}

function niceTop(value) {
  if (value <= 0) return 100;
  const size = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 5, 10].map((step) => step * size).find((step) => step >= value);
}

function Metric({ icon: Icon, label, value, note }) {
  return (
    <div className="consignment-metric reports-metric">
      <div className="consignment-metric-icon"><Icon size={18} /></div>
      <div className="consignment-metric-label">{label}</div>
      <div className="consignment-metric-value">{value}</div>
      <div className="consignment-metric-note">{note}</div>
    </div>
  );
}

function SalesChart({ buckets }) {
  const top = niceTop(Math.max(...buckets.map((bucket) => bucket.total)));
  const every = Math.ceil(buckets.length / 8);
  return (
    <div className="reports-chart" role="group" aria-label="Sales over time">
      <div className="reports-chart-side" aria-hidden="true">
        <span>{shortMoney(top)}</span><span>{shortMoney(top / 2)}</span><span>$0</span>
      </div>
      <div className="reports-chart-plot">
        <div className="reports-chart-bars">
          {buckets.map((bucket) => (
            <div
              key={bucket.key}
              className="reports-chart-slot"
              role="img"
              tabIndex={bucket.count ? 0 : -1}
              aria-label={`${bucket.title}: ${money(bucket.total)}, ${plural(bucket.count, 'item')} sold`}
            >
              {bucket.total > 0 && <span className="reports-chart-bar" style={{ height: `${(bucket.total / top) * 100}%` }} />}
              <span className="reports-chart-tip"><strong>{money(bucket.total)}</strong>{bucket.title} · {plural(bucket.count, 'item')}</span>
            </div>
          ))}
        </div>
        <div className="reports-chart-labels" aria-hidden="true">
          {buckets.map((bucket, index) => (
            <span key={bucket.key}>{(buckets.length - 1 - index) % every === 0 ? bucket.label : ''}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function OwedGroup({ title, help, rows, waiting = false, onOpenConsignor, onStartPayout }) {
  return (
    <section className="consignment-card reports-card">
      <div className="reports-owed-head">
        <div>
          <h2>{title}</h2>
          <p>{help}</p>
        </div>
        <strong>{money(sum(rows, (row) => row.due))}</strong>
      </div>
      {rows.length === 0 && <p className="reports-empty">Nobody is owed anything here.</p>}
      {rows.map((row) => (
        <div className="reports-owed-row" key={row.consignor.id}>
          <div>
            <button type="button" className="reports-name" onClick={() => onOpenConsignor(row.consignor.id)}>{nameOf(row.consignor)}</button>
            <small>#{row.consignor.number} · {plural(row.sales.length, 'unpaid sale')} · oldest {niceDate(row.oldest)}</small>
          </div>
          <strong>{money(row.due)}</strong>
          {waiting
            ? <span className="reports-waiting">Waiting for delivery</span>
            : <button type="button" className="consignment-btn reports-pay" onClick={() => onStartPayout(row.consignor.id)}>Pay</button>}
        </div>
      ))}
    </section>
  );
}

export default function ReportsScreen({ items, consignors, onOpenConsignor, onStartPayout }) {
  const [period, setPeriod] = useState('month');
  const periodLabel = PERIODS.find((entry) => entry.value === period)?.label;
  const consignorById = Object.fromEntries(consignors.map((consignor) => [consignor.id, consignor]));
  const earned = (item) => consignorEarning(item, consignorById[item.consignorId]);
  // What the store keeps: the sale, less the consignor's share and any label
  // that came off that share (that money covers the label).
  const kept = (item) => saleAmount(item) - earned(item) - labelCostOf(item);

  const allSold = items.filter(isSold);
  const sold = allSold.filter((item) => soldWithinPeriod(item, period));
  const unpaid = allSold.filter((item) => !item.paidOut);
  const sales = sum(sold, saleAmount);
  const consignorShare = sum(sold, earned);
  const storeKept = sum(sold, kept);
  const labels = sum(sold, labelCostOf);
  const owed = sum(unpaid, earned);

  const paidItems = items.filter((item) => item.paidOut && dateWithinPeriod(item.payoutDate, period));
  const payouts = recordedPayoutGroups(paidItems);
  const paidOut = paidToDate(paidItems);

  const bySeller = consignors
    .map((consignor) => {
      const theirs = sold.filter((item) => item.consignorId === consignor.id);
      return { consignor, count: theirs.length, sales: sum(theirs, saleAmount), earned: sum(theirs, earned), kept: sum(theirs, kept) };
    })
    .filter((row) => row.count > 0)
    .sort((a, b) => b.sales - a.sales);

  const bestSellers = [...sold].sort((a, b) => saleAmount(b) - saleAmount(a)).slice(0, 5);

  const owedRows = consignors
    .map((consignor) => {
      const theirs = unpaid.filter((item) => item.consignorId === consignor.id);
      return { consignor, sales: theirs, due: sum(theirs, earned), oldest: theirs.map((item) => item.dateSold).filter(Boolean).sort()[0] };
    })
    .filter((row) => row.sales.length > 0)
    .sort((a, b) => b.due - a.due);

  const today = new Date().toISOString().slice(0, 10);

  function exportSales() {
    downloadCsv(`sales-${period}-${today}.csv`, [
      ['SKU', 'Item', 'Consignor', 'Type', 'Sale date', 'Sale price', 'Commission %', 'Shipping label', 'Consignor share', 'Store kept', 'Paid?', 'Order'],
      ...sold.map((item) => {
        const consignor = consignorById[item.consignorId];
        return [
          item.itemNumber, item.description, consignor ? nameOf(consignor) : '',
          isOnlineSeller(consignor) ? 'Online seller' : 'In-store', item.dateSold, saleAmount(item).toFixed(2),
          commissionRate(item, consignor), labelCostOf(item).toFixed(2), earned(item).toFixed(2), kept(item).toFixed(2),
          item.paidOut ? 'Paid' : 'Not paid', item.orderName,
        ];
      }),
    ]);
  }

  function exportPayouts() {
    downloadCsv(`payouts-${period}-${today}.csv`, [
      ['Payout ID', 'Consignor', 'Date', 'Method', 'Reference', 'Items', 'Amount paid', 'Manual adjustment'],
      ...payouts.map((payout) => [
        payout.payoutId, nameOf(consignorById[payout.consignorId]), payout.payoutDate, payout.payoutMethod, payout.payoutReference,
        payout.items.length, (payout.payoutTotal || sum(payout.items, (item) => Number(item.payoutAmount || 0))).toFixed(2),
        payout.payoutAdjustment.toFixed(2),
      ]),
    ]);
  }

  function exportSummary() {
    downloadCsv(`summary-${period}-${today}.csv`, [
      ['Summary', periodLabel],
      ['Sales', sales.toFixed(2)],
      ['Items sold', sold.length],
      ['Consignors earned', consignorShare.toFixed(2)],
      ['Shipping labels taken off payouts', labels.toFixed(2)],
      ['Your store kept', storeKept.toFixed(2)],
      ['Paid out', paidOut.toFixed(2)],
      ['Manual adjustments', sum(payouts, (payout) => payout.payoutAdjustment).toFixed(2)],
      ['Still owed today (all dates)', owed.toFixed(2)],
      [],
      ['Consignor #', 'Consignor', 'Type', 'Items sold', 'Sales', 'Their share', 'You kept'],
      ...bySeller.map((row) => [
        row.consignor.number, nameOf(row.consignor), isOnlineSeller(row.consignor) ? 'Online seller' : 'In-store',
        row.count, row.sales.toFixed(2), row.earned.toFixed(2), row.kept.toFixed(2),
      ]),
    ]);
  }

  return (
    <div className="reports-page">
      <Header
        eyebrow="Accounting"
        title="Reports"
        action={(
          <div className="consignment-dashboard-header-actions">
            <button type="button" className="consignment-dashboard-data-btn" onClick={exportSales}><Download size={15} /> Sales</button>
            <button type="button" className="consignment-dashboard-data-btn" onClick={exportPayouts}><Download size={15} /> Payouts</button>
            <button type="button" className="consignment-dashboard-data-btn" onClick={exportSummary}><Download size={15} /> Summary</button>
          </div>
        )}
      />
      <div className="consignment-body">
        <div className="consignment-dashboard-context">
          <p>Pick the dates. The downloads use the same dates.</p>
          <div className="consignment-date-tabs" aria-label="Report dates">
            {PERIODS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={period === option.value ? 'active' : ''}
                aria-pressed={period === option.value}
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="reports-metrics">
          <Metric icon={TrendingUp} label="Sales" value={money(sales)} note={`${plural(sold.length, 'item')} sold · ${periodLabel}`} />
          <Metric icon={Users} label="Consignors earned" value={money(consignorShare)} note={labels > 0 ? `After ${money(labels)} in shipping labels` : `Their share of sales · ${periodLabel}`} />
          <Metric icon={Store} label="Your store kept" value={money(storeKept)} note={`Your share of sales · ${periodLabel}`} />
          <Metric icon={CircleDollarSign} label="Still owed" value={money(owed)} note={`${plural(unpaid.length, 'unpaid sale')} · as of today`} />
        </div>

        <div className="reports-two wide-left">
          <section className="consignment-card reports-card">
            <h2>Sales over time</h2>
            {sold.length ? <SalesChart buckets={salesBuckets(sold, period, saleAmount)} /> : <p className="reports-empty">Nothing sold in these dates.</p>}
          </section>
          <section className="consignment-card reports-card">
            <h2>Top sales</h2>
            {bestSellers.length === 0 && <p className="reports-empty">Nothing sold in these dates.</p>}
            {bestSellers.map((item) => (
              <div className="reports-best" key={item.id}>
                <span>{item.description || item.itemNumber}<small>{nameOf(consignorById[item.consignorId])} · {niceDate(item.dateSold)}</small></span>
                <strong>{money(saleAmount(item))}</strong>
              </div>
            ))}
          </section>
        </div>

        <div className="reports-section-title">
          <h2>Who you owe</h2>
          <p>Everything unpaid as of today. Paid out in these dates: <strong>{money(paidOut)}</strong></p>
        </div>
        <div className="reports-two">
          <OwedGroup
            title="In-store consignors"
            help="You have the item, so you can pay as soon as it sells."
            rows={owedRows.filter((row) => !isOnlineSeller(row.consignor))}
            onOpenConsignor={onOpenConsignor}
            onStartPayout={onStartPayout}
          />
          <OwedGroup
            waiting
            title="Online sellers"
            help="They ship it, so they're paid after the buyer has it."
            rows={owedRows.filter((row) => isOnlineSeller(row.consignor))}
            onOpenConsignor={onOpenConsignor}
            onStartPayout={onStartPayout}
          />
        </div>

        <section className="consignment-card reports-card">
          <h2>Sales by consignor</h2>
          {bySeller.length === 0 ? <p className="reports-empty">Nothing sold in these dates.</p> : (
            <div className="reports-table-wrap">
              <table className="reports-table">
                <thead><tr><th>Consignor</th><th>Type</th><th>Items sold</th><th>Sales</th><th>Their share</th><th>You kept</th></tr></thead>
                <tbody>
                  {bySeller.map((row) => (
                    <tr key={row.consignor.id}>
                      <td><button type="button" className="reports-name" onClick={() => onOpenConsignor(row.consignor.id)}>#{row.consignor.number} {nameOf(row.consignor)}</button></td>
                      <td><WhoTag consignor={row.consignor} /></td>
                      <td>{row.count}</td><td>{money(row.sales)}</td><td>{money(row.earned)}</td><td>{money(row.kept)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
