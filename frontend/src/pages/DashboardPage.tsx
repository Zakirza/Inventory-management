import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid2,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { api, fmtQty } from '../api/client';
import { CategoryChip, ExpiryChip } from '../components/StatusChip';
import type { DashboardSummary, PageId } from '../types/inventory';

function StatBox({
  title,
  value,
  hint,
  tone,
  actionLabel,
  onAction,
}: {
  title: string;
  value: number;
  hint: string;
  tone: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Card variant="outlined" sx={{ height: '100%', borderLeft: `4px solid ${tone}` }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary" fontWeight={500}>
          {title}
        </Typography>
        <Typography variant="h4" fontWeight={700} sx={{ my: 0.5, color: tone }}>
          {value}
        </Typography>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
          {actionLabel && onAction && (
            <Button size="small" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

export function DashboardPage({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const fetchDashboard = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await api.dashboard();
      setSummary(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDashboard();
  }, []);

  if (loading && !summary) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Stack spacing={3}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ sm: 'center' }}
        spacing={1}
      >
        <Typography variant="body2" color="text.secondary">
          As of {summary?.as_of_date ?? '—'} (Asia/Kolkata)
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="contained" size="small" onClick={() => onNavigate('sales')}>
            New Sale
          </Button>
          <Button variant="outlined" size="small" onClick={() => onNavigate('purchases')}>
            New Purchase
          </Button>
          <Button
            size="small"
            startIcon={<RefreshIcon />}
            onClick={() => void fetchDashboard()}
            disabled={loading}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {err && <Alert severity="error">{err}</Alert>}

      {summary && (
        <>
          <Grid2 container spacing={2}>
            <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
              <StatBox
                title="Low Stock SKUs"
                value={summary.low_stock_count}
                hint={`of ${summary.total_products} products`}
                tone="#c62828"
                actionLabel="Restock"
                onAction={() => onNavigate('purchases')}
              />
            </Grid2>
            <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
              <StatBox
                title="Expired Batches"
                value={summary.expired_batch_count}
                hint="Blocked from FEFO sales"
                tone="#b71c1c"
                actionLabel="Adjust"
                onAction={() => onNavigate('adjustments')}
              />
            </Grid2>
            <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
              <StatBox
                title="Expiring Within 90 Days"
                value={summary.expiring_soon_count}
                hint="Sell first via FEFO"
                tone="#d86a00"
                actionLabel="View"
                onAction={() => onNavigate('stock')}
              />
            </Grid2>
            <Grid2 size={{ xs: 12, sm: 6, lg: 3 }}>
              <StatBox
                title="Suppliers"
                value={summary.total_suppliers}
                hint="Active vendors"
                tone="#1e5c2b"
                actionLabel="Manage"
                onAction={() => onNavigate('suppliers')}
              />
            </Grid2>
          </Grid2>

          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle1" fontWeight={600}>
                Low Stock Alerts (Sellable ≤ Reorder Level)
              </Typography>
            </Box>
            {summary.low_stock_items.length === 0 ? (
              <Box sx={{ p: 3 }}>
                <Typography color="text.secondary" variant="body2">
                  All products are above their reorder level.
                </Typography>
              </Box>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>SKU</TableCell>
                      <TableCell>Product</TableCell>
                      <TableCell>Category</TableCell>
                      <TableCell align="right">Sellable</TableCell>
                      <TableCell align="right">Expired</TableCell>
                      <TableCell align="right">Reorder At</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {summary.low_stock_items.map((item) => (
                      <TableRow key={item.sku} hover>
                        <TableCell sx={{ fontFamily: 'monospace' }}>{item.sku}</TableCell>
                        <TableCell>
                          {item.name} ({item.pack_size})
                        </TableCell>
                        <TableCell>
                          <CategoryChip category={item.category} />
                        </TableCell>
                        <TableCell align="right" sx={{ color: 'error.main', fontWeight: 600 }}>
                          {fmtQty(item.sellable_qty)} {item.unit}
                        </TableCell>
                        <TableCell align="right">{fmtQty(item.expired_qty)}</TableCell>
                        <TableCell align="right">{fmtQty(item.reorder_level)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Paper>

          <Grid2 container spacing={2}>
            <Grid2 size={{ xs: 12, lg: 6 }}>
              <Paper variant="outlined" sx={{ overflow: 'hidden', height: '100%' }}>
                <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
                  <Typography variant="subtitle1" fontWeight={600} color="error.main">
                    Expired Stock On Hand
                  </Typography>
                </Box>
                {summary.expired_batches.length === 0 ? (
                  <Box sx={{ p: 3 }}>
                    <Typography color="text.secondary" variant="body2">
                      No expired batches currently have positive stock.
                    </Typography>
                  </Box>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Product / Batch</TableCell>
                          <TableCell>Expiry</TableCell>
                          <TableCell align="right">Qty</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {summary.expired_batches.map((b) => (
                          <TableRow key={b.batch_id} hover>
                            <TableCell>
                              <Typography variant="body2" fontWeight={500}>
                                {b.product_name}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {b.batch_no} · {b.supplier_name}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Stack spacing={0.5} alignItems="flex-start">
                                <Typography variant="caption">{b.expiry_date}</Typography>
                                <ExpiryChip
                                  status={b.expiry_status}
                                  daysToExpiry={b.days_to_expiry}
                                />
                              </Stack>
                            </TableCell>
                            <TableCell align="right">
                              {fmtQty(b.current_qty)} {b.unit}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Paper>
            </Grid2>

            <Grid2 size={{ xs: 12, lg: 6 }}>
              <Paper variant="outlined" sx={{ overflow: 'hidden', height: '100%' }}>
                <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
                  <Typography variant="subtitle1" fontWeight={600} color="warning.dark">
                    Expiring Within 90 Days
                  </Typography>
                </Box>
                {summary.expiring_soon_batches.length === 0 ? (
                  <Box sx={{ p: 3 }}>
                    <Typography color="text.secondary" variant="body2">
                      No batches expire within the next 90 days.
                    </Typography>
                  </Box>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Product / Batch</TableCell>
                          <TableCell>Expiry</TableCell>
                          <TableCell align="right">Qty</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {summary.expiring_soon_batches.map((b) => (
                          <TableRow key={b.batch_id} hover>
                            <TableCell>
                              <Typography variant="body2" fontWeight={500}>
                                {b.product_name}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {b.batch_no} · {b.supplier_name}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Stack spacing={0.5} alignItems="flex-start">
                                <Typography variant="caption">{b.expiry_date}</Typography>
                                <ExpiryChip
                                  status={b.expiry_status}
                                  daysToExpiry={b.days_to_expiry}
                                />
                              </Stack>
                            </TableCell>
                            <TableCell align="right">
                              {fmtQty(b.current_qty)} {b.unit}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Paper>
            </Grid2>
          </Grid2>
        </>
      )}
    </Stack>
  );
}
