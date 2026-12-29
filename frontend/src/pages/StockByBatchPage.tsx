import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { api, fmtCurrency, fmtQty } from '../api/client';
import { CategoryChip, ExpiryChip } from '../components/StatusChip';
import type { BatchStockView, ExpiryStatus, Supplier } from '../types/inventory';

export function StockByBatchPage() {
  const [rows, setRows] = useState<BatchStockView[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [status, setStatus] = useState<ExpiryStatus | ''>('');
  const [includeZero, setIncludeZero] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const loadData = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await api.batchStock({
        sku: sku || undefined,
        category: category || undefined,
        supplier_id: supplierId || undefined,
        status: status || undefined,
        include_zero: includeZero,
      });
      setRows(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load batch stock');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .listSuppliers()
      .then(setSuppliers)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, supplierId, status, includeZero]);

  return (
    <Stack spacing={2.5}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} flexWrap="wrap">
        <TextField
          size="small"
          label="SKU"
          value={sku}
          onChange={(e) => setSku(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void loadData();
          }}
          sx={{ width: { xs: '100%', md: 160 } }}
        />
        <TextField
          size="small"
          select
          label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          sx={{ minWidth: 150 }}
        >
          <MenuItem value="">All</MenuItem>
          <MenuItem value="spices">Spices</MenuItem>
          <MenuItem value="herbs">Herbs</MenuItem>
          <MenuItem value="pulses">Pulses</MenuItem>
          <MenuItem value="grains">Grains</MenuItem>
          <MenuItem value="oils">Oils</MenuItem>
          <MenuItem value="other">Other</MenuItem>
        </TextField>
        <TextField
          size="small"
          select
          label="Supplier"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          sx={{ minWidth: 190 }}
        >
          <MenuItem value="">All suppliers</MenuItem>
          {suppliers.map((s) => (
            <MenuItem key={s.supplier_id} value={s.supplier_id}>
              {s.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          select
          label="Expiry Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as ExpiryStatus | '')}
          sx={{ minWidth: 170 }}
        >
          <MenuItem value="">All statuses</MenuItem>
          <MenuItem value="ok">OK (&gt;90 days)</MenuItem>
          <MenuItem value="expiring_soon">Expiring ≤90 days</MenuItem>
          <MenuItem value="expired">Expired</MenuItem>
          <MenuItem value="no_expiry">No expiry</MenuItem>
        </TextField>
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={includeZero}
              onChange={(e) => setIncludeZero(e.target.checked)}
            />
          }
          label="Show empty batches"
        />
        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshIcon />}
          onClick={() => void loadData()}
          disabled={loading}
        >
          Refresh
        </Button>
      </Stack>

      {err && <Alert severity="error">{err}</Alert>}

      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Product</TableCell>
                <TableCell>Category</TableCell>
                <TableCell>Batch No</TableCell>
                <TableCell>Supplier</TableCell>
                <TableCell>Mfg Date</TableCell>
                <TableCell>Expiry Date</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Cost</TableCell>
                <TableCell align="right">Current Qty</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      No matching batches found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {rows.map((b) => (
                <TableRow key={b.batch_id} hover>
                  <TableCell>
                    <Typography variant="body2" fontWeight={500}>
                      {b.product_name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                      {b.sku} · {b.pack_size}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <CategoryChip category={b.category} />
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{b.batch_no}</TableCell>
                  <TableCell>{b.supplier_name}</TableCell>
                  <TableCell>{b.mfg_date ?? '—'}</TableCell>
                  <TableCell>{b.expiry_date ?? '—'}</TableCell>
                  <TableCell>
                    <ExpiryChip status={b.expiry_status} daysToExpiry={b.days_to_expiry} />
                  </TableCell>
                  <TableCell align="right">{fmtCurrency(b.cost_price)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    {fmtQty(b.current_qty)} {b.unit}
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
