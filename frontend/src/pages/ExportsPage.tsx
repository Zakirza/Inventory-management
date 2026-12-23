import { useEffect, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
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
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import RefreshIcon from '@mui/icons-material/Refresh';
import { ApiError, api, fmtQty, fmtUsd, generateRequestId } from '../api/client';
import type {
  ExportPreviewResult,
  ExportResult,
  ProductStockSummary,
} from '../types/inventory';

const COMMON_COUNTRIES = [
  'Nepal',
  'Bangladesh',
  'Sri Lanka',
  'UAE',
  'Kenya',
  'Tanzania',
  'Vietnam',
  'Thailand',
  'Egypt',
  'USA',
];

interface DraftExportLine {
  key: string;
  sku: string;
  qty: string;
  unit_price_usd: string;
}

function emptyExportLine(): DraftExportLine {
  return {
    key: generateRequestId('eline'),
    sku: '',
    qty: '',
    unit_price_usd: '',
  };
}

export function ExportsPage() {
  const [stockItems, setStockItems] = useState<ProductStockSummary[]>([]);
  const [records, setRecords] = useState<Array<Record<string, string>>>([]);
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('');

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
          country: countryFilter || undefined,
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

  const totalShippedUsd = records.reduce(
    (acc, r) => acc + (Number(r.amount_usd) || 0),
    0,
  );

  return (
    <Stack spacing={3}>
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

      {/* Toggle Button for New Export Shipment Form */}
      <Stack direction="row" justifyContent="flex-end">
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
      <Collapse in={showForm} unmountOnExit={false}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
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

      {/* Recorded Export Shipments Ledger */}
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
          <Box sx={{ flexGrow: 1, minWidth: 220 }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Exported Batches &amp; Shipments
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {records.length} batch row(s) · Total: {fmtUsd(totalShippedUsd)}
            </Typography>
          </Box>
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
          <TextField
            size="small"
            placeholder="Country"
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadData();
            }}
            sx={{ width: 130 }}
          />
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={() => void loadData()}
          >
            Filter
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<DownloadIcon />}
            onClick={() => {
              api
                .downloadReportCsv('exports', { search: search || undefined })
                .catch((e) => setErr(e instanceof Error ? e.message : 'Export failed'));
            }}
          >
            Export CSV
          </Button>
        </Box>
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
                <TableCell align="right">Amount (USD)</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {records.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} align="center" sx={{ py: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      No export shipments recorded yet.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {records.map((r) => (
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
                    {fmtQty(r.qty)} {r.unit}
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    {fmtUsd(r.amount_usd)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
    </Stack>
  );
}
