import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Grid2,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { api, fmtCurrency, fmtQty, generateRequestId } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { AdjustmentResult, BatchStockView } from '../types/inventory';

export function AdjustmentsPage() {
  const [batches, setBatches] = useState<BatchStockView[]>([]);
  const [batchId, setBatchId] = useState('');
  const [qty, setQty] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [reason, setReason] = useState('');
  const [requestId, setRequestId] = useState(() => generateRequestId('adj'));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<AdjustmentResult | null>(null);

  const loadBatches = async () => {
    try {
      const data = await api.batchStock({ include_zero: true });
      setBatches(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load batches');
    }
  };

  useEffect(() => {
    void loadBatches();
  }, []);

  const selectedBatch = batches.find((b) => b.batch_id === batchId) ?? null;
  const projectedQty =
    selectedBatch && qty !== '' ? Number(selectedBatch.current_qty) + Number(qty) : null;

  const openConfirm = () => {
    setErr('');
    setResult(null);
    if (!batchId) {
      setErr('Select a batch.');
      return;
    }
    const numQty = Number(qty);
    if (!qty || !Number.isFinite(numQty) || numQty === 0) {
      setErr('Enter a non-zero signed quantity (positive to add, negative to deduct).');
      return;
    }
    if (projectedQty !== null && projectedQty < 0) {
      setErr(
        `Adjustment would make stock negative (${fmtQty(projectedQty)}). Current qty is ${fmtQty(
          selectedBatch?.current_qty,
        )}.`,
      );
      return;
    }
    if (!reason.trim()) {
      setErr('Enter a reason so it can be reviewed in the confirmation dialog.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    setSubmitting(true);
    setErr('');
    try {
      const res = await api.createAdjustment({
        request_id: requestId,
        batch_id: batchId,
        qty,
        unit_price: unitPrice !== '' ? unitPrice : null,
        reason: reason.trim(),
      });
      setResult(res);
      setConfirmOpen(false);
      setBatchId('');
      setQty('');
      setUnitPrice('');
      setReason('');
      setRequestId(generateRequestId('adj'));
      await loadBatches();
    } catch (e) {
      setConfirmOpen(false);
      setErr(e instanceof Error ? e.message : 'Adjustment failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 780 }}>
      <Alert severity="info">
        The adjustment reason is displayed for operator confirmation only and is{' '}
        <strong>not added as a column</strong> to the <code>Movements</code> sheet tab.
      </Alert>

      {result && (
        <Alert severity="success" onClose={() => setResult(null)}>
          <Typography variant="body2" fontWeight={600}>
            {result.duplicate
              ? 'Duplicate adjustment ignored (already recorded).'
              : 'Stock adjustment recorded.'}
          </Typography>
          <Typography variant="caption" display="block">
            Batch: {result.movement.batch_id} · Previous: {fmtQty(result.previous_qty)} → New:{' '}
            {fmtQty(result.new_qty)} (Δ {fmtQty(result.movement.qty)})
          </Typography>
          <Typography variant="caption" display="block">
            Confirmed reason (not stored in sheet): “{result.reason}”
          </Typography>
        </Alert>
      )}

      {err && <Alert severity="error">{err}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={2.5}>
          <TextField
            select
            label="Select Batch"
            fullWidth
            required
            value={batchId}
            onChange={(e) => {
              const b = batches.find((item) => item.batch_id === e.target.value);
              setBatchId(e.target.value);
              setUnitPrice(b ? String(b.cost_price) : '');
            }}
          >
            {batches.map((b) => (
              <MenuItem key={b.batch_id} value={b.batch_id}>
                {b.product_name} · Batch {b.batch_no} · Current: {fmtQty(b.current_qty)} {b.unit}
                {b.expiry_date ? ` · Exp ${b.expiry_date}` : ' · No expiry'}
              </MenuItem>
            ))}
          </TextField>

          {selectedBatch && (
            <Box
              sx={{
                p: 1.5,
                bgcolor: 'grey.50',
                borderRadius: 1.5,
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Typography variant="body2">
                Current stock:{' '}
                <strong>
                  {fmtQty(selectedBatch.current_qty)} {selectedBatch.unit}
                </strong>{' '}
                · Cost: {fmtCurrency(selectedBatch.cost_price)}
                {projectedQty !== null && (
                  <>
                    {' '}
                    · After adjustment:{' '}
                    <strong style={{ color: projectedQty < 0 ? '#c62828' : '#1e5c2b' }}>
                      {fmtQty(projectedQty)} {selectedBatch.unit}
                    </strong>
                  </>
                )}
              </Typography>
            </Box>
          )}

          <Grid2 container spacing={2}>
            <Grid2 size={{ xs: 12, sm: 6 }}>
              <TextField
                label="Signed Quantity (e.g. -2 or +5)"
                type="number"
                fullWidth
                required
                inputProps={{ step: '0.001' }}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                helperText="Negative removes stock; positive adds stock."
              />
            </Grid2>
            <Grid2 size={{ xs: 12, sm: 6 }}>
              <TextField
                label="Unit Price (₹)"
                type="number"
                fullWidth
                inputProps={{ min: 0, step: '0.01' }}
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                helperText="Defaults to batch cost price"
              />
            </Grid2>
          </Grid2>

          <TextField
            label="Reason (shown in confirmation dialog)"
            fullWidth
            required
            multiline
            minRows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Damaged bag during unloading, expired stock write-off, physical count correction"
          />

          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
              {requestId}
            </Typography>
            <Button variant="contained" onClick={openConfirm}>
              Review & Confirm Adjustment
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Stock Adjustment"
        confirmLabel="Post Adjustment"
        confirmColor={Number(qty) < 0 ? 'warning' : 'primary'}
        loading={submitting}
        onConfirm={() => void handleConfirmSubmit()}
        onCancel={() => setConfirmOpen(false)}
      >
        <Stack spacing={1.5}>
          <Typography variant="body2">
            <strong>Batch:</strong> {selectedBatch?.product_name} ({selectedBatch?.batch_no})
          </Typography>
          <Typography variant="body2">
            <strong>Change:</strong> {Number(qty) > 0 ? `+${fmtQty(qty)}` : fmtQty(qty)}{' '}
            {selectedBatch?.unit} ({fmtQty(selectedBatch?.current_qty)} → {fmtQty(projectedQty)})
          </Typography>
          <Box sx={{ p: 1.5, bgcolor: 'grey.100', borderRadius: 1 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              Confirmed Reason (not stored in sheet columns):
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {reason.trim()}
            </Typography>
          </Box>
        </Stack>
      </ConfirmDialog>
    </Stack>
  );
}
