import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Collapse,
  Divider,
  Grid2,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import PrintIcon from '@mui/icons-material/Print';
import RefreshIcon from '@mui/icons-material/Refresh';
import {
  ApiError,
  api,
  fmtCurrency,
  fmtQty,
  fmtUsd,
  generateRequestId,
} from '../api/client';
import type {
  ExportPreviewResult,
  ExportResult,
  ProductStockSummary,
} from '../types/inventory';

const COMMON_COUNTRIES = [
  'USA',
  'Germany',
  'United Kingdom',
  'Netherlands',
  'UAE',
  'Canada',
  'France',
  'Australia',
  'Japan',
  'Singapore',
];

interface DraftExportLine {
  key: string;
  sku: string;
  qty: string;
  unit_price_usd: string;
}

interface ShipmentGroup {
  shipment: string;
  ship_to_country: string;
  customer_name: string;
  date: string;
  fx_rate: number;
  total_qty: number;
  total_usd: number;
  total_inr: number;
  rows: Array<Record<string, string>>;
}

function emptyExportLine(): DraftExportLine {
  return {
    key: generateRequestId('eline'),
    sku: '',
    qty: '',
    unit_price_usd: '',
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function printShipmentSummary(group: ShipmentGroup) {
  const win = window.open('', '_blank', 'width=860,height=700');
  if (!win) return;

  const bodyRows = group.rows
    .map((r) => {
      const qty = Number(r.qty) || 0;
      const amountUsd = Number(r.amount_usd) || 0;
      const unitUsd = qty > 0 ? amountUsd / qty : 0;
      return `
        <tr>
          <td>${escapeHtml(r.product_name || r.sku)}<br/><small style="color:#666">${escapeHtml(r.sku)}</small></td>
          <td style="font-family:monospace">${escapeHtml(r.batch_no)}</td>
          <td>${escapeHtml(r.expiry_date || 'No expiry')}</td>
          <td style="text-align:right">${escapeHtml(fmtQty(qty))} ${escapeHtml(r.unit || '')}</td>
          <td style="text-align:right">${escapeHtml(fmtUsd(unitUsd))}</td>
          <td style="text-align:right;font-weight:600">${escapeHtml(fmtUsd(amountUsd))}</td>
        </tr>`;
    })
    .join('');

  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Export Summary - ${escapeHtml(group.shipment)}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 28px; color: #1b1f1c; }
          h1 { margin: 0 0 4px; color: #1e5c2b; font-size: 22px; }
          .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; margin: 20px 0; padding: 14px; background: #f3f6f2; border-radius: 8px; }
          .label { font-size: 11px; text-transform: uppercase; color: #555; }
          .value { font-size: 14px; font-weight: 600; margin-top: 2px; }
          table { width: 100%; border-collapse: collapse; margin-top: 16px; }
          th, td { border-bottom: 1px solid #ddd; padding: 9px 10px; text-align: left; font-size: 13px; }
          th { background: #1e5c2b; color: #fff; font-weight: 600; }
          .totals td { border-bottom: none; font-weight: 700; font-size: 14px; padding-top: 14px; }
          .note { margin-top: 24px; font-size: 11px; color: #666; }
        </style>
      </head>
      <body>
        <h1>AgriStock — Export Shipment Summary</h1>
        <div style="font-size:12px;color:#555">Packing &amp; batch dispatch list (FEFO allocated)</div>
        <div class="meta">
          <div><div class="label">Shipment No</div><div class="value" style="font-family:monospace">${escapeHtml(group.shipment)}</div></div>
          <div><div class="label">Date</div><div class="value">${escapeHtml(group.date)}</div></div>
          <div><div class="label">Customer Name</div><div class="value">${escapeHtml(group.customer_name)}</div></div>
          <div><div class="label">Ship To Country</div><div class="value">${escapeHtml(group.ship_to_country)}</div></div>
          <div><div class="label">Batches Included</div><div class="value">${group.rows.length}</div></div>
          <div><div class="label">FX Rate</div><div class="value">₹${escapeHtml(group.fx_rate.toFixed(2))} / USD</div></div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Batch No</th>
              <th>Expiry</th>
              <th style="text-align:right">Qty</th>
              <th style="text-align:right">Unit Price (USD)</th>
              <th style="text-align:right">Amount (USD)</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows}
            <tr class="totals">
              <td colspan="3" style="text-align:right">Grand Total</td>
              <td style="text-align:right">${escapeHtml(fmtQty(group.total_qty))}</td>
              <td></td>
              <td style="text-align:right;color:#1e5c2b">${escapeHtml(fmtUsd(group.total_usd))}</td>
            </tr>
            <tr>
              <td colspan="5" style="text-align:right;border:none;font-size:12px;color:#555">Approx. INR Value</td>
              <td style="text-align:right;border:none;font-size:12px;color:#555">${escapeHtml(fmtCurrency(group.total_inr))}</td>
            </tr>
          </tbody>
        </table>
        <div class="note">Generated by AgriStock Inventory Management.</div>
      </body>
    </html>
  `);
  win.document.close();
  win.focus();
  win.print();
}

function KpiCard({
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

export function ExportsPage() {
  const [stockItems, setStockItems] = useState<ProductStockSummary[]>([]);
  const [records, setRecords] = useState<Array<Record<string, string>>>([]);
  const [search, setSearch] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('');
  const [viewMode, setViewMode] = useState<'shipment' | 'batch'>('shipment');
  const [expandedShipments, setExpandedShipments] = useState<Record<string, boolean>>({});

  const [shipmentNo, setShipmentNo] = useState('');
  const [shipToCountry, setShipToCountry] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [fxRate, setFxRate] = useState('84');
  const [lines, setLines] = useState<DraftExportLine[]>([emptyExportLine()]);
  const [requestId, setRequestId] = useState(() => generateRequestId('exp'));

  const [preview, setPreview] = useState<ExportPreviewResult | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [needsRetry, setNeedsRetry] = useState(false);
  const [err, setErr] = useState('');

  const loadData = async () => {
    try {
      const [stockData, exportRows] = await Promise.all([
        api.stockSummary(),
        api.listExports({
          search: search || undefined,
        }),
      ]);
      setStockItems(stockData);
      setRecords(exportRows);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load exports');
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const countryBreakdown = useMemo(() => {
    const map = new Map<string, { usd: number; shipments: Set<string> }>();
    for (const r of records) {
      const country = r.ship_to_country || 'Unknown';
      const entry = map.get(country) ?? { usd: 0, shipments: new Set<string>() };
      entry.usd += Number(r.amount_usd) || 0;
      entry.shipments.add(r.shipment);
      map.set(country, entry);
    }
    return Array.from(map.entries())
      .map(([country, info]) => ({
        country,
        usd: info.usd,
        shipmentCount: info.shipments.size,
      }))
      .sort((a, b) => b.usd - a.usd);
  }, [records]);

  const visibleRecords = useMemo(() => {
    if (!selectedCountry) return records;
    return records.filter((r) => r.ship_to_country === selectedCountry);
  }, [records, selectedCountry]);

  const summary = useMemo(() => {
    const shipmentSet = new Set<string>();
    const countrySet = new Set<string>();
    let totalUsd = 0;
    let totalInr = 0;
    let totalQty = 0;

    for (const r of visibleRecords) {
      shipmentSet.add(r.shipment);
      if (r.ship_to_country) countrySet.add(r.ship_to_country);
      const usd = Number(r.amount_usd) || 0;
      const fx = Number(r.fx_rate_inr_per_usd) || 84;
      totalUsd += usd;
      totalInr += usd * fx;
      totalQty += Number(r.qty) || 0;
    }

    return {
      totalUsd,
      totalInr,
      totalQty,
      shipmentCount: shipmentSet.size,
      batchCount: visibleRecords.length,
      countries: Array.from(countrySet).sort(),
    };
  }, [visibleRecords]);

  const shipmentGroups = useMemo<ShipmentGroup[]>(() => {
    const map = new Map<string, ShipmentGroup>();
    for (const r of visibleRecords) {
      const key = r.shipment || r.export_id;
      const existing = map.get(key);
      const qty = Number(r.qty) || 0;
      const usd = Number(r.amount_usd) || 0;
      const fx = Number(r.fx_rate_inr_per_usd) || 84;
      if (existing) {
        existing.total_qty += qty;
        existing.total_usd += usd;
        existing.total_inr += usd * fx;
        existing.rows.push(r);
      } else {
        map.set(key, {
          shipment: r.shipment,
          ship_to_country: r.ship_to_country,
          customer_name: r.customer_name,
          date: r.timestamp.slice(0, 10),
          fx_rate: fx,
          total_qty: qty,
          total_usd: usd,
          total_inr: usd * fx,
          rows: [r],
        });
      }
    }
    return Array.from(map.values());
  }, [visibleRecords]);

  const toggleShipment = (shipment: string) => {
    setExpandedShipments((prev) => ({ ...prev, [shipment]: !prev[shipment] }));
  };

  const updateLine = (key: string, patch: Partial<DraftExportLine>) => {
    setPreview(null);
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setPreview(null);
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const buildLines = () => {
    if (!fxRate || Number(fxRate) <= 0) {
      throw new Error('FX rate (INR per 1 USD) must be greater than 0.');
    }
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      if (!l.sku || !l.qty || Number(l.qty) <= 0) {
        throw new Error(`Line ${i + 1}: select a product and enter qty > 0.`);
      }
    }
    return lines.map((l) => ({
      sku: l.sku,
      qty: l.qty,
      unit_price_usd: l.unit_price_usd !== '' ? l.unit_price_usd : null,
    }));
  };

  const handlePreview = async () => {
    setErr('');
    setResult(null);
    try {
      const payloadLines = buildLines();
      setBusy(true);
      const data = await api.previewExport(fxRate, payloadLines);
      setPreview(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    setErr('');
    setResult(null);
    if (!shipmentNo.trim() || !shipToCountry.trim() || !customerName.trim()) {
      setErr('Shipment No, Ship To Country, and Customer Name are required.');
      return;
    }
    try {
      const payloadLines = buildLines();
      setBusy(true);
      const data = await api.createExport({
        request_id: requestId,
        shipment_no: shipmentNo.trim(),
        ship_to_country: shipToCountry.trim(),
        customer_name: customerName.trim(),
        fx_rate_inr_per_usd: fxRate,
        lines: payloadLines,
      });
      setResult(data);
      setPreview(null);
      setNeedsRetry(false);
      setShowForm(false);
      setShipmentNo('');
      setShipToCountry('');
      setCustomerName('');
      setLines([emptyExportLine()]);
      setRequestId(generateRequestId('exp'));
      await loadData();
    } catch (e) {
      if (e instanceof ApiError && e.retryableWithSameRequestId) {
        setNeedsRetry(true);
        setShowForm(true);
        setErr(
          `${e.message} Click "Retry Same Request" to finish saving shipment metadata safely.`,
        );
      } else {
        setErr(e instanceof Error ? e.message : 'Export shipment failed');
      }
    } finally {
      setBusy(false);
    }
  };

  const allCountriesTotalUsd = countryBreakdown.reduce((s, c) => s + c.usd, 0);

  return (
    <Stack spacing={2.5}>
      {result && (
        <Alert severity="success" onClose={() => setResult(null)}>
          <Typography variant="body2" fontWeight={600}>
            {result.recovered
              ? 'Export shipment recovered safely!'
              : result.duplicate
                ? 'Duplicate export request ignored.'
                : `Export ${result.shipment_no} recorded: ${fmtQty(result.total_qty)} units · ${fmtUsd(result.total_amount_usd)}`}
          </Typography>
          <Typography variant="caption" display="block">
            {result.customer_name} → {result.ship_to_country} · {result.allocations.length}{' '}
            batch(es) allocated via FEFO.
          </Typography>
        </Alert>
      )}

      {err && <Alert severity={needsRetry ? 'warning' : 'error'}>{err}</Alert>}

      {/* Action Bar */}
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="body2" color="text.secondary">
          Track outbound shipments, FEFO-allocated batches, countries, and USD value.
        </Typography>
        <Button
          variant={showForm ? 'outlined' : 'contained'}
          startIcon={showForm ? <CloseIcon /> : <AddIcon />}
          disabled={needsRetry}
          onClick={() => {
            setShowForm((prev) => !prev);
            setErr('');
          }}
        >
          {showForm ? 'Hide New Export Shipment' : 'New Export Shipment'}
        </Button>
      </Stack>

      {/* Collapsible Create Export Shipment Form */}
      <Box>
        <Collapse in={showForm} unmountOnExit={false}>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: showForm ? 2.5 : 0 }}>
            <Stack spacing={2.5}>
              <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1}>
                <Box>
                  <Typography variant="subtitle1" fontWeight={600}>
                    New Export Shipment (FEFO Batches in USD)
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Batches are deducted automatically using FEFO. Expired batches are skipped.
                  </Typography>
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                  {requestId}
                </Typography>
              </Stack>

              <Grid2 container spacing={2}>
                <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
                  <TextField
                    label="Shipment No"
                    fullWidth
                    required
                    size="small"
                    placeholder="e.g. SHP-2026-004"
                    value={shipmentNo}
                    disabled={needsRetry}
                    onChange={(e) => setShipmentNo(e.target.value)}
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
                  <Autocomplete
                    freeSolo
                    options={COMMON_COUNTRIES}
                    inputValue={shipToCountry}
                    onInputChange={(_, val) => setShipToCountry(val)}
                    disabled={needsRetry}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Ship To Country"
                        required
                        size="small"
                        placeholder="Select or type country"
                      />
                    )}
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 8, md: 4 }}>
                  <TextField
                    label="Customer Name"
                    fullWidth
                    required
                    size="small"
                    placeholder="Importer / Buyer name"
                    value={customerName}
                    disabled={needsRetry}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 4, md: 2 }}>
                  <TextField
                    label="INR per 1 USD"
                    type="number"
                    fullWidth
                    required
                    size="small"
                    inputProps={{ min: 1, step: '0.01' }}
                    value={fxRate}
                    disabled={needsRetry}
                    onChange={(e) => {
                      setPreview(null);
                      setFxRate(e.target.value);
                    }}
                  />
                </Grid2>
              </Grid2>

              <Divider />

              {lines.map((line, index) => {
                const product = stockItems.find((s) => s.sku === line.sku);
                const approxUsd =
                  product && Number(fxRate) > 0
                    ? (Number(product.selling_price) / Number(fxRate)).toFixed(2)
                    : '';
                return (
                  <Box
                    key={line.key}
                    sx={{
                      p: 2,
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: 2,
                      bgcolor: 'grey.50',
                    }}
                  >
                    <Stack
                      direction="row"
                      justifyContent="space-between"
                      alignItems="center"
                      sx={{ mb: 1.5 }}
                    >
                      <Typography variant="subtitle2" fontWeight={600}>
                        Line {index + 1}
                        {product && (
                          <Typography
                            component="span"
                            variant="caption"
                            color="text.secondary"
                            sx={{ ml: 1 }}
                          >
                            Avail: {fmtQty(product.sellable_qty)} {product.unit}
                          </Typography>
                        )}
                      </Typography>
                      {lines.length > 1 && !needsRetry && (
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => removeLine(line.key)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      )}
                    </Stack>
                    <Grid2 container spacing={2}>
                      <Grid2 size={{ xs: 12, sm: 6 }}>
                        <TextField
                          select
                          label="Product (SKU)"
                          fullWidth
                          required
                          size="small"
                          value={line.sku}
                          disabled={needsRetry}
                          onChange={(e) => {
                            const selected = stockItems.find((s) => s.sku === e.target.value);
                            const defaultUsd =
                              selected && Number(fxRate) > 0
                                ? (Number(selected.selling_price) / Number(fxRate)).toFixed(2)
                                : '';
                            updateLine(line.key, {
                              sku: e.target.value,
                              unit_price_usd: defaultUsd,
                            });
                          }}
                        >
                          {stockItems.map((s) => (
                            <MenuItem key={s.sku} value={s.sku}>
                              {s.name} ({s.pack_size}) — Avail: {fmtQty(s.sellable_qty)} {s.unit}
                            </MenuItem>
                          ))}
                        </TextField>
                      </Grid2>
                      <Grid2 size={{ xs: 6, sm: 3 }}>
                        <TextField
                          label="Qty"
                          type="number"
                          fullWidth
                          required
                          size="small"
                          inputProps={{ min: 0, step: '0.001' }}
                          value={line.qty}
                          disabled={needsRetry}
                          onChange={(e) => updateLine(line.key, { qty: e.target.value })}
                        />
                      </Grid2>
                      <Grid2 size={{ xs: 6, sm: 3 }}>
                        <TextField
                          label="Unit Price (USD)"
                          type="number"
                          fullWidth
                          size="small"
                          inputProps={{ min: 0, step: '0.01' }}
                          value={line.unit_price_usd}
                          disabled={needsRetry}
                          onChange={(e) =>
                            updateLine(line.key, { unit_price_usd: e.target.value })
                          }
                          helperText={approxUsd ? `Auto from ₹ @ ${fxRate}` : 'Optional USD override'}
                        />
                      </Grid2>
                    </Grid2>
                  </Box>
                );
              })}

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                justifyContent="space-between"
              >
                <Button
                  variant="outlined"
                  startIcon={<AddIcon />}
                  disabled={busy || needsRetry}
                  onClick={() => setLines((prev) => [...prev, emptyExportLine()])}
                >
                  Add Product Line
                </Button>
                <Stack direction="row" spacing={1.5}>
                  <Button
                    variant="outlined"
                    disabled={busy || needsRetry}
                    onClick={() => void handlePreview()}
                  >
                    Preview Batches &amp; USD
                  </Button>
                  <Button
                    variant="contained"
                    color={needsRetry ? 'warning' : 'primary'}
                    disabled={busy}
                    onClick={() => void handleSubmit()}
                  >
                    {busy
                      ? 'Saving...'
                      : needsRetry
                        ? 'Retry Same Request'
                        : 'Record Export Shipment'}
                  </Button>
                </Stack>
              </Stack>
            </Stack>
          </Paper>
        </Collapse>

        {/* FEFO Preview Table */}
        {showForm && preview && (
          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle1" fontWeight={600}>
                Preview: Batches Being Exported (USD @ ₹{preview.fx_rate_inr_per_usd}/USD)
              </Typography>
            </Box>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Product</TableCell>
                    <TableCell>Batch No</TableCell>
                    <TableCell>Expiry</TableCell>
                    <TableCell align="right">Qty</TableCell>
                    <TableCell align="right">Price / Unit (USD)</TableCell>
                    <TableCell align="right">Amount (USD)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.allocations.map((a, idx) => (
                    <TableRow key={`${a.batch_id}-${idx}`}>
                      <TableCell>
                        {a.product_name} ({a.sku})
                      </TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{a.batch_no}</TableCell>
                      <TableCell>{a.expiry_date ?? 'No expiry'}</TableCell>
                      <TableCell align="right">{fmtQty(a.qty)}</TableCell>
                      <TableCell align="right">{fmtUsd(a.unit_price_usd)}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600 }}>
                        {fmtUsd(a.amount_usd)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell colSpan={3} align="right">
                      <Typography fontWeight={700}>Shipment Total</Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography fontWeight={700}>{fmtQty(preview.total_qty)}</Typography>
                    </TableCell>
                    <TableCell />
                    <TableCell align="right">
                      <Typography fontWeight={700} color="primary.main">
                        {fmtUsd(preview.total_amount_usd)}
                      </Typography>
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        )}
      </Box>

      {/* 1. Summary KPI Cards */}
      <Grid2 container spacing={2}>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <KpiCard
            label="Total Export Value (USD)"
            value={fmtUsd(summary.totalUsd)}
            subtext={`≈ ${fmtCurrency(summary.totalInr)}`}
            accent="#1e5c2b"
          />
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <KpiCard
            label="Total Shipments"
            value={String(summary.shipmentCount)}
            subtext={selectedCountry ? `Filtered: ${selectedCountry}` : 'Unique shipment numbers'}
            accent="#1565c0"
          />
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <KpiCard
            label="Batches & Units Exported"
            value={`${summary.batchCount} / ${fmtQty(summary.totalQty)}`}
            subtext="Batch rows / total units shipped"
            accent="#b85c14"
          />
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
          <KpiCard
            label="Countries Served"
            value={String(summary.countries.length)}
            subtext={summary.countries.length > 0 ? summary.countries.join(', ') : '—'}
            accent="#6a1b9a"
          />
        </Grid2>
      </Grid2>

      {/* 2. Clickable Country Breakdown Chips */}
      {countryBreakdown.length > 0 && (
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
            <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ mr: 0.5 }}>
              By country:
            </Typography>
            <Chip
              size="small"
              clickable
              color={selectedCountry === '' ? 'primary' : 'default'}
              variant={selectedCountry === '' ? 'filled' : 'outlined'}
              label={`All · ${fmtUsd(allCountriesTotalUsd)}`}
              onClick={() => setSelectedCountry('')}
            />
            {countryBreakdown.map((c) => (
              <Chip
                key={c.country}
                size="small"
                clickable
                color={selectedCountry === c.country ? 'primary' : 'default'}
                variant={selectedCountry === c.country ? 'filled' : 'outlined'}
                label={`${c.country} · ${fmtUsd(c.usd)} (${c.shipmentCount})`}
                onClick={() =>
                  setSelectedCountry((prev) => (prev === c.country ? '' : c.country))
                }
              />
            ))}
          </Stack>
        </Paper>
      )}

      {/* 3, 4, 5. Grouped / Batch Table with Unit USD, INR Eqv & Print Summary */}
      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        <Box
          sx={{
            p: 2,
            borderBottom: '1px solid',
            borderColor: 'divider',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 1.5,
            alignItems: 'center',
          }}
        >
          <Box sx={{ flexGrow: 1, minWidth: 200 }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Exported Batches &amp; Shipments
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {shipmentGroups.length} shipment(s) · {visibleRecords.length} batch row(s) ·{' '}
              {fmtUsd(summary.totalUsd)}
            </Typography>
          </Box>

          <ToggleButtonGroup
            size="small"
            exclusive
            value={viewMode}
            onChange={(_, next: 'shipment' | 'batch' | null) => {
              if (next) setViewMode(next);
            }}
          >
            <ToggleButton value="shipment">By Shipment</ToggleButton>
            <ToggleButton value="batch">By Batch</ToggleButton>
          </ToggleButtonGroup>

          <TextField
            size="small"
            placeholder="Search shipment, customer, batch..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadData();
            }}
            sx={{ minWidth: 210 }}
          />
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={() => void loadData()}
          >
            Search
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<DownloadIcon />}
            onClick={() => {
              api
                .downloadReportCsv('exports', {
                  search: search || selectedCountry || undefined,
                })
                .catch((e) => setErr(e instanceof Error ? e.message : 'Export failed'));
            }}
          >
            Export CSV
          </Button>
        </Box>

        {viewMode === 'shipment' ? (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell width={40} />
                  <TableCell>Shipment</TableCell>
                  <TableCell>Ship To Country</TableCell>
                  <TableCell>Customer Name</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell align="right">Batches</TableCell>
                  <TableCell align="right">Total Qty</TableCell>
                  <TableCell align="right">Total (USD)</TableCell>
                  <TableCell align="right">Print</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {shipmentGroups.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                      <Typography variant="body2" color="text.secondary">
                        No export shipments match the current filter.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {shipmentGroups.map((group) => {
                  const isOpen = !!expandedShipments[group.shipment];
                  return (
                    <Fragment key={group.shipment}>
                      <TableRow
                        hover
                        sx={{ cursor: 'pointer', '& > td': { borderBottom: isOpen ? 0 : undefined } }}
                        onClick={() => toggleShipment(group.shipment)}
                      >
                        <TableCell>
                          <IconButton size="small" aria-label="Toggle batches">
                            {isOpen ? (
                              <KeyboardArrowUpIcon fontSize="small" />
                            ) : (
                              <KeyboardArrowDownIcon fontSize="small" />
                            )}
                          </IconButton>
                        </TableCell>
                        <TableCell sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
                          {group.shipment}
                        </TableCell>
                        <TableCell>
                          <Chip size="small" variant="outlined" label={group.ship_to_country} />
                        </TableCell>
                        <TableCell>{group.customer_name}</TableCell>
                        <TableCell>{group.date}</TableCell>
                        <TableCell align="right">{group.rows.length}</TableCell>
                        <TableCell align="right">{fmtQty(group.total_qty)}</TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" fontWeight={700} color="primary.main">
                            {fmtUsd(group.total_usd)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            ≈ {fmtCurrency(group.total_inr)}
                          </Typography>
                        </TableCell>
                        <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                          <Tooltip title="Print shipment summary">
                            <IconButton
                              size="small"
                              onClick={() => printShipmentSummary(group)}
                              aria-label={`Print ${group.shipment}`}
                            >
                              <PrintIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell colSpan={9} sx={{ p: 0, bgcolor: 'grey.50' }}>
                          <Collapse in={isOpen} timeout="auto" unmountOnExit>
                            <Box sx={{ px: { xs: 2, sm: 6 }, py: 1.5 }}>
                              <Typography
                                variant="caption"
                                fontWeight={600}
                                color="text.secondary"
                                display="block"
                                sx={{ mb: 1 }}
                              >
                                Batches inside {group.shipment} (FX: ₹{group.fx_rate.toFixed(2)}/USD)
                              </Typography>
                              <Table size="small">
                                <TableHead>
                                  <TableRow>
                                    <TableCell>Product</TableCell>
                                    <TableCell>Batch No</TableCell>
                                    <TableCell>Expiry</TableCell>
                                    <TableCell align="right">Qty</TableCell>
                                    <TableCell align="right">Unit Price (USD)</TableCell>
                                    <TableCell align="right">Amount (USD)</TableCell>
                                  </TableRow>
                                </TableHead>
                                <TableBody>
                                  {group.rows.map((r) => {
                                    const qty = Number(r.qty) || 0;
                                    const usd = Number(r.amount_usd) || 0;
                                    const fx = Number(r.fx_rate_inr_per_usd) || 84;
                                    const unitUsd = qty > 0 ? usd / qty : 0;
                                    return (
                                      <TableRow key={r.export_id}>
                                        <TableCell>
                                          {r.product_name}{' '}
                                          <Typography
                                            component="span"
                                            variant="caption"
                                            color="text.secondary"
                                            sx={{ fontFamily: 'monospace' }}
                                          >
                                            ({r.sku})
                                          </Typography>
                                        </TableCell>
                                        <TableCell sx={{ fontFamily: 'monospace' }}>
                                          {r.batch_no}
                                        </TableCell>
                                        <TableCell>{r.expiry_date || 'No expiry'}</TableCell>
                                        <TableCell align="right">
                                          {fmtQty(qty)} {r.unit}
                                        </TableCell>
                                        <TableCell align="right">{fmtUsd(unitUsd)}</TableCell>
                                        <TableCell align="right">
                                          <Typography variant="body2" fontWeight={600}>
                                            {fmtUsd(usd)}
                                          </Typography>
                                          <Typography variant="caption" color="text.secondary">
                                            ≈ {fmtCurrency(usd * fx)}
                                          </Typography>
                                        </TableCell>
                                      </TableRow>
                                    );
                                  })}
                                </TableBody>
                              </Table>
                            </Box>
                          </Collapse>
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Shipment</TableCell>
                  <TableCell>Ship To Country</TableCell>
                  <TableCell>Customer Name</TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell>Batch Being Exported</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell align="right">Qty</TableCell>
                  <TableCell align="right">Unit (USD)</TableCell>
                  <TableCell align="right">Amount (USD)</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {visibleRecords.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                      <Typography variant="body2" color="text.secondary">
                        No export shipments recorded yet.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {visibleRecords.map((r) => {
                  const qty = Number(r.qty) || 0;
                  const usd = Number(r.amount_usd) || 0;
                  const fx = Number(r.fx_rate_inr_per_usd) || 84;
                  const unitUsd = qty > 0 ? usd / qty : 0;
                  return (
                    <TableRow key={r.export_id} hover>
                      <TableCell sx={{ fontFamily: 'monospace', fontWeight: 600 }}>
                        {r.shipment}
                      </TableCell>
                      <TableCell>{r.ship_to_country}</TableCell>
                      <TableCell>{r.customer_name}</TableCell>
                      <TableCell>
                        <Typography variant="body2">{r.product_name}</Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ fontFamily: 'monospace' }}
                        >
                          {r.sku}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                          {r.batch_no}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {r.expiry_date ? `Exp ${r.expiry_date}` : 'No expiry'}
                        </Typography>
                      </TableCell>
                      <TableCell>{r.timestamp.slice(0, 10)}</TableCell>
                      <TableCell align="right">
                        {fmtQty(qty)} {r.unit}
                      </TableCell>
                      <TableCell align="right">{fmtUsd(unitUsd)}</TableCell>
                      <TableCell align="right">
                        <Typography variant="body2" fontWeight={600}>
                          {fmtUsd(usd)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          ≈ {fmtCurrency(usd * fx)}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Stack>
  );
}
