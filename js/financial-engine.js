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
  const metric = (values, source, from, through) => {
    const known = values.filter(v => number(v) !== null);
    const coverage = values.length ? known.length / values.length : 0;
    const subtotal = known.length ? sum(known, Number) : null;
    return { value: coverage === 1 ? subtotal : null, subtotal, coverage, source, from, through };
  };
  const verified = (r, asOf) => r.verification === 'verified' && r.source_url &&
    date(r.observed_on) && r.observed_on <= asOf && !!r.source_updated_at;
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
    const ordered = rows.filter(t => t.date <= asOf).sort((a, b) =>
      a.date.localeCompare(b.date) || ({ buy: 0, grant: 1, sell: 2 }[a.type] - { buy: 0, grant: 1, sell: 2 }[b.type]) ||
      String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
      String(a.id || '').localeCompare(String(b.id || '')));
    const positions = {};
    const oversells = [];
    const mismatches = [];
    for (const t of ordered) {
      const p = positions[t.ticker] ||= { shares: 0, cost: 0, realized: 0 };
      const shares = Number(t.shares), total = Number(t.total);
      if (t.type === 'grant') {
        p.shares += shares;
        if (total !== 0) mismatches.push({ ...t, expected: 0, difference: total });
        continue;
      }
      const parts = [t.price, t.commission, t.vat].map(number);
      const expected = parts.includes(null) ? null : shares * parts[0] +
        (t.type === 'buy' ? 1 : -1) * (parts[1] + parts[2]);
      if (expected === null || Math.abs(total - expected) > 0.010000001)
        mismatches.push({ ...t, expected, difference: expected === null ? null : total - expected });
      if (t.type === 'buy') {
        p.shares += shares;
        p.cost += total;
      } else {
        if (shares > p.shares + 1e-8) oversells.push(t);
        const sold = Math.min(shares, p.shares);
        const cost = p.shares > 0 ? p.cost * sold / p.shares : 0;
        p.realized += total * sold / shares - cost;
        p.cost -= cost;
        p.shares -= sold;
      }
    }
    return { positions, ordered, oversells, mismatches };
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
        return { ticker, shares: shares == null ? null : shares - p.shares,
          cost: shares == null || avg == null ? null : shares * avg - p.cost };
      }).filter(r => r.shares == null || r.cost == null || Math.abs(r.shares) > 1e-6 || Math.abs(r.cost) > 0.01);
    const net = !book || !flows || !actual ? null :
      sum(flows, r => Number(r.amount) * (r.type === 'deposit' ? 1 : -1)) +
      sum(book.ordered, r => r.type === 'grant' ? 0 : Number(r.total) * (r.type === 'buy' ? -1 : 1)) +
      sum(actual.filter(r => r.date <= asOf), r => Number(r.amount));
    return {
      holdingDiffs, bookCost: book ? sum(Object.values(book.positions), p => p.cost) : null,
      transactionMismatches: book?.mismatches ?? null, oversells: book?.oversells ?? null,
      cash: { recorded: number(cash), opening: number(openingCash), net,
        implied: net === null ? null : net + (number(openingCash) ?? 0),
        difference: net === null || number(cash) === null ? null : Number(cash) - net - (number(openingCash) ?? 0),
        assumedZeroOpening: number(openingCash) === null },
    };
  }
  function portfolioXirr({ holdings, cash, cashflows, asOf, solve, priceMaxAge = 7 }) {
    const flows = externalRows(cashflows, asOf);
    const usable = holdings?.filter(h => number(h.shares) > 0 && number(h.current_price) > 0 &&
      (h.currency == null || h.currency === 'SAR') && (!Number.isFinite(priceMaxAge) ||
        (h.price_updated_at && Date.parse(h.price_updated_at) >= Date.parse(asOf) - priceMaxAge * DAY &&
          h.price_updated_at.slice(0, 10) <= asOf)));
    const coverage = holdings?.length ? usable.length / holdings.length : (holdings ? 1 : 0);
    const terminal = coverage === 1 && number(cash) !== null ?
      sum(usable, h => Number(h.shares) * Number(h.current_price)) + Number(cash) : null;
    const result = { value: null, coverage: 0, terminal,
      priceCoverage: coverage, source: 'cashflow_entries, holdings, portfolio_cash', through: asOf };
    if (!flows?.length || terminal === null || typeof solve !== 'function') return result;
    const dated = new Map();
    const add = (day, amount) => dated.set(day, (dated.get(day) || 0) + amount);
    flows.forEach(r => add(r.date, Number(r.amount) * (r.type === 'deposit' ? -1 : 1)));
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
    result.value = number(solve(points));
    if (result.value !== null) result.coverage = 1;
    return result;
  }
  function calculate({ holdings, transactions, dividends, companyDividends, companyActions, coverage, asOf }) {
    if (!date(asOf)) throw new TypeError('An ISO market date is required');
    const ttmFrom = shiftYear(asOf, -1);
    const futureEnd = shiftYear(asOf, 1);
    const actual = actualRows(dividends);
    const yearFrom = asOf.slice(0, 4) + '-01-01';
    const lastYear = shiftYear(yearFrom, -1);
    const priorEnd = shiftYear(asOf, -1);
    const received = (from, through) => actual && sum(actual.filter(d => d.date >= from && d.date <= through), d => Number(d.amount));
    const yoy = (current, prior) => current == null || prior == null || prior <= 0 ? null : 100 * (current / prior - 1);
    const rows = (holdings || []).filter(h => number(h.shares) !== 0).map(h => {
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
      // A reviewed annual run-rate is valid only inside its policy validity interval.
      const applicable = d => d.kind === 'forward' && d.period_from <= asOf && d.period_through >= asOf;
      const plans = divs.filter(applicable);
      const forwardDps = plans.length === 1 && !allDivs.some(d => d.kind === 'forward' &&
        applicable(d)) ? adjust(plans[0]) : null;
      const announced = divs.filter(d => d.kind === 'payment' && d.announced_on <= asOf &&
        (!d.paid_on || d.paid_on > asOf) && d.status === 'announced');
      const entitlement = announced.map(d => {
        if (!date(d.ex_on) || d.ex_on > asOf || d.share_basis_on >= d.ex_on) return null;
        const held = ledger(transactions, new Date(Date.parse(d.ex_on) - DAY).toISOString().slice(0, 10));
        return held && !held.oversells.length ? Number(d.dps) * (held.positions[tk]?.shares ?? 0) : null;
      });
      const currentRegular = annual(ttmFrom, asOf, true);
      const growth = Object.fromEntries([1, 3, 5, 10].map(years => {
        const old = annual(shiftYear(ttmFrom, -years), shiftYear(asOf, -years), true);
        return [years, old > 0 && currentRegular !== null ? ((currentRegular / old) ** (1 / years) - 1) * 100 : null];
      }));
      return { ticker: tk, name: h.name || tk, shares, forwardDps, ttmDps, growth,
        announcedEvents: announced,
        evidence: {
          payments: divs.filter(d => d.kind === 'payment').map(d => ({
            id: d.event_key, url: d.source_url, updated: d.source_updated_at, from: d.period_from,
            through: d.period_through, status: d.verification, paymentDate: d.paid_on,
          })),
          forward: plans.map(d => ({ id: d.event_key, url: d.source_url, updated: d.source_updated_at,
            from: d.period_from, through: d.period_through, status: d.verification })),
          actions: actions.map(a => ({ id: a.event_key, url: a.source_url, updated: a.source_updated_at,
            effective: a.effective_date, status: a.verification })),
        },
        announced: usable && covered(asOf, asOf, 'announcements') && !entitlement.includes(null) ? sum(entitlement, Number) : null,
        forward: usable && forwardDps !== null ? forwardDps * shares : null,
        ttm: usable && ttmDps !== null ? ttmDps * shares : null,
        market: usable && number(h.current_price) > 0 ? shares * Number(h.current_price) : null,
        cost: usable && number(h.avg_price) > 0 ? shares * Number(h.avg_price) : null,
      };
    });
    const m = (field, source, from, through) => metric(rows.map(r => r[field]), source, from, through);
    const ttm = m('ttm', 'company_dividends + company_actions', ttmFrom, asOf);
    const forward = m('forward', 'company_dividends + company_actions', asOf, futureEnd);
    const ratio = (income, denom) => ({ ...income,
      value: income.value !== null && denom.value > 0 ? income.value / denom.value * 100 : null,
      subtotal: null, coverage: Math.min(income.coverage, denom.coverage),
      source: income.source + ' + holdings' });
    return { rows, metrics: {
      received: metric([received('0001-01-01', asOf)], 'dividends', null, asOf),
      announced: m('announced', 'company_dividends + transactions', asOf, null),
      ttm, forward,
      ttmYield: ratio(ttm, m('market')), forwardYield: ratio(forward, m('market')),
      ttmYoc: ratio(ttm, m('cost')), forwardYoc: ratio(forward, m('cost')),
      dpsGrowth: Object.fromEntries([1, 3, 5, 10].map(years => {
        const eligible = rows.filter(r => r.growth[years] !== null && r.market !== null);
        const weight = sum(eligible, r => r.market);
        const pct = weight > 0 ? sum(eligible, r => r.growth[years] * r.market) / weight : null;
        return [years, { value: eligible.length === rows.length ? pct : null, subtotal: pct,
          coverage: rows.length ? eligible.length / rows.length : 0,
          source: 'company_dividends + company_actions + holdings (current market weights)',
          from: shiftYear(ttmFrom, -years), through: asOf }];
      })),
      personalGrowth: metric([yoy(received(yearFrom, asOf), received(lastYear, priorEnd))], 'dividends (YTD YoY)', yearFrom, asOf),
    } };
  }
  function companyReview(reviews, ticker, asOf) {
    const candidate = (reviews || []).filter(r => r.ticker === ticker && r.observed_on <= asOf &&
      r.verification !== 'rejected').sort((a, b) => b.period_through.localeCompare(a.period_through))[0];
    if (!candidate || !verified(candidate, asOf) || candidate.valid_until < asOf)
      return { sustainability: 'incomplete', valuation: 'incomplete' };
    return candidate;
  }
  function mayAllocate(review, portfolioRow) {
    return ['pass', 'watch'].includes(review?.sustainability) &&
      review.valuation === 'verified' && portfolioRow?.ttmDps != null;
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
  return { calculate, ledger, reconcile, portfolioXirr, number, companyReview, mayAllocate, safetyMargin, riskRatios };
})();
if (typeof module !== 'undefined') module.exports = FinancialEngine;
