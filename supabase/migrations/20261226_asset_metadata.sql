-- Quote currency is metadata. Holdings and transaction monetary fields remain SAR.
ALTER TABLE public.user_stocks
  ADD COLUMN IF NOT EXISTS market text NOT NULL DEFAULT 'saudi',
  ADD COLUMN IF NOT EXISTS asset_type text NOT NULL DEFAULT 'stock',
  ADD COLUMN IF NOT EXISTS quote_symbol text,
  ADD COLUMN IF NOT EXISTS quote_currency text NOT NULL DEFAULT 'SAR';

ALTER TABLE public.holdings
  ADD COLUMN IF NOT EXISTS market text NOT NULL DEFAULT 'saudi',
  ADD COLUMN IF NOT EXISTS asset_type text NOT NULL DEFAULT 'stock',
  ADD COLUMN IF NOT EXISTS quote_symbol text,
  ADD COLUMN IF NOT EXISTS quote_currency text NOT NULL DEFAULT 'SAR';

UPDATE public.user_stocks
SET market = 'global', asset_type = 'etf', quote_symbol = 'VWRA.L',
    quote_currency = 'USD', sector = 'صناديق أسهم عالمية'
WHERE upper(ticker) = 'VWRA';

UPDATE public.holdings
SET market = 'global', asset_type = 'etf', quote_symbol = 'VWRA.L',
    quote_currency = 'USD', sector = 'صناديق أسهم عالمية'
WHERE upper(ticker) = 'VWRA';
