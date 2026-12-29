import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid2,
  MenuItem,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, fmtCurrency, fmtQty, fmtUsd } from '../api/client';
import type { BatchStockView, ProductStockSummary } from '../types/inventory';

const CATEGORY_COLORS: Record<string, string> = {
  spices: '#d86a00',
  herbs: '#1e5c2b',
  pulses: '#1565c0',
  grains: '#6a1b9a',
  oils: '#00838f',
  other: '#546e7a',
};

const EXPIRY_COLORS: Record<string, string> = {
  ok: '#2e7d32',
  expiring_soon: '#d86a00',
  expired: '#c62828',
  no_expiry: '#546e7a',
};

const EXPIRY_LABELS: Record<string, string> = {
  ok: 'OK (>90d)',
  expiring_soon: 'Expiring ≤90d',
  expired: 'Expired',
  no_expiry: 'No Expiry',
};

const COUNTRY_COLORS = ['#1e5c2b', '#1565c0', '#b85c14', '#6a1b9a', '#00838f', '#c62828'];

function MetricCard({
  label,
  value,
  subtext,
  accent,
}: {
  label: string;
  value: string;
  subtext: string;
  accent: string;
}) {
  return (
    <Card variant="outlined" sx={{ height: '100%', borderLeft: `4px solid ${accent}` }}>
      <CardContent sx={{ py: 1.75, '&:last-child': { pb: 1.75 } }}>
        <Typography variant="caption" color="text.secondary" fontWeight={600}>
          {label}
        </Typography>
        <Typography variant="h5" fontWeight={700} sx={{ my: 0.35, color: accent }}>
          {value}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {subtext}
        </Typography>
      </CardContent>
    </Card>
  );
}

function ChartCard({
  title,
  subtitle,
  action,
  height = 290,
  empty,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  height?: number;
  empty?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="flex-start"
        spacing={1}
        sx={{ mb: 1.5 }}
      >
        <Box>
          <Typography variant="subtitle1" fontWeight={600} lineHeight={1.2}>
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="caption" color="text.secondary">
              {subtitle}
            </Typography>
          )}
        </Box>
        {action}
      </Stack>
      {empty ? (
        <Box
          sx={{
            height,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Typography variant="body2" color="text.secondary">
            No data available for the current filter.
          </Typography>
        </Box>
      ) : (
        <Box sx={{ width: '100%', height }}>{children}</Box>
      )}
    </Paper>
  );
}

function shortLabel(text: string, max = 20): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const monthIdx = Number(m) - 1;
  const names = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  if (!Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) return ym;
  return `${names[monthIdx]} ${y}`;
}

