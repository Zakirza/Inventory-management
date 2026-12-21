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
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { ApiError, api, fmtQty, generateRequestId } from '../api/client';
import type { Product, PurchaseResult, Supplier } from '../types/inventory';

interface DraftPurchaseLine {
  key: string;
  sku: string;
  batch_no: string;
  mfg_date: string;
  expiry_date: string;
  cost_price: string;
  qty: string;
}

function emptyLine(): DraftPurchaseLine {
  return {
    key: generateRequestId('line'),
    sku: '',
    batch_no: '',
    mfg_date: '',
    expiry_date: '',
    cost_price: '',
    qty: '',
  };
}

export function PurchasePage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<DraftPurchaseLine[]>([emptyLine()]);
  const [requestId, setRequestId] = useState(() => generateRequestId('pur'));
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [needsRetry, setNeedsRetry] = useState(false);
  const [result, setResult] = useState<PurchaseResult | null>(null);

  useEffect(() => {
    Promise.all([api.listProducts(), api.listSuppliers()])
      .then(([p, s]) => {
        setProducts(p);
        setSuppliers(s);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load reference data'));
  }, []);

  const updateLine = (key: string, patch: Partial<DraftPurchaseLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const resetForm = () => {
    setSupplierId('');
    setLines([emptyLine()]);
    setRequestId(generateRequestId('pur'));
    setNeedsRetry(false);
    setErr('');
  };

  const handleSubmit = async () => {
    setErr('');
    setResult(null);
    if (!supplierId) {
      setErr('Select a supplier.');
      return;
    }
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      if (!l.sku || !l.batch_no.trim() || !l.qty || Number(l.qty) <= 0 || l.cost_price === '') {
        setErr(`Line ${i + 1}: SKU, batch number, positive qty, and cost price are required.`);
        return;
      }
      if (l.mfg_date && l.expiry_date && l.expiry_date < l.mfg_date) {
        setErr(`Line ${i + 1}: expiry date cannot be earlier than manufacturing date.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await api.createPurchase({
        request_id: requestId,
        supplier_id: supplierId,
        lines: lines.map((l) => ({
          sku: l.sku,
          batch_no: l.batch_no.trim(),
          mfg_date: l.mfg_date || null,
          expiry_date: l.expiry_date || null,
          cost_price: l.cost_price,
          qty: l.qty,
        })),
      });
      setResult(res);
      setNeedsRetry(false);
      // Prepare a fresh request ID for the next distinct purchase entry.
      setSupplierId('');
      setLines([emptyLine()]);
      setRequestId(generateRequestId('pur'));
    } catch (e) {
      if (e instanceof ApiError && e.retryableWithSameRequestId) {
        setNeedsRetry(true);
        setErr(`${e.message} Keep clicking "Retry Same Request" so no duplicate batch is created.`);
      } else {
        setErr(e instanceof Error ? e.message : 'Purchase failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Stack spacing={2.5}>
      {result && (
        <Alert severity="success" onClose={() => setResult(null)}>
          <Typography variant="body2" fontWeight={600}>
            {result.recovered
              ? 'Purchase recovered and completed safely!'
              : result.duplicate
                ? 'Duplicate request ignored (already recorded).'
                : 'Purchase recorded successfully.'}
          </Typography>
          <Typography variant="caption" display="block">
            Request ID: {result.request_id} · {result.batches.length} batch(es),{' '}
            {result.movements.reduce((acc, m) => acc + Number(m.qty), 0)} total units added.
          </Typography>
        </Alert>
      )}

      {err && <Alert severity={needsRetry ? 'warning' : 'error'}>{err}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={2.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
            <TextField
              select
              label="Supplier"
              required
              size="small"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              disabled={needsRetry}
              sx={{ minWidth: 260, flexGrow: 1, maxWidth: 420 }}
            >
              {suppliers.map((s) => (
                <MenuItem key={s.supplier_id} value={s.supplier_id}>
                  {s.name} ({s.supplier_id})
                </MenuItem>
              ))}
            </TextField>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
              Request ID: {requestId}
            </Typography>
          </Stack>

          <Divider />

          {lines.map((line, index) => (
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
                </Typography>
                {lines.length > 1 && !needsRetry && (
                  <IconButton size="small" color="error" onClick={() => removeLine(line.key)}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                )}
              </Stack>
              <Grid2 container spacing={2}>
                <Grid2 size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    select
                    label="Product (SKU)"
                    fullWidth
                    required
                    size="small"
                    value={line.sku}
                    disabled={needsRetry}
                    onChange={(e) => updateLine(line.key, { sku: e.target.value })}
                  >
                    {products.map((p) => (
                      <MenuItem key={p.sku} value={p.sku}>
                        {p.name} — {p.pack_size} ({p.sku})
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6, md: 2.5 }}>
                  <TextField
                    label="Batch No"
                    fullWidth
                    required
                    size="small"
                    value={line.batch_no}
                    disabled={needsRetry}
                    onChange={(e) => updateLine(line.key, { batch_no: e.target.value })}
                  />
                </Grid2>
                <Grid2 size={{ xs: 6, sm: 3, md: 1.75 }}>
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
                <Grid2 size={{ xs: 6, sm: 3, md: 1.75 }}>
                  <TextField
                    label="Cost / unit (₹)"
                    type="number"
                    fullWidth
                    required
                    size="small"
                    inputProps={{ min: 0, step: '0.01' }}
                    value={line.cost_price}
                    disabled={needsRetry}
                    onChange={(e) => updateLine(line.key, { cost_price: e.target.value })}
                  />
                </Grid2>
                <Grid2 size={{ xs: 6, sm: 3, md: 1 }}>
                  <TextField
                    label="Mfg Date"
                    type="date"
                    fullWidth
                    size="small"
                    InputLabelProps={{ shrink: true }}
                    value={line.mfg_date}
                    disabled={needsRetry}
                    onChange={(e) => updateLine(line.key, { mfg_date: e.target.value })}
                  />
                </Grid2>
                <Grid2 size={{ xs: 6, sm: 3, md: 1 }}>
                  <TextField
                    label="Expiry (opt)"
                    type="date"
                    fullWidth
                    size="small"
                    InputLabelProps={{ shrink: true }}
                    value={line.expiry_date}
                    disabled={needsRetry}
                    onChange={(e) => updateLine(line.key, { expiry_date: e.target.value })}
                  />
                </Grid2>
              </Grid2>
            </Box>
          ))}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between">
            <Button
              variant="outlined"
              startIcon={<AddIcon />}
              disabled={needsRetry || submitting}
              onClick={() => setLines((prev) => [...prev, emptyLine()])}
            >
              Add Line
            </Button>
            <Stack direction="row" spacing={1.5}>
              <Button variant="text" disabled={submitting} onClick={resetForm}>
                Reset
              </Button>
              <Button
                variant="contained"
                color={needsRetry ? 'warning' : 'primary'}
                disabled={submitting}
                onClick={() => void handleSubmit()}
              >
                {submitting
                  ? 'Saving...'
                  : needsRetry
                    ? 'Retry Same Request'
                    : `Save Purchase (${fmtQty(
                        lines.reduce((s, l) => s + (Number(l.qty) || 0), 0),
                      )} units)`}
              </Button>
            </Stack>
          </Stack>
        </Stack>
      </Paper>
    </Stack>
  );
}
