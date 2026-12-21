import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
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
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { api, fmtCurrency, fmtQty, generateRequestId } from '../api/client';
import type {
  ProductStockSummary,
  SalePreviewResult,
  SaleResult,
} from '../types/inventory';

interface DraftSaleLine {
  key: string;
  sku: string;
  qty: string;
  unit_price: string;
}

function emptySaleLine(): DraftSaleLine {
  return {
    key: generateRequestId('sline'),
    sku: '',
    qty: '',
    unit_price: '',
  };
}

export function SalesPage() {
  const [stockItems, setStockItems] = useState<ProductStockSummary[]>([]);
  const [lines, setLines] = useState<DraftSaleLine[]>([emptySaleLine()]);
  const [requestId, setRequestId] = useState(() => generateRequestId('sale'));
  const [preview, setPreview] = useState<SalePreviewResult | null>(null);
  const [result, setResult] = useState<SaleResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const loadStock = async () => {
    try {
      const data = await api.stockSummary();
      setStockItems(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load available stock');
    }
  };

  useEffect(() => {
    void loadStock();
  }, []);

  const updateLine = (key: string, patch: Partial<DraftSaleLine>) => {
    setPreview(null);
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setPreview(null);
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const buildPayloadLines = () => {
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      if (!l.sku || !l.qty || Number(l.qty) <= 0) {
        throw new Error(`Line ${i + 1}: select a product and enter qty > 0.`);
      }
    }
    return lines.map((l) => ({
      sku: l.sku,
      qty: l.qty,
      unit_price: l.unit_price !== '' ? l.unit_price : null,
    }));
  };

  const handlePreview = async () => {
    setErr('');
    setResult(null);
    try {
      const payloadLines = buildPayloadLines();
      setBusy(true);
      const data = await api.previewSale(payloadLines);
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
    try {
      const payloadLines = buildPayloadLines();
      setBusy(true);
      const data = await api.createSale({
        request_id: requestId,
        lines: payloadLines,
      });
      setResult(data);
      setPreview(null);
      setLines([emptySaleLine()]);
      setRequestId(generateRequestId('sale'));
      await loadStock();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Sale failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2.5}>
      {result && (
        <Alert severity="success" onClose={() => setResult(null)}>
          <Typography variant="body2" fontWeight={600}>
            {result.duplicate
              ? 'Duplicate sale request ignored (already recorded).'
              : `Sale recorded: ${fmtQty(result.total_qty)} units · ${fmtCurrency(result.total_amount)}`}
          </Typography>
          <Typography variant="caption" display="block">
            Request ID: {result.request_id} · Allocated across {result.allocations.length}{' '}
            batch row(s) using FEFO.
          </Typography>
        </Alert>
      )}

      {err && <Alert severity="error">{err}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={2.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1}>
            <Typography variant="body2" color="text.secondary">
              Batches are selected automatically using FEFO (earliest expiry first, expired
              batches skipped, no-expiry last).
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
              {requestId}
            </Typography>
          </Stack>

          <Divider />

          {lines.map((line, index) => {
            const product = stockItems.find((s) => s.sku === line.sku);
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
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                  <Typography variant="subtitle2" fontWeight={600}>
                    Line {index + 1}
                    {product && (
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        Available: {fmtQty(product.sellable_qty)} {product.unit}
                      </Typography>
                    )}
                  </Typography>
                  {lines.length > 1 && (
                    <IconButton size="small" color="error" onClick={() => removeLine(line.key)}>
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
                      onChange={(e) => {
                        const selected = stockItems.find((s) => s.sku === e.target.value);
                        updateLine(line.key, {
                          sku: e.target.value,
                          unit_price: selected ? String(selected.selling_price) : '',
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
                      label="Quantity"
                      type="number"
                      fullWidth
                      required
                      size="small"
                      inputProps={{ min: 0, step: '0.001' }}
                      value={line.qty}
                      onChange={(e) => updateLine(line.key, { qty: e.target.value })}
                    />
                  </Grid2>
                  <Grid2 size={{ xs: 6, sm: 3 }}>
                    <TextField
                      label="Unit Price (₹)"
                      type="number"
                      fullWidth
                      size="small"
                      inputProps={{ min: 0, step: '0.01' }}
                      value={line.unit_price}
                      onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                      helperText="Defaults to selling price"
                    />
                  </Grid2>
                </Grid2>
              </Box>
            );
          })}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between">
            <Button
              variant="outlined"
              startIcon={<AddIcon />}
              disabled={busy}
              onClick={() => setLines((prev) => [...prev, emptySaleLine()])}
            >
              Add Line
            </Button>
            <Stack direction="row" spacing={1.5}>
              <Button variant="outlined" disabled={busy} onClick={() => void handlePreview()}>
                Preview FEFO Splits
              </Button>
              <Button variant="contained" disabled={busy} onClick={() => void handleSubmit()}>
                {busy ? 'Processing...' : 'Record Sale'}
              </Button>
            </Stack>
          </Stack>
        </Stack>
      </Paper>

      {(preview || result) && (
        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Typography variant="subtitle1" fontWeight={600}>
              {preview ? 'FEFO Allocation Preview (Not Saved Yet)' : 'Recorded Batch Allocations'}
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Line</TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell>Batch No</TableCell>
                  <TableCell>Expiry</TableCell>
                  <TableCell align="right">Qty</TableCell>
                  <TableCell align="right">Unit Price</TableCell>
                  <TableCell align="right">Total</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(preview?.allocations ?? result?.allocations ?? []).map((a, idx) => (
                  <TableRow key={`${a.batch_id}-${idx}`}>
                    <TableCell>{a.line_index + 1}</TableCell>
                    <TableCell>
                      {a.product_name} ({a.sku})
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{a.batch_no}</TableCell>
                    <TableCell>{a.expiry_date ?? 'No expiry'}</TableCell>
                    <TableCell align="right">{fmtQty(a.qty)}</TableCell>
                    <TableCell align="right">{fmtCurrency(a.unit_price)}</TableCell>
                    <TableCell align="right">{fmtCurrency(a.line_total)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={4} align="right">
                    <Typography fontWeight={700}>Grand Total</Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Typography fontWeight={700}>
                      {fmtQty(preview?.total_qty ?? result?.total_qty)}
                    </Typography>
                  </TableCell>
                  <TableCell />
                  <TableCell align="right">
                    <Typography fontWeight={700}>
                      {fmtCurrency(preview?.total_amount ?? result?.total_amount)}
                    </Typography>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}
    </Stack>
  );
}