export function AnalyticsPage() {
  const [stockItems, setStockItems] = useState<ProductStockSummary[]>([]);
  const [batches, setBatches] = useState<BatchStockView[]>([]);
  const [movements, setMovements] = useState<Array<Record<string, string>>>([]);
  const [suppliers, setSuppliers] = useState<Array<Record<string, string>>>([]);
  const [exportsData, setExportsData] = useState<Array<Record<string, string>>>([]);

  const [categoryFilter, setCategoryFilter] = useState('');
  const [periodMode, setPeriodMode] = useState<'all' | 'yearly' | 'monthly'>('all');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [topMetric, setTopMetric] = useState<'value' | 'qty'>('value');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setErr('');
    try {
      const [stockRes, batchRes, movRes, supRes, expRes] = await Promise.all([
        api.stockSummary(),
        api.batchStock({ include_zero: false }),
        api.getReport('movements'),
        api.getReport('suppliers'),
        api.listExports(),
      ]);
      setStockItems(stockRes);
      setBatches(batchRes);
      setMovements(movRes);
      setSuppliers(supRes);
      setExportsData(expRes);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load analytics data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredBatches = useMemo(() => {
    if (!categoryFilter) return batches;
    return batches.filter((b) => b.category === categoryFilter);
  }, [batches, categoryFilter]);

  const filteredStock = useMemo(() => {
    if (!categoryFilter) return stockItems;
    return stockItems.filter((s) => s.category === categoryFilter);
  }, [stockItems, categoryFilter]);

  const allowedSkus = useMemo(
    () => new Set(filteredStock.map((s) => s.sku)),
    [filteredStock],
  );

  // Derive available years and months from movements + exports timestamps.
  const { availableYears, availableMonths } = useMemo(() => {
    const years = new Set<string>();
    const months = new Set<string>();
    for (const r of [...movements, ...exportsData]) {
      const ts = r.timestamp || '';
      if (ts.length >= 4) years.add(ts.slice(0, 4));
      if (ts.length >= 7) months.add(ts.slice(0, 7));
    }
    return {
      availableYears: Array.from(years).sort((a, b) => b.localeCompare(a)),
      availableMonths: Array.from(months).sort((a, b) => b.localeCompare(a)),
    };
  }, [movements, exportsData]);

  // Keep selectedYear / selectedMonth defaulted to the latest available period.
  useEffect(() => {
    if (!selectedYear && availableYears.length > 0) {
      setSelectedYear(availableYears[0]);
    }
  }, [availableYears, selectedYear]);

  useEffect(() => {
    if (!selectedMonth && availableMonths.length > 0) {
      setSelectedMonth(availableMonths[0]);
    }
  }, [availableMonths, selectedMonth]);

  const activePeriodLabel =
    periodMode === 'monthly' && selectedMonth
      ? formatMonthLabel(selectedMonth)
      : periodMode === 'yearly' && selectedYear
        ? selectedYear
        : 'All time';

  const matchesPeriod = (timestamp: string | undefined): boolean => {
    const ts = timestamp || '';
    if (periodMode === 'yearly' && selectedYear) return ts.startsWith(selectedYear);
    if (periodMode === 'monthly' && selectedMonth) return ts.startsWith(selectedMonth);
    return true;
  };

  const filteredMovements = useMemo(() => {
    return movements.filter(
      (m) => (!categoryFilter || allowedSkus.has(m.sku)) && matchesPeriod(m.timestamp),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movements, categoryFilter, allowedSkus, periodMode, selectedYear, selectedMonth]);

  const filteredExports = useMemo(() => {
    return exportsData.filter(
      (e) => (!categoryFilter || allowedSkus.has(e.sku)) && matchesPeriod(e.timestamp),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportsData, categoryFilter, allowedSkus, periodMode, selectedYear, selectedMonth]);

  // KPI calculations
  const kpis = useMemo(() => {
    const inventoryCost = filteredBatches.reduce(
      (sum, b) => sum + Number(b.current_qty) * Number(b.cost_price),
      0,
    );
    const totalQty = filteredStock.reduce((sum, s) => sum + Number(s.total_qty), 0);
    const sellableQty = filteredStock.reduce((sum, s) => sum + Number(s.sellable_qty), 0);
    const sellablePct = totalQty > 0 ? (sellableQty / totalQty) * 100 : 100;
    const totalExportUsd = filteredExports.reduce(
      (sum, e) => sum + (Number(e.amount_usd) || 0),
      0,
    );
    const exportCountries = new Set(
      filteredExports.map((e) => e.ship_to_country).filter(Boolean),
    ).size;

    const purchaseCount = filteredMovements.filter((m) => m.type === 'purchase').length;
    const saleCount = filteredMovements.filter((m) => m.type === 'sale').length;

    return {
      inventoryCost,
      sellablePct,
      totalQty,
      expiredQty: totalQty - sellableQty,
      movementCount: filteredMovements.length,
      purchaseCount,
      saleCount,
      totalExportUsd,
      exportCountries,
    };
  }, [filteredBatches, filteredStock, filteredMovements, filteredExports]);

  // Chart 1: Purchases vs sales trend (monthly for All/Yearly, daily for Monthly)
  const movementTrend = useMemo(() => {
    const sliceLen = periodMode === 'monthly' ? 10 : 7;
    const map = new Map<string, { label: string; purchases: number; sales: number; adjustments: number }>();
    for (const m of filteredMovements) {
      const key = (m.timestamp || '').slice(0, sliceLen);
      if (!key) continue;
      const entry = map.get(key) ?? {
        label: key,
        purchases: 0,
        sales: 0,
        adjustments: 0,
      };
      const qty = Math.abs(Number(m.qty) || 0);
      if (m.type === 'purchase') entry.purchases += qty;
      else if (m.type === 'sale') entry.sales += qty;
      else entry.adjustments += Number(m.qty) || 0;
      map.set(key, entry);
    }
    return Array.from(map.values())
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((item) => ({
        ...item,
        displayLabel: periodMode === 'monthly' ? item.label.slice(8, 10) : formatMonthLabel(item.label),
      }));
  }, [filteredMovements, periodMode]);

  // Chart 2: Inventory value by category (donut)
  const categoryData = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of filteredBatches) {
      const val = Number(b.current_qty) * Number(b.cost_price);
      map.set(b.category, (map.get(b.category) ?? 0) + val);
    }
    return Array.from(map.entries())
      .map(([cat, value]) => ({
        key: cat,
        name: cat.charAt(0).toUpperCase() + cat.slice(1),
        value: Math.round(value * 100) / 100,
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredBatches]);

  // Chart 3: Batch expiry health (qty & count)
  const expiryHealth = useMemo(() => {
    const order = ['ok', 'expiring_soon', 'expired', 'no_expiry'];
    const map = new Map<string, { status: string; label: string; qty: number; batches: number }>();
    for (const key of order) {
      map.set(key, { status: key, label: EXPIRY_LABELS[key], qty: 0, batches: 0 });
    }
    for (const b of filteredBatches) {
      const entry = map.get(b.expiry_status);
      if (!entry) continue;
      entry.qty += Number(b.current_qty) || 0;
      entry.batches += 1;
    }
    return order.map((key) => map.get(key)!).filter((x) => x.batches > 0 || x.qty > 0);
  }, [filteredBatches]);

  // Chart 4: Top 8 products by stock value or qty
  const topProducts = useMemo(() => {
    const valueBySku = new Map<string, number>();
    for (const b of filteredBatches) {
      valueBySku.set(
        b.sku,
        (valueBySku.get(b.sku) ?? 0) + Number(b.current_qty) * Number(b.cost_price),
      );
    }
    const items = filteredStock
      .map((s) => ({
        name: shortLabel(s.name, 22),
        fullName: s.name,
        category: s.category,
        value: Math.round((valueBySku.get(s.sku) ?? 0) * 100) / 100,
        qty: Number(s.sellable_qty) || 0,
      }))
      .filter((x) => (topMetric === 'value' ? x.value > 0 : x.qty > 0))
      .sort((a, b) => (topMetric === 'value' ? b.value - a.value : b.qty - a.qty))
      .slice(0, 8);
    return items.reverse();
  }, [filteredBatches, filteredStock, topMetric]);

  // Chart 5: Stock value by supplier
  const supplierData = useMemo(() => {
    if (!categoryFilter) {
      return suppliers
        .map((s) => ({
          name: shortLabel(s.name, 18),
          fullName: s.name,
          value: Math.round((Number(s.stock_value_at_cost) || 0) * 100) / 100,
        }))
        .filter((s) => s.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 8);
    }
    const map = new Map<string, number>();
    for (const b of filteredBatches) {
      const val = Number(b.current_qty) * Number(b.cost_price);
      map.set(b.supplier_name, (map.get(b.supplier_name) ?? 0) + val);
    }
    return Array.from(map.entries())
      .map(([name, val]) => ({
        name: shortLabel(name, 18),
        fullName: name,
        value: Math.round(val * 100) / 100,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [suppliers, filteredBatches, categoryFilter]);

  // Chart 6: Exports by country (USD)
  const exportsByCountry = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of filteredExports) {
      const country = e.ship_to_country || 'Unknown';
      map.set(country, (map.get(country) ?? 0) + (Number(e.amount_usd) || 0));
    }
    return Array.from(map.entries())
      .map(([country, usd]) => ({
        country,
        usd: Math.round(usd * 100) / 100,
      }))
      .sort((a, b) => b.usd - a.usd);
  }, [filteredExports]);

  if (loading && batches.length === 0) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Stack spacing={2.5}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        justifyContent="space-between"
        alignItems={{ md: 'center' }}
        spacing={1.5}
      >
        <Typography variant="body2" color="text.secondary">
          Visual overview of stock health, movement trends, suppliers, and global exports.
        </Typography>
        <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
          <ToggleButtonGroup
            size="small"
            exclusive
            value={periodMode}
            onChange={(_, next: 'all' | 'yearly' | 'monthly' | null) => {
              if (next) setPeriodMode(next);
            }}
          >
            <ToggleButton value="all">All Time</ToggleButton>
            <ToggleButton value="yearly">Yearly</ToggleButton>
            <ToggleButton value="monthly">Monthly</ToggleButton>
          </ToggleButtonGroup>

          {periodMode === 'yearly' && (
            <TextField
              size="small"
              select
              label="Year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              sx={{ minWidth: 105 }}
            >
              {availableYears.map((yr) => (
                <MenuItem key={yr} value={yr}>
                  {yr}
                </MenuItem>
              ))}
            </TextField>
          )}

          {periodMode === 'monthly' && (
            <TextField
              size="small"
              select
              label="Month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              sx={{ minWidth: 135 }}
            >
              {availableMonths.map((ym) => (
                <MenuItem key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </MenuItem>
              ))}
            </TextField>
          )}

          <TextField
            size="small"
            select
            label="Category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            sx={{ minWidth: 145 }}
          >
            <MenuItem value="">All categories</MenuItem>
            <MenuItem value="spices">Spices</MenuItem>
            <MenuItem value="herbs">Herbs</MenuItem>
            <MenuItem value="pulses">Pulses</MenuItem>
            <MenuItem value="grains">Grains</MenuItem>
            <MenuItem value="oils">Oils</MenuItem>
            <MenuItem value="other">Other</MenuItem>
          </TextField>
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={() => void loadAll()}
            disabled={loading}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {periodMode !== 'all' && (
        <Typography variant="caption" color="text.secondary">
          Showing movements &amp; exports for <strong>{activePeriodLabel}</strong>. Inventory value, category, expiry, top products, and supplier charts reflect current live stock on hand.
        </Typography>
      )}

      {err && <Alert severity="error">{err}</Alert>}

      {/* KPI Strip */}
      <Grid2 container spacing={2}>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <MetricCard
            label="Inventory Value (at Cost)"
            value={fmtCurrency(kpis.inventoryCost)}
            subtext={`${filteredBatches.length} active batch(es)`}
            accent="#1e5c2b"
          />
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <MetricCard
            label="Sellable Stock Health"
            value={`${kpis.sellablePct.toFixed(1)}%`}
            subtext={`${fmtQty(kpis.expiredQty)} expired unit(s)`}
            accent={kpis.sellablePct >= 90 ? '#2e7d32' : '#d86a00'}
          />
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <MetricCard
            label={`Stock Movements (${activePeriodLabel})`}
            value={String(kpis.movementCount)}
            subtext={`${kpis.purchaseCount} purchases · ${kpis.saleCount} sales`}
            accent="#1565c0"
          />
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <MetricCard
            label={`Export Value (${activePeriodLabel})`}
            value={fmtUsd(kpis.totalExportUsd)}
            subtext={`${kpis.exportCountries} destination country(s)`}
            accent="#6a1b9a"
          />
        </Grid2>
      </Grid2>

      {/* Row 1: Movement Trend + Value by Category */}
      <Grid2 container spacing={2}>
        <Grid2 size={{ xs: 12, lg: 8 }}>
          <ChartCard
            title={
              periodMode === 'monthly'
                ? `Daily Purchases vs Sales — ${activePeriodLabel}`
                : `Monthly Purchases vs Sales — ${activePeriodLabel}`
            }
            subtitle={
              periodMode === 'monthly'
                ? 'Day-by-day inflows compared to outflows (units)'
                : 'Inflows compared to outflows by month (units)'
            }
            empty={movementTrend.length === 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={movementTrend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e8e4" />
                <XAxis dataKey="displayLabel" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip
                  labelFormatter={(val) =>
                    periodMode === 'monthly' && selectedMonth
                      ? `${selectedMonth}-${val}`
                      : String(val)
                  }
                  formatter={(value: unknown) => fmtQty(Number(value))}
                />
                <Legend />
                <Bar dataKey="purchases" name="Purchases" fill="#1e5c2b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="sales" name="Sales & Exports" fill="#b85c14" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid2>

        <Grid2 size={{ xs: 12, lg: 4 }}>
          <ChartCard
            title="Inventory Value by Category"
            subtitle="Share of stock value at cost (₹)"
            empty={categoryData.length === 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={58}
                  outerRadius={92}
                  paddingAngle={3}
                >
                  {categoryData.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={CATEGORY_COLORS[entry.key] ?? '#607d8b'}
                    />
                  ))}
                </Pie>
                <Tooltip formatter={(value: unknown) => fmtCurrency(Number(value))} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid2>
      </Grid2>

      {/* Row 2: Expiry Health + Top Products */}
      <Grid2 container spacing={2}>
        <Grid2 size={{ xs: 12, lg: 5 }}>
          <ChartCard
            title="Batch Expiry Health (Units)"
            subtitle="Compare safe stock vs expiring ≤90d vs expired"
            empty={expiryHealth.length === 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={expiryHealth} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e8e4" />
                <XAxis dataKey="label" fontSize={11} />
                <YAxis fontSize={12} />
                <Tooltip formatter={(value: unknown) => `${fmtQty(Number(value))} units`} />
                <Bar dataKey="qty" name="Units" radius={[4, 4, 0, 0]}>
                  {expiryHealth.map((entry) => (
                    <Cell
                      key={entry.status}
                      fill={EXPIRY_COLORS[entry.status] ?? '#607d8b'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid2>

        <Grid2 size={{ xs: 12, lg: 7 }}>
          <ChartCard
            title="Top 8 Products on Hand"
            subtitle={topMetric === 'value' ? 'Ranked by stock value at cost (₹)' : 'Ranked by sellable units'}
            empty={topProducts.length === 0}
            action={
              <ToggleButtonGroup
                size="small"
                exclusive
                value={topMetric}
                onChange={(_, val: 'value' | 'qty' | null) => {
                  if (val) setTopMetric(val);
                }}
              >
                <ToggleButton value="value">₹ Value</ToggleButton>
                <ToggleButton value="qty">Qty</ToggleButton>
              </ToggleButtonGroup>
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topProducts}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e8e4" />
                <XAxis type="number" fontSize={12} />
                <YAxis type="category" dataKey="name" width={145} fontSize={11} />
                <Tooltip
                  formatter={(value: unknown) =>
                    topMetric === 'value'
                      ? fmtCurrency(Number(value))
                      : `${fmtQty(Number(value))} units`
                  }
                />
                <Bar
                  dataKey={topMetric}
                  name={topMetric === 'value' ? 'Value (₹)' : 'Sellable Qty'}
                  radius={[0, 4, 4, 0]}
                >
                  {topProducts.map((entry, idx) => (
                    <Cell
                      key={`${entry.name}-${idx}`}
                      fill={CATEGORY_COLORS[entry.category] ?? '#1e5c2b'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid2>
      </Grid2>

      {/* Row 3: Stock Value by Supplier + Exports by Country (USD) */}
      <Grid2 container spacing={2}>
        <Grid2 size={{ xs: 12, lg: 7 }}>
          <ChartCard
            title="Stock Value by Supplier (₹)"
            subtitle="Active inventory value at cost per distributor"
            empty={supplierData.length === 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={supplierData} margin={{ top: 8, right: 16, left: 8, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e8e4" />
                <XAxis dataKey="name" fontSize={10} angle={-18} textAnchor="end" interval={0} height={46} />
                <YAxis fontSize={12} />
                <Tooltip formatter={(value: unknown) => fmtCurrency(Number(value))} />
                <Bar dataKey="value" name="Stock Value (₹)" fill="#1565c0" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid2>

        <Grid2 size={{ xs: 12, lg: 5 }}>
          <ChartCard
            title={`Exports by Country (${activePeriodLabel})`}
            subtitle="Outbound shipment value per destination (USD)"
            empty={exportsByCountry.length === 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={exportsByCountry} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e8e4" />
                <XAxis dataKey="country" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip formatter={(value: unknown) => fmtUsd(Number(value))} />
                <Bar dataKey="usd" name="Export Value (USD)" radius={[4, 4, 0, 0]}>
                  {exportsByCountry.map((entry, idx) => (
                    <Cell
                      key={entry.country}
                      fill={COUNTRY_COLORS[idx % COUNTRY_COLORS.length]}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid2>
      </Grid2>
    </Stack>
  );
}
