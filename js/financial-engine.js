/* Shared calculations. Dates are Saudi market calendar dates (YYYY-MM-DD). */
const FinancialEngine = (() => {
  const DAY = 86400000;
  const number = v => (typeof v !== 'number' && typeof v !== 'string') ||
    (typeof v === 'string' && !v.trim()) || !Number.isFinite(Number(v)) ? null : Number(v);
  const date = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  const shiftYear = (v, years) => {
    const end = new Date(v);
    const month = end.getUTCMonth();
    end.setUTCFullYear(end.getUTCFullYear() + years);
    if (end.getUTCMonth() !== month) end.setUTCDate(0);
    return end.toISOString().slice(0, 10);
  };
  const sum = (rows, project) => rows.map(project).reduce((total, value) => total + value, 0);
  const active = rows => rows?.filter(r => !r.is_archived);
  function status(value, { reconciled = false, disputed = false, provisional = false } = {}) {
    if (disputed) return 'unreconciled';
    if (value == null) return 'incomplete';
    if (reconciled) return 'approved';
    return provisional ? 'provisional' : 'calculated';
  }
  function quote(holding, asOf) {
    const marketDay = holding?.price_as_of;
    const value = number(holding?.current_price);
    if (!(value > 0) || !date(marketDay) || !date(asOf)) return { value: null, reason: 'undated' };
    const age = (Date.parse(asOf) - Date.parse(marketDay)) / DAY;
    if (age < 0 || age > 7) return { value: null, reason: age < 0 ? 'future' : 'stale', marketDay };
    if (holding.currency && holding.currency !== 'SAR') return { value: null, reason: 'currency', marketDay };
    return { value, marketDay, fetchedAt: holding.price_updated_at ?? null, reason: null };
  }
  function marketWeights(holdings, asOf) {
    const priced = (holdings || []).map(h => ({ ...h, shares: number(h.shares), price: quote(h, asOf).value }));
    if (!Array.isArray(holdings) || priced.some(h => !(h.shares > 0) || h.price == null)) return null;
    const total = sum(priced, h => h.shares * h.price);
    if (!(total > 0)) return null;
    return { total, byTicker: Object.fromEntries(priced.map(h => [h.ticker, h.shares * h.price / total * 100])) };
  }
  const metric = (values, source, from, through) => {
    const known = values.filter(v => number(v) !== null);
    const coverage = values.length ? known.length / values.length : 0;
    const subtotal = known.length ? sum(known, Number) : null;
    const value = coverage === 1 ? subtotal : null;
    return { value, status: status(value), subtotal, coverage, source, from, through };
  };
  const verified = (r, asOf) => r.verification === 'verified' && r.source_url &&
    date(r.observed_on) && r.observed_on <= asOf;
  function evidence(rows, ticker, asOf) {
    return (rows || []).filter(r => r.ticker === ticker && verified(r, asOf));
  }
  function covers(rows, from, through) {
    // Coverage marks an independently reviewed, continuous interval, even when empty.
    let cursor = Date.parse(from);
    for (const r of [...rows].sort((a, b) => a.period_from.localeCompare(b.period_from))) {
      if (Date.parse(r.period_from) > cursor) break;
      cursor = Math.max(cursor, Date.parse(r.period_through) + DAY);
    }
    return cursor > Date.parse(through);
  }
  function restate(dps, basis, asOf, events) {
    return events.filter(a => a.effective_date > basis && a.effective_date <= asOf)
      .reduce((v, a) => v * Number(a.old_shares) / Number(a.new_shares), dps);
  }
  function ledger(transactions, asOf) {
    const rows = active(transactions);
    if (!rows) return null;
    const valid = rows.every(t => date(t.date) && t.ticker && ['buy', 'sell', 'grant'].includes(t.type) &&
      number(t.shares) > 0 && number(t.total) !== null && number(t.total) >= 0);
    if (!valid) return null;
    const batches = new Map();
    for (const trade of rows.filter(t => t.date <= asOf)) {
      const key = trade.date + ':' + trade.ticker;
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push(trade);
    }
    const orderAmbiguities = [];
    const unknownCost = new Set();
    const ordered = [];
    const positions = {};
    const oversells = [];
    const mismatches = [];
    function checkTrade(t) {
      const shares = Number(t.shares), total = Number(t.total);
      if (t.type === 'grant') {
        if (total !== 0) mismatches.push({ ...t, expected: 0, difference: total });
        return;
      }
      const parts = [t.price, t.commission, t.vat].map(number);
      const expected = parts.includes(null) ? null : shares * parts[0] +
        (t.type === 'buy' ? 1 : -1) * (parts[1] + parts[2]);
      if (expected === null || Math.abs(total - expected) > 0.010000001)
        mismatches.push({ ...t, expected, difference: expected === null ? null : total - expected });
    }
    function processTrade(t, p) {
      if (p.shares === null) return;
      const shares = Number(t.shares), total = Number(t.total);
      if (t.type === 'grant') p.shares += shares;
      else if (t.type === 'buy') {
        p.shares += shares;
        p.cost += total;
      } else {
        if (shares > p.shares + 1e-8) {
          oversells.push(t);
          unknownCost.add(t.ticker);
          p.shares = p.cost = p.realized = null;
          return;
        }
        const sold = Math.min(shares, p.shares);
        const cost = p.shares > 0 ? p.cost * sold / p.shares : 0;
        p.realized += total * sold / shares - cost;
        p.cost -= cost;
        p.shares -= sold;
      }
    }
    const timestamp = t => {
      if (!t.execution_order_source || !/(?:Z|[+-]\d\d:\d\d)$/.test(t.executed_at || '')) return null;
      const ms = Date.parse(t.executed_at);
      return Number.isFinite(ms) && new Date(ms + 3 * 3600000).toISOString().slice(0, 10) === t.date ? ms : null;
    };
    const sequence = t => t.execution_order_source && Number.isSafeInteger(number(t.broker_sequence))
      ? number(t.broker_sequence) : null;
    const orderKey = (batch, readKey) => {
      const keys = batch.map(readKey);
      return keys.includes(null) || new Set(keys).size !== batch.length ? null : readKey;
    };
    for (const [, batch] of [...batches].sort(([a], [b]) => a.localeCompare(b))) {
      const { ticker, date: tradeDate } = batch[0];
      const p = positions[ticker] ||= { shares: 0, cost: 0, realized: 0 };
      const openingShares = p.shares;
      const sold = sum(batch.filter(t => t.type === 'sell'), t => Number(t.shares));
      const acquired = sum(batch.filter(t => t.type !== 'sell'), t => Number(t.shares));
      const mixed = sold > 0 && acquired > 0;
      const allOneSource = !!batch[0].execution_order_source &&
        batch.every(t => t.execution_order_source === batch[0].execution_order_source);
      const byTime = mixed ? orderKey(batch, timestamp) : null;
      const bySequence = mixed && allOneSource ? orderKey(batch, sequence) : null;
      const disputed = byTime && bySequence &&
        batch.some((a, i) => batch.slice(i + 1).some(b =>
          Math.sign(byTime(a) - byTime(b)) !== Math.sign(bySequence(a) - bySequence(b))));
      const by = disputed ? null : byTime || bySequence;
      const trades = by ? [...batch].sort((a, b) => by(a) - by(b)) : batch;
      ordered.push(...trades);
      trades.forEach(checkTrade);
      if (mixed && !by) {
        orderAmbiguities.push({ ticker, date: tradeDate, sharesCertain: openingShares != null && sold <= openingShares });
        unknownCost.add(ticker);
      }
      if (!unknownCost.has(ticker)) trades.forEach(t => processTrade(t, p));
      else {
        // Preserve the arithmetic share balance only when every ordering could settle.
        if (openingShares != null && sold > openingShares + acquired + 1e-8) {
          oversells.push(...trades.filter(t => t.type === 'sell'));
        } else if (openingShares != null && by) {
          const scratch = { shares: openingShares, cost: 0, realized: 0 };
          trades.forEach(t => processTrade(t, scratch));
          p.shares = scratch.shares;
        }
        p.shares = p.shares === null || openingShares === null || (mixed && !by && sold > openingShares) ||
          sold > openingShares + acquired + 1e-8 ? null : openingShares + acquired - sold;
        if (p.shares != null && p.shares < 0) p.shares = null;
        p.cost = p.realized = null;
      }
    }
    return { positions, ordered, oversells, mismatches, orderAmbiguities };
  }
  function externalRows(cashflows, asOf) {
    const flows = active(cashflows);
    if (!flows || flows.some(r => !date(r.date) || number(r.amount) === null || Number(r.amount) < 0 ||
      !['deposit', 'withdrawal'].includes(r.type))) return null;
    return flows.filter(r => r.date <= asOf);
  }
  function actualRows(dividends) {
    const rows = active(dividends);
    return rows && rows.every(r => date(r.date) && number(r.amount) !== null &&
      Number(r.amount) >= 0 && (r.currency == null || r.currency === 'SAR')) ? rows : null;
  }
  function holdingCost(h, book) {
    const shares = number(h.shares), avg = number(h.avg_price);
    const recorded = shares > 0 && avg > 0 ? shares * avg : null;
    const position = book?.positions[h.ticker];
    const ledgerCost = position?.cost ?? null;
    const difference = recorded !== null && ledgerCost !== null ? recorded - ledgerCost : null;
    const disputed = book?.oversells.some(t => t.ticker === h.ticker) ||
      (position?.shares != null && Math.abs(position.shares - shares) > 1e-6) ||
      (difference !== null && Math.abs(difference) > 0.01);
    const value = !disputed && difference !== null && ledgerCost > 0 ? ledgerCost : null;
    return { value, recorded, ledger: ledgerCost, difference, status: status(value, { disputed }) };
  }
  function reconcile({ holdings, transactions, cashflows, dividends, cash, openingCash, asOf }) {
    const book = ledger(transactions, asOf);
    const flows = externalRows(cashflows, asOf);
    const actual = actualRows(dividends);
    const byTicker = new Map((holdings || []).map(h => [h.ticker, h]));
    const holdingDiffs = !book || !holdings ? null :
      [...new Set([...byTicker.keys(), ...Object.keys(book.positions)])].map(ticker => {
        const h = byTicker.get(ticker), p = book.positions[ticker] || { shares: 0, cost: 0 };
        const shares = h ? number(h.shares) : 0;
        const avg = h ? number(h.avg_price) : 0;
        return { ticker, shares: shares == null || p.shares == null ? null : shares - p.shares,
          cost: shares == null || avg == null || p.cost == null ? null : shares * avg - p.cost };
      }).filter(r => r.shares == null || r.cost == null || Math.abs(r.shares) > 1e-6 || Math.abs(r.cost) > 0.01);
    const unsettledTrade = book && (book.oversells.length > 0 || book.orderAmbiguities.some(a => !a.sharesCertain));
    const net = !book || unsettledTrade || !flows || !actual ? null :
      sum(flows, r => Number(r.amount) * (r.type === 'deposit' ? 1 : -1)) +
      sum(book.ordered, r => r.type === 'grant' ? 0 : Number(r.total) * (r.type === 'buy' ? -1 : 1)) +
      sum(actual.filter(r => r.date <= asOf), r => Number(r.amount));
    return {
      holdingDiffs, bookCost: book && Object.values(book.positions).every(p => p.cost !== null)
        ? sum(Object.values(book.positions), p => p.cost) : null,
      orderAmbiguities: book?.orderAmbiguities ?? null,
      transactionMismatches: book?.mismatches ?? null, oversells: book?.oversells ?? null,
      cash: { recorded: number(cash), opening: number(openingCash), net,
        status: status(net === null || number(cash) === null ? null : net, {
          disputed: unsettledTrade || !!book?.mismatches.length || (net !== null && number(cash) !== null &&
            Math.abs(Number(cash) - net - (number(openingCash) ?? 0)) > 0.01), provisional: true }),
        implied: net === null ? null : net + (number(openingCash) ?? 0),
        difference: net === null || number(cash) === null ? null : Number(cash) - net - (number(openingCash) ?? 0),
        assumedZeroOpening: number(openingCash) === null },
    };
  }
  function portfolioXirr({ holdings, cash, cashflows, opening, asOf, solve, accounting, brokerVerified = false }) {
    const flows = externalRows(cashflows, asOf);
    const usable = holdings?.filter(h => number(h.shares) > 0 && quote(h, asOf).value !== null);
    const coverage = holdings?.length ? usable.length / holdings.length : (holdings ? 1 : 0);
    const terminal = coverage === 1 && number(cash) !== null ?
      sum(usable, h => Number(h.shares) * Number(h.current_price)) + Number(cash) : null;
    const openingCash = number(opening?.cash);
    const openingInvestments = number(opening?.investments);
    const from = date(opening?.date) && opening.date < asOf ? opening.date : null;
    const beginning = from && openingCash !== null && openingInvestments !== null && openingInvestments >= 0
      ? openingCash + openingInvestments : null;
    const result = { value: null, status: 'incomplete', coverage: 0, terminal, beginning, from,
      priceCoverage: coverage, source: 'portfolio_audit_evidence, cashflow_entries, holdings, portfolio_cash', through: asOf };
    if (!flows || beginning === null || terminal === null || typeof solve !== 'function') return result;
    const dated = new Map();
    const add = (day, amount) => dated.set(day, (dated.get(day) || 0) + amount);
    // The opening snapshot is the balance before any movements on its date.
    if (beginning !== 0) add(from, -beginning);
    flows.filter(r => r.date >= from).forEach(r => add(r.date, Number(r.amount) * (r.type === 'deposit' ? -1 : 1)));
    add(asOf, terminal);
    const points = [...dated].sort(([a], [b]) => a.localeCompare(b))
      .filter(([, amount]) => amount !== 0).map(([day, amount]) => ({ date: new Date(day), amount }));
    if (points.length < 2) return result;
    const changes = points.slice(1).filter((p, i) => Math.sign(p.amount) !== Math.sign(points[i].amount)).length;
    if (changes === 0) return result;
    if (changes > 1) {
      // Look for multiple economically distinct roots in the solver's domain.
      // A sign scan cannot rule out an even-multiplicity root or tightly spaced roots.
      const first = points[0].date;
      const npv = logFactor => sum(points, p => p.amount * Math.exp(-logFactor * (p.date - first) / (365 * DAY)));
      const left = Math.log(0.0001), right = Math.log(101);
      let crossings = 0, sign = 0;
      for (let step = 0; step <= 2048; step++) {
        const next = Math.sign(npv(left + (right - left) * step / 2048));
        if (!next) continue;
        if (sign && next !== sign) crossings++;
        sign = next;
      }
      if (crossings !== 1) return { ...result, rootStatus: 'ambiguous-or-unresolved' };
      result.rootStatus = 'one-crossing-in-tested-range';
    }
    const rate = number(solve(points));
    if (rate === null || rate <= -100) return result;
    const initial = points[0].date;
    const residual = sum(points, p => p.amount / (1 + rate / 100) ** ((p.date - initial) / (365 * DAY)));
    const tolerance = Math.max(0.01, sum(points, p => Math.abs(p.amount)) * 1e-10);
    result.npvResidual = residual;
    result.npvTolerance = tolerance;
    if (!Number.isFinite(residual) || Math.abs(residual) > tolerance)
      return { ...result, rootStatus: 'npv-residual' };
    const difference = number(accounting?.cash?.difference);
    result.value = rate;
    result.coverage = 1;
    result.status = status(rate, { disputed: accounting?.cash?.status === 'unreconciled' ||
      !!accounting?.oversells?.length || (difference !== null && Math.abs(difference) > 0.01),
      reconciled: brokerVerified && difference !== null && !accounting.cash.assumedZeroOpening &&
        number(accounting.cash.opening) === openingCash && Math.abs(difference) <= 0.01 &&
        accounting?.holdingDiffs?.length === 0 && accounting?.transactionMismatches?.length === 0 &&
        accounting?.oversells?.length === 0 && accounting?.orderAmbiguities?.length === 0 &&
        changes === 1,
      provisional: true });
    return result;
  }
  function distributionEntitlements({ holdings, transactions, dividends, companyDividends, companyActions, coverage, transactionCoverage, asOf }) {
    const held = new Set((holdings || []).map(h => h.ticker));
    for (const t of active(transactions) || []) held.add(t.ticker);
    const marks = coverage || [];
    const announcements = (companyDividends || []).filter(d => held.has(d.ticker) &&
      verified(d, asOf) && d.kind === 'payment' && d.status === 'announced' && d.announced_on <= asOf);
    const future = [], receivables = [], unresolved = [], settled = [], entitlements = [];
    const receipts = actualRows(dividends)?.filter(r => r.date <= asOf && Number(r.amount) > 0);
    for (const item of announcements) {
      const cutoff = date(item.eligible_on) ? item.eligible_on : date(item.ex_on)
        ? new Date(Date.parse(item.ex_on) - DAY).toISOString().slice(0, 10) : null;
      if (cutoff && cutoff > asOf) { future.push(item); continue; }
      const proven = Array.isArray(transactions) && transactionCoverage?.verified === true && transactionCoverage?.opening_positions_zero === true &&
        transactionCoverage?.source_url && date(transactionCoverage.from) && date(transactionCoverage.through) &&
        cutoff && transactionCoverage.from <= cutoff && transactionCoverage.through >= cutoff &&
        (transactions || []).every(t => t.is_archived || t.date >= transactionCoverage.from);
      const badDates = !date(item.share_basis_on) || (date(item.ex_on) && item.ex_on <= cutoff);
      const collisionDays = [cutoff, item.ex_on].filter(Boolean);
      const actionsKnown = Array.isArray(companyActions) && cutoff &&
        covers(evidence(marks, item.ticker, asOf).filter(r => r.kind === 'actions'), cutoff,
          date(item.ex_on) && item.ex_on <= asOf ? item.ex_on : cutoff);
      const collision = (companyActions || []).some(a => a.ticker === item.ticker &&
        a.verification !== 'rejected' && (collisionDays.includes(a.effective_date) ||
          (a.effective_date > item.share_basis_on && a.effective_date < cutoff))) ||
        (transactions || []).some(t => t.ticker === item.ticker && !t.is_archived &&
          t.type === 'grant' && collisionDays.includes(t.date));
      const book = proven && !badDates && actionsKnown && !collision && item.share_basis_on <= cutoff
        ? ledger(transactions.filter(t => t.ticker === item.ticker), cutoff) : null;
      const shares = book && !book.oversells.length && !book.orderAmbiguities.some(a => !a.sharesCertain)
        ? (book.positions[item.ticker] ? book.positions[item.ticker].shares : 0) : null;
      const amount = shares !== null && number(item.dps) >= 0 && number(item.dps) !== null ? shares * Number(item.dps) : null;
      if (amount === null) unresolved.push({ ...item, reason: collision ? 'capital-action-at-entitlement' : 'unverified-entitlement' });
      else entitlements.push({ ...item, shares, amount, entitlement_on: cutoff });
    }
    for (const item of entitlements) {
      if (item.amount === 0) continue;
      const related = receipts?.filter(r => r.ticker === item.ticker && r.date >= item.entitlement_on);
      const exact = related?.filter(r => r.date === item.paid_on && Math.abs(Number(r.amount) - item.amount) < 0.005);
      const claims = (companyDividends || []).filter(r => r.ticker === item.ticker && r.kind === 'payment' &&
        r.paid_on === item.paid_on && (!r.announced_on || r.announced_on <= asOf) && r.verification !== 'rejected' &&
        ['paid', 'announced'].includes(r.status));
      if (exact?.length === 1 && claims.length === 1) {
        settled.push({ ...item, receipt_id: exact[0].id ?? null, received_on: exact[0].date });
      } else if (!receipts || related.length || !date(item.paid_on) || item.paid_on <= asOf) {
        unresolved.push({ ...item, reason: 'receipt-reconciliation-pending' });
      } else receivables.push(item);
    }
    const universeKnown = Array.isArray(transactions) && transactionCoverage?.verified === true &&
      transactionCoverage.opening_positions_zero === true && transactionCoverage.through >= asOf &&
      date(transactionCoverage.from) && !!transactionCoverage.source_url &&
      transactions.every(t => t.is_archived || (date(t.date) && t.date >= transactionCoverage.from));
    const coveredTickers = [...held].filter(ticker => universeKnown && Array.isArray(companyDividends) &&
      covers(evidence(marks, ticker, asOf).filter(r => r.kind === 'announcements'), asOf, asOf) &&
      !companyDividends.some(r => r.ticker === ticker && r.kind === 'payment' && r.verification === 'pending' &&
        (!r.announced_on || r.announced_on <= asOf)) && !unresolved.some(r => r.ticker === ticker));
    const m = metric([...held].map(ticker => coveredTickers.includes(ticker)
      ? sum(receivables.filter(r => r.ticker === ticker), r => r.amount) : null), 'company_dividends + transactions + dividends', asOf, asOf);
    return { ...m, verifiedSubtotal: receivables.length ? sum(receivables, r => r.amount) : null,
      receivables, future, unresolved, settled };
  }
  function calculate({ holdings, planned = [], transactions, dividends, companyDividends, companyActions, coverage, transactionCoverage, asOf }) {
    if (!date(asOf)) throw new TypeError('An ISO market date is required');
    const ttmFrom = shiftYear(asOf, -1);
    const futureEnd = shiftYear(asOf, 1);
    const actual = actualRows(dividends);
    const yearFrom = asOf.slice(0, 4) + '-01-01';
    const lastYear = shiftYear(yearFrom, -1);
    const priorEnd = shiftYear(asOf, -1);
    const book = ledger(transactions, asOf);
    const received = (from, through) => actual && sum(actual.filter(d => d.date >= from && d.date <= through), d => Number(d.amount));
    const yoy = (current, prior) => current == null || prior == null || prior <= 0 ? null : 100 * (current / prior - 1);
    const describe = h => {
      const tk = h.ticker, shares = number(h.shares);
      const usable = shares > 0 && (h.currency == null || h.currency === 'SAR');
      const divs = evidence(companyDividends, tk, asOf);
      const allDivs = (companyDividends || []).filter(r => r.ticker === tk && r.verification === 'pending');
      const actions = evidence(companyActions, tk, asOf);
      const marks = evidence(coverage, tk, asOf);
      const actionCovered = (from) => Array.isArray(companyActions) &&
        covers(marks.filter(r => r.kind === 'actions'), from, asOf) &&
        !(companyActions || []).some(a => a.ticker === tk && a.verification === 'pending' &&
          a.effective_date > from && a.effective_date <= asOf);
      const covered = (from, to, kind) => Array.isArray(companyDividends) &&
        covers(marks.filter(r => r.kind === kind), from, to) &&
        !allDivs.some(r => (r.paid_on || r.announced_on) >= from && (r.paid_on || r.announced_on) <= to);
      const adjust = d => actionCovered(d.share_basis_on) ? restate(Number(d.dps), d.share_basis_on, asOf, actions) : null;
      const annual = (from, to, regularOnly) => {
        if (!covered(from, to, 'payments') || !actionCovered(from)) return null;
        const events = divs.filter(d => d.kind === 'payment' && d.status === 'paid' && d.paid_on > from && d.paid_on <= to &&
          (!regularOnly || d.distribution_type === 'regular'));
        const amounts = events.map(adjust);
        return amounts.includes(null) ? null : sum(amounts, Number);
      };
      const ttmDps = annual(ttmFrom, asOf, false);
      const observedPayments = divs.filter(d => d.kind === 'payment' && d.status === 'paid' &&
        d.paid_on > ttmFrom && d.paid_on <= asOf && number(d.dps) !== null);
      const normalizedObserved = observedPayments.map(adjust).filter(v => v !== null);
      // A reviewed annual run-rate is valid only inside its policy validity interval.
      const applicable = d => d.kind === 'forward' && d.period_from <= asOf && d.period_through >= asOf;
      const plans = divs.filter(applicable);
      const forwardDps = plans.length === 1 && !allDivs.some(d => d.kind === 'forward' &&
        applicable(d)) ? adjust(plans[0]) : null;
      const currentRegular = annual(ttmFrom, asOf, true);
      const byYear = {};
      const growth = Object.fromEntries([1, 3, 5, 10].map(years => {
        const old = annual(shiftYear(ttmFrom, -years), shiftYear(asOf, -years), true);
        byYear[years] = old;
        return [years, old > 0 && currentRegular !== null ? ((currentRegular / old) ** (1 / years) - 1) * 100 : null];
      }));
      const changedOn = divs.filter(d => d.kind === 'payment' || d.kind === 'forward')
        .map(d => [d.announced_on, d.observed_on].filter(date).sort().at(-1)).filter(Boolean).sort().at(-1);
      const price = quote(h, asOf);
      const costCheck = holdingCost(h, book);
      return { ticker: tk, name: h.name || tk, shares, forwardDps, ttmDps, growth, currentRegular, byYear,
        changedOn, price, observedTtm: observedPayments.length ? {
          count: observedPayments.length, rawDps: sum(observedPayments, d => Number(d.dps)),
          comparableCount: normalizedObserved.length,
          comparableIncome: usable && normalizedObserved.length ? sum(normalizedObserved, Number) * shares : null,
          lastObservedOn: observedPayments.map(d => d.observed_on).sort().at(-1),
        } : null,
        evidence: {
          payments: divs.filter(d => d.kind === 'payment').map(d => ({
            id: d.event_key, url: d.source_url, updated: d.source_updated_at, publishedOn: d.source_published_on,
            observedOn: d.observed_on, from: d.period_from,
            through: d.period_through, status: d.verification, paymentDate: d.paid_on,
          })),
          forward: plans.map(d => ({ id: d.event_key, url: d.source_url, updated: d.source_updated_at,
            from: d.period_from, through: d.period_through, status: d.verification })),
          actions: actions.map(a => ({ id: a.event_key, url: a.source_url, updated: a.source_updated_at,
            effective: a.effective_date, status: a.verification })),
        },
        forward: usable && forwardDps !== null ? forwardDps * shares : null,
        ttm: usable && ttmDps !== null ? ttmDps * shares : null,
        market: usable && price.value !== null ? shares * price.value : null,
        cost: usable ? costCheck.value : null, costCheck,
      };
    };
    const rows = (holdings || []).filter(h => number(h.shares) !== 0).map(describe);
    const held = new Set(rows.map(r => r.ticker));
    const plannedRows = planned.filter(h => !held.has(h.ticker)).map(h => describe({ ...h, shares: 0 }));
    const m = (field, source, from, through) => metric(rows.map(r => r[field]), source, from, through);
    const ttm = m('ttm', 'company_dividends + company_actions', ttmFrom, asOf);
    const forward = m('forward', 'company_dividends + company_actions', asOf, futureEnd);
    const ratio = (income, denom) => {
      const value = income.value !== null && denom.value > 0 ? income.value / denom.value * 100 : null;
      return { ...income, value, status: status(value), subtotal: null,
        coverage: Math.min(income.coverage, denom.coverage), source: income.source + ' + holdings' };
    };
    const yoc = income => {
      const metric = ratio(income, m('cost'));
      return { ...metric, source: income.source + ' + holdings + transactions',
        status: status(metric.value, { disputed: rows.some(r => r.costCheck.status === 'unreconciled') }) };
    };
    const entitlements = distributionEntitlements({ holdings, transactions, dividends, companyDividends, companyActions, coverage, transactionCoverage, asOf });
    return { rows, plannedRows, entitlements, metrics: {
      received: metric([received('0001-01-01', asOf)], 'dividends', null, asOf),
      announced: entitlements,
      ttm, forward,
      ttmYield: ratio(ttm, m('market')), forwardYield: ratio(forward, m('market')),
      ttmYoc: yoc(ttm), forwardYoc: yoc(forward),
      dpsGrowth: Object.fromEntries([1, 3, 5, 10].map(years => {
        const eligible = rows.filter(r => r.growth[years] !== null && r.market !== null);
        const weight = sum(eligible, r => r.market);
        const pct = weight > 0 ? sum(eligible, r => r.growth[years] * r.market) / weight : null;
        const value = eligible.length === rows.length ? pct : null;
        return [years, { value, status: status(value), subtotal: pct,
          coverage: rows.length ? eligible.length / rows.length : 0,
          source: 'company_dividends + company_actions + holdings (current market weights)',
          from: shiftYear(ttmFrom, -years), through: asOf }];
      })),
      fixedHoldingsGrowth: Object.fromEntries([1, 3, 5, 10].map(years => {
        const eligible = rows.filter(r => r.shares > 0 && r.currentRegular !== null && r.byYear[years] !== null);
        const previous = sum(eligible, r => r.shares * r.byYear[years]);
        const value = rows.length && eligible.length === rows.length && previous > 0
          ? ((sum(eligible, r => r.shares * r.currentRegular) / previous) ** (1 / years) - 1) * 100 : null;
        return [years, { value, status: status(value), coverage: rows.length ? eligible.length / rows.length : 0,
          source: 'company_dividends + company_actions + fixed shares', from: shiftYear(ttmFrom, -years), through: asOf }];
      })),
      personalGrowth: metric([yoy(received(yearFrom, asOf), received(lastYear, priorEnd))], 'dividends (YTD YoY)', yearFrom, asOf),
    } };
  }
  function companyReview(reviews, ticker, asOf) {
    const candidate = (reviews || []).filter(r => r.ticker === ticker && date(r.observed_on) &&
      date(r.period_through) && r.period_through <= r.observed_on && r.observed_on <= asOf &&
      r.verification !== 'rejected').sort((a, b) => b.period_through.localeCompare(a.period_through))[0];
    if (!candidate || !verified(candidate, asOf))
      return { sustainability: 'incomplete', valuation: 'incomplete' };
    return candidate;
  }
  function realizedPnl(book) {
    const values = book && Object.values(book.positions).map(p => p.realized);
    return values && !book.oversells.length && values.every(v => v !== null) ? sum(values, Number) : null;
  }
  function valuationVersion(inputs) {
    if (!inputs || typeof inputs !== 'object') return null;
    const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
    return JSON.stringify(canonical(inputs));
  }
  function sustainabilityStatus(review, row) {
    return ['pass', 'watch', 'fail'].includes(review?.sustainability) &&
      (!row?.changedOn || row.changedOn <= review.observed_on) ? review.sustainability : 'incomplete';
  }
  function valuationApproved(review, row, context = {}) {
    return review?.valuation === 'verified' && row?.price?.value != null &&
      date(review.valid_until) && date(context.asOf) && review.valid_until >= context.asOf &&
      !!context.valuation && !!review.valuation_id && String(context.valuation.id) === review.valuation_id &&
      String(context.valuation.date) === review.valuation_date &&
      review.valuation_inputs === valuationVersion(context.valuation.inputs);
  }
  function mayAllocate(review, row, context = {}) {
    return sustainabilityStatus(review, row) === 'pass' && valuationApproved(review, row, context) &&
      number(row?.ttmDps) > 0 && number(row?.forwardDps) > 0 &&
      context.weightAllowed === true && context.deferredExit === false;
  }
  function safetyMargin(fair, price) {
    return number(fair) > 0 && number(price) > 0 ? (fair - price) / fair * 100 : null;
  }
  function riskRatios(growth, periods, scale, riskFreeForSpan) {
    if (periods.length < 2 || !periods.every(Number.isFinite) || !(scale > 0)) return null;
    const mean = sum(periods, Number) / periods.length;
    const volatility = Math.sqrt(sum(periods, r => (r - mean) ** 2) / (periods.length - 1) * scale);
    const downside = Math.sqrt(sum(periods, r => Math.min(0, r) ** 2) / periods.length * scale);
    return { volatility, downside, sharpe: volatility > 1e-9 ? (growth - riskFreeForSpan) / volatility : null,
      sortino: downside > 1e-9 ? growth / downside : null }; // MAR = 0 for both Sortino terms.
  }
  function monthlyReturns(index, asOf) {
    const byMonth = new Map();
    for (const point of index) {
      if (!date(point.date) || point.date > asOf || !(point.idx > 0)) continue;
      const month = point.date.slice(0, 7);
      const end = new Date(point.date);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      if (end.toISOString().slice(0, 10) > asOf || end.getTime() - Date.parse(point.date) > 7 * DAY) continue;
      if (!byMonth.has(month) || point.date > byMonth.get(month).date) byMonth.set(month, point);
    }
    const points = [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date));
    const ordinal = v => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7));
    if (points.some((p, i) => i && ordinal(p.date) !== ordinal(points[i - 1].date) + 1)) return null;
    return points.slice(1).map((p, i) => p.idx / points[i].idx - 1);
  }
  function monthlyRisk(periods, annualRiskFree) {
    if (!periods?.length || annualRiskFree <= -1) return null;
    const mean = sum(periods, Number) / periods.length;
    return riskRatios(mean * 12, periods, 12, ((1 + annualRiskFree) ** (1 / 12) - 1) * 12);
  }
  return { calculate, ledger, reconcile, portfolioXirr, number, companyReview, mayAllocate, safetyMargin,
    holdingCost, sustainabilityStatus, valuationApproved,
    riskRatios, monthlyReturns, monthlyRisk, quote, marketWeights, valuationVersion, status, realizedPnl };
})();
if (typeof module !== 'undefined') module.exports = FinancialEngine;
