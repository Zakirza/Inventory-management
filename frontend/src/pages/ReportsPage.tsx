import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import RefreshIcon from '@mui/icons-material/Refresh';
import { api } from '../api/client';
import type { MovementType, ReportType } from '../types/inventory';

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: 'stock_summary', label: 'Stock Summary' },
  { id: 'batch_stock', label: 'Batch Stock' },
  { id: 'movements', label: 'Movements Ledger' },
  { id: 'low_stock', label: 'Low Stock' },
  { id: 'expiry', label: 'Expiry Report' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'exports', label: 'Export Products' },
];

export function ReportsPage() {
  const [reportType, setReportType] = useState<ReportType>('stock_summary');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [sku, setSku] = useState('');
  const [movementType, setMovementType] = useState<MovementType | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [err, setErr] = useState('');

  const buildFilters = () => ({
    category:
      reportType === 'movements' || reportType === 'exports'
        ? undefined
        : category || undefined,
    search:
      reportType === 'suppliers' || reportType === 'exports'
        ? search || undefined
        : undefined,
    sku:
      reportType === 'batch_stock' ||
      reportType === 'expiry' ||
      reportType === 'movements' ||
      reportType === 'exports'
        ? sku || undefined
        : undefined,
    type: reportType === 'movements' ? movementType || undefined : undefined,
    date_from: reportType === 'movements' ? dateFrom || undefined : undefined,
    date_to: reportType === 'movements' ? dateTo || undefined : undefined,
  });

  const loadReport = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await api.getReport(reportType, buildFilters());
      setRows(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, category, movementType]);

  const handleDownloadCsv = async () => {
    setDownloading(true);
    setErr('');
    try {
      await api.downloadReportCsv(reportType, buildFilters());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'CSV download failed');
    } finally {
      setDownloading(false);
    }
  };

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <Stack spacing={2.5}>
      <Paper variant="outlined">
        <Tabs
          value={reportType}
          onChange={(_, val: ReportType) => setReportType(val)}
          variant="scrollable"
          scrollButtons="auto"
        >
          {REPORT_TABS.map((t) => (
            <Tab key={t.id} value={t.id} label={t.label} />
          ))}
        </Tabs>
      </Paper>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} flexWrap="wrap">
        {reportType !== 'movements' && reportType !== 'exports' && (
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
        )}

        {(reportType === 'suppliers' || reportType === 'exports') && (
          <TextField
            size="small"
            label={reportType === 'exports' ? 'Search shipment / customer' : 'Search supplier'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ width: { xs: '100%', md: 220 } }}
          />
        )}

        {(reportType === 'batch_stock' ||
          reportType === 'expiry' ||
          reportType === 'movements' ||
          reportType === 'exports') && (
          <TextField
            size="small"
            label="SKU filter"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            sx={{ width: { xs: '100%', md: 160 } }}
          />
        )}

        {reportType === 'movements' && (
          <>
            <TextField
              size="small"
              select
              label="Type"
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as MovementType | '')}
              sx={{ minWidth: 150 }}
            >
              <MenuItem value="">All</MenuItem>
              <MenuItem value="purchase">Purchase</MenuItem>
              <MenuItem value="sale">Sale</MenuItem>
              <MenuItem value="adjustment">Adjustment</MenuItem>
            </TextField>
            <TextField
              size="small"
              type="date"
              label="From"
              InputLabelProps={{ shrink: true }}
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
            <TextField
              size="small"
              type="date"
              label="To"
              InputLabelProps={{ shrink: true }}
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </>
        )}

        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshIcon />}
          onClick={() => void loadReport()}
          disabled={loading}
        >
          Apply
        </Button>

        <Box sx={{ flexGrow: 1 }} />

        <Button
          size="small"
          variant="contained"
          startIcon={<DownloadIcon />}
          onClick={() => void handleDownloadCsv()}
          disabled={downloading}
        >
          {downloading ? 'Exporting...' : 'Export CSV'}
        </Button>
      </Stack>

      {err && <Alert severity="error">{err}</Alert>}

      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress size={28} />
          </Box>
        ) : rows.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No records match the current report filters.
            </Typography>
          </Box>
        ) : (
          <TableContainer sx={{ maxHeight: 560 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  {columns.map((col) => (
                    <TableCell key={col} sx={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                      {col.replace(/_/g, ' ')}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row, idx) => (
                  <TableRow key={idx} hover>
                    {columns.map((col) => (
                      <TableCell key={col} sx={{ whiteSpace: 'nowrap' }}>
                        {row[col] || '—'}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Stack>
  );
}
