# Global assets in Tharwa

VWRA is a planned global equity ETF with a 30% stock target. Its exchange code is
VWRA on the London Stock Exchange, Yahoo symbol VWRA.L, and quote currency USD.
The global equity ETF sector is separate from Saudi operating sectors. ETF
targets and ETF-only sectors are exempt from the 25% operating-sector cap.

The portfolio, transaction prices, cost basis, target budget, and performance
series remain in SAR. `quote_currency` describes the provider's native quote.
`update-prices` converts native quotes to SAR with an observed currency pair.
If a quote or exchange rate is missing or inconsistent, it leaves the stored
price unchanged. Price history uses dated FX observations; missing FX history
produces an explicit error for that symbol.

The user stock catalog stores `market`, `asset_type`, `quote_symbol`, and
`quote_currency`. Holding metadata follows the catalog during transaction
recomputation. The migration also backfills existing VWRA rows. ETF fund facts
are shown when Yahoo returns them. Missing fund data remains marked unavailable.

An accumulating ETF does not pay its income out as cash. The decision engine
does not run company dividend-coverage and dividend-cut rules against it.
The geographic split counts the ETF at its portfolio weight. The displayed
number of holdings counts the ETF as one instrument and does not claim to
measure its internal company count.
