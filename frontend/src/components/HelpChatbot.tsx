import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Avatar,
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  Fab,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import CloseIcon from '@mui/icons-material/Close';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import SendIcon from '@mui/icons-material/Send';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import { api, fmtCurrency, fmtQty, fmtUsd } from '../api/client';
import type { PageId } from '../types/inventory';

type BusinessQueryId =
  | 'inventory_value'
  | 'reorder'
  | 'expiry_risk'
  | 'top_sellers'
  | 'exports'
  | 'suppliers'
  | 'category_split'
  | 'buy_vs_sell';

interface BusinessQuestion {
  id: BusinessQueryId;
  question: string;
  keywords: string[];
  actionLabel: string;
  targetPage: PageId;
}

const BUSINESS_QUESTIONS: BusinessQuestion[] = [
  {
    id: 'inventory_value',
    question: 'What is our total inventory value & margin?',
    keywords: ['value', 'worth', 'capital', 'margin', 'profit', 'inventory value', 'stock value'],
    actionLabel: 'Open Analytics',
    targetPage: 'analytics',
  },
  {
    id: 'reorder',
    question: 'Which products need urgent reordering?',
    keywords: ['reorder', 'low stock', 'shortage', 'buy', 'restock', 'out of stock', 'urgent'],
    actionLabel: 'Go to Dashboard',
    targetPage: 'dashboard',
  },
  {
    id: 'expiry_risk',
    question: 'How much value is at risk from expiry?',
    keywords: ['expir', 'risk', 'loss', 'waste', 'old batch', '90 day', 'shelf life'],
    actionLabel: 'View Stock by Batch',
    targetPage: 'stock',
  },
  {
    id: 'top_sellers',
    question: 'Which products are our top sellers?',
    keywords: ['top seller', 'best', 'popular', 'demand', 'selling', 'fast moving', 'revenue'],
    actionLabel: 'Open Analytics',
    targetPage: 'analytics',
  },
  {
    id: 'exports',
    question: 'How are our export shipments performing?',
    keywords: ['export', 'shipment', 'usd', 'country', 'international', 'buyer', 'customer'],
    actionLabel: 'Open Export Products',
    targetPage: 'exports',
  },
  {
    id: 'suppliers',
    question: 'Who are our biggest suppliers?',
    keywords: ['supplier', 'vendor', 'distributor', 'partner', 'biggest'],
    actionLabel: 'Open Suppliers',
    targetPage: 'suppliers',
  },
  {
    id: 'category_split',
    question: 'What is our stock split by category?',
    keywords: ['category', 'split', 'spices', 'herbs', 'pulses', 'grains', 'oils', 'mix'],
    actionLabel: 'Open Analytics',
    targetPage: 'analytics',
  },
  {
    id: 'buy_vs_sell',
    question: 'How much did we buy vs sell overall?',
    keywords: ['buy', 'sell', 'purchase', 'sale', 'turnover', 'total sales', 'spend'],
    actionLabel: 'Open Reports & CSV',
    targetPage: 'reports',
  },
];

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  time: string;
  actionLabel?: string;
  targetPage?: PageId;
}

function nowTime(): string {
  return new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function initialMessages(): ChatMessage[] {
  return [
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Hello! 👋 Ask me about your business performance — stock value, urgent reorders, expiry risk, top sellers, export revenue, or biggest suppliers.',
      time: nowTime(),
    },
  ];
}

function matchQuestion(input: string): BusinessQuestion | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  const exact = BUSINESS_QUESTIONS.find((q) => q.question.toLowerCase() === text);
  if (exact) return exact;

  let best: BusinessQuestion | null = null;
  let bestScore = 0;
  for (const item of BUSINESS_QUESTIONS) {
    let score = 0;
    for (const kw of item.keywords) {
      if (text.includes(kw)) score += kw.length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore > 0 ? best : null;
}

async function computeBusinessAnswer(id: BusinessQueryId): Promise<string> {
  if (id === 'inventory_value') {
    const batches = await api.batchStock({ include_zero: false });
    const costValue = batches.reduce(
      (sum, b) => sum + Number(b.current_qty) * Number(b.cost_price),
      0,
    );
    const retailValue = batches.reduce(
      (sum, b) => sum + Number(b.current_qty) * Number(b.selling_price),
      0,
    );
    const margin = retailValue - costValue;
    const marginPct = retailValue > 0 ? (margin / retailValue) * 100 : 0;
    const sellableCost = batches
      .filter((b) => b.expiry_status !== 'expired')
      .reduce((sum, b) => sum + Number(b.current_qty) * Number(b.cost_price), 0);

    return (
      `Current inventory on hand across ${batches.length} active batches:\n` +
      `• Cost Value: ${fmtCurrency(costValue)} (Sellable: ${fmtCurrency(sellableCost)})\n` +
      `• Potential Sales Value: ${fmtCurrency(retailValue)}\n` +
      `• Estimated Gross Margin: ${fmtCurrency(margin)} (${marginPct.toFixed(1)}%)`
    );
  }

  if (id === 'reorder') {
    const dash = await api.dashboard();
    if (dash.low_stock_items.length === 0) {
      return 'Great news — every product is currently above its reorder level.';
    }
    const lines = dash.low_stock_items
      .slice(0, 5)
      .map(
        (p) =>
          `• ${p.name}: ${fmtQty(p.sellable_qty)} ${p.unit} left (reorder at ${fmtQty(p.reorder_level)})`,
      )
      .join('\n');
    const extra =
      dash.low_stock_items.length > 5
        ? `\n…and ${dash.low_stock_items.length - 5} more SKU(s).`
        : '';
    return `${dash.low_stock_count} product(s) are at or below reorder level:\n${lines}${extra}`;
  }

  if (id === 'expiry_risk') {
    const batches = await api.batchStock({ include_zero: false });
    const expired = batches.filter((b) => b.expiry_status === 'expired');
    const soon = batches.filter((b) => b.expiry_status === 'expiring_soon');
    const expiredVal = expired.reduce(
      (sum, b) => sum + Number(b.current_qty) * Number(b.cost_price),
      0,
    );
    const soonVal = soon.reduce(
      (sum, b) => sum + Number(b.current_qty) * Number(b.cost_price),
      0,
    );
    const earliest = soon.sort((a, b) =>
      (a.expiry_date ?? '9999').localeCompare(b.expiry_date ?? '9999'),
    )[0];
    const earliestLine = earliest
      ? `\n• Next to prioritize (FEFO): ${earliest.product_name} (${earliest.batch_no}, exp ${earliest.expiry_date})`
      : '';

    return (
      `Current expiry exposure (at cost):\n` +
      `• Expired: ${expired.length} batch(es) worth ${fmtCurrency(expiredVal)}\n` +
      `• Expiring ≤90 days: ${soon.length} batch(es) worth ${fmtCurrency(soonVal)}` +
      earliestLine
    );
  }

  if (id === 'top_sellers') {
    const movements = await api.getReport('movements', { type: 'sale' });
    if (movements.length === 0) {
      return 'No sales movements have been recorded yet.';
    }
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const m of movements) {
      const key = m.sku || m.product_name;
      const entry = map.get(key) ?? {
        name: m.product_name || m.sku,
        qty: 0,
        revenue: 0,
      };
      const qty = Math.abs(Number(m.qty) || 0);
      entry.qty += qty;
      entry.revenue += qty * (Number(m.unit_price) || 0);
      map.set(key, entry);
    }
    const top = Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 4);
    const lines = top
      .map(
        (t, i) =>
          `${i + 1}. ${t.name} — ${fmtCurrency(t.revenue)} (${fmtQty(t.qty)} units)`,
      )
      .join('\n');
    return `Top selling products by sales revenue (includes exports):\n${lines}`;
  }

  if (id === 'exports') {
    const rows = await api.listExports();
    if (rows.length === 0) {
      return 'No export shipments have been recorded yet.';
    }
    const shipments = new Set<string>();
    const countryMap = new Map<string, number>();
    let totalUsd = 0;
    let totalInr = 0;
    for (const r of rows) {
      shipments.add(r.shipment);
      const usd = Number(r.amount_usd) || 0;
      const fx = Number(r.fx_rate_inr_per_usd) || 84;
      totalUsd += usd;
      totalInr += usd * fx;
      const c = r.ship_to_country || 'Unknown';
      countryMap.set(c, (countryMap.get(c) ?? 0) + usd);
    }
    const topCountries = Array.from(countryMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([c, v]) => `${c} (${fmtUsd(v)})`)
      .join(', ');

    return (
      `Export performance summary:\n` +
      `• Shipments: ${shipments.size} (${rows.length} batches dispatched)\n` +
      `• Total Export Revenue: ${fmtUsd(totalUsd)} (≈ ${fmtCurrency(totalInr)})\n` +
      `• Top Markets: ${topCountries}`
    );
  }

  if (id === 'suppliers') {
    const rows = await api.getReport('suppliers');
    if (rows.length === 0) {
      return 'No suppliers are currently listed.';
    }
    const top = rows
      .map((s) => ({
        name: s.name,
        val: Number(s.stock_value_at_cost) || 0,
        products: Number(s.product_count) || 0,
      }))
      .sort((a, b) => b.val - a.val)
      .slice(0, 4);
    const lines = top
      .map(
        (s, i) =>
          `${i + 1}. ${s.name} — ${fmtCurrency(s.val)} (${s.products} product(s))`,
      )
      .join('\n');
    return `Top suppliers by current stock value on hand:\n${lines}`;
  }

  if (id === 'category_split') {
    const batches = await api.batchStock({ include_zero: false });
    const map = new Map<string, number>();
    let grand = 0;
    for (const b of batches) {
      const val = Number(b.current_qty) * Number(b.cost_price);
      map.set(b.category, (map.get(b.category) ?? 0) + val);
      grand += val;
    }
    const lines = Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, val]) => {
        const pct = grand > 0 ? ((val / grand) * 100).toFixed(1) : '0.0';
        const label = cat.charAt(0).toUpperCase() + cat.slice(1);
        return `• ${label}: ${fmtCurrency(val)} (${pct}%)`;
      })
      .join('\n');
    return `Stock value distribution across categories (at cost):\n${lines}`;
  }

  // buy_vs_sell
  const movements = await api.getReport('movements');
  let buyQty = 0;
  let buyValue = 0;
  let sellQty = 0;
  let sellValue = 0;
  for (const m of movements) {
    const qty = Math.abs(Number(m.qty) || 0);
    const val = qty * (Number(m.unit_price) || 0);
    if (m.type === 'purchase') {
      buyQty += qty;
      buyValue += val;
    } else if (m.type === 'sale') {
      sellQty += qty;
      sellValue += val;
    }
  }
  const sellThrough = buyQty > 0 ? (sellQty / buyQty) * 100 : 0;
  return (
    `Overall purchase vs sales activity:\n` +
    `• Purchased: ${fmtCurrency(buyValue)} (${fmtQty(buyQty)} units)\n` +
    `• Sold & Exported: ${fmtCurrency(sellValue)} (${fmtQty(sellQty)} units)\n` +
    `• Unit Sell-Through Rate: ${sellThrough.toFixed(1)}%`
  );
}

export function HelpChatbot({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typing, open]);

  const sendQuestion = async (questionText: string, preset?: BusinessQuestion) => {
    const cleaned = questionText.trim();
    if (!cleaned || typing) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: cleaned,
      time: nowTime(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setTyping(true);

    const matched = preset ?? matchQuestion(cleaned);
    try {
      if (matched) {
        const answer = await computeBusinessAnswer(matched.id);
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender: 'bot',
            text: answer,
            time: nowTime(),
            actionLabel: matched.actionLabel,
            targetPage: matched.targetPage,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender: 'bot',
            text: 'I can answer live business questions about inventory value, margins, urgent reorders, expiry risk, top sellers, export revenue, category split, and top suppliers. Tap a question below to check instantly!',
            time: nowTime(),
          },
        ]);
      }
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sender: 'bot',
          text:
            e instanceof Error
              ? `Sorry, I couldn't pull live business data right now (${e.message}).`
              : "Sorry, I couldn't pull live business data right now.",
          time: nowTime(),
        },
      ]);
    } finally {
      setTyping(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleClear = () => {
    setTyping(false);
    setMessages(initialMessages());
  };

  return (
    <>
      {!open && (
        <Tooltip title="Business Assistant" placement="left">
          <Fab
            color="primary"
            aria-label="Open business assistant"
            onClick={() => setOpen(true)}
            sx={{
              position: 'fixed',
              right: { xs: 16, sm: 24 },
              bottom: { xs: 16, sm: 24 },
              zIndex: (theme) => theme.zIndex.drawer + 2,
              boxShadow: 4,
            }}
          >
            <ChatBubbleOutlineIcon />
          </Fab>
        </Tooltip>
      )}

      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        variant="temporary"
        PaperProps={{
          sx: {
            width: { xs: '100%', sm: 400 },
            maxWidth: '100vw',
            display: 'flex',
            flexDirection: 'column',
          },
        }}
      >
        {/* Header */}
        <Box
          sx={{
            px: 2,
            py: 1.5,
            bgcolor: 'primary.main',
            color: 'primary.contrastText',
            display: 'flex',
            alignItems: 'center',
            gap: 1.25,
          }}
        >
          <Avatar sx={{ bgcolor: 'rgba(255,255,255,0.18)', width: 36, height: 36 }}>
            <SmartToyOutlinedIcon fontSize="small" />
          </Avatar>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={700} lineHeight={1.2}>
              AgriStock Assistant
            </Typography>
            <Typography variant="caption" sx={{ opacity: 0.85 }}>
              Live Business Insights
            </Typography>
          </Box>
          <Tooltip title="Clear chat">
            <IconButton
              size="small"
              color="inherit"
              onClick={handleClear}
              aria-label="Clear chat"
            >
              <DeleteSweepIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <IconButton
            size="small"
            color="inherit"
            onClick={() => setOpen(false)}
            aria-label="Close assistant"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        {/* Messages */}
        <Box
          sx={{
            flexGrow: 1,
            overflowY: 'auto',
            p: 2,
            bgcolor: 'background.default',
            display: 'flex',
            flexDirection: 'column',
            gap: 1.5,
          }}
        >
          {messages.map((msg) => {
            const isUser = msg.sender === 'user';
            return (
              <Box
                key={msg.id}
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isUser ? 'flex-end' : 'flex-start',
                }}
              >
                <Paper
                  elevation={0}
                  variant={isUser ? 'elevation' : 'outlined'}
                  sx={{
                    px: 1.75,
                    py: 1.25,
                    maxWidth: '90%',
                    borderRadius: 2.5,
                    borderTopRightRadius: isUser ? 4 : 20,
                    borderTopLeftRadius: isUser ? 20 : 4,
                    bgcolor: isUser ? 'primary.main' : 'background.paper',
                    color: isUser ? 'primary.contrastText' : 'text.primary',
                  }}
                >
                  <Typography
                    variant="body2"
                    sx={{ lineHeight: 1.5, whiteSpace: 'pre-line' }}
                  >
                    {msg.text}
                  </Typography>
                  {msg.targetPage && msg.actionLabel && (
                    <Button
                      size="small"
                      variant="outlined"
                      endIcon={<ArrowForwardIcon fontSize="small" />}
                      sx={{ mt: 1, py: 0.25, fontSize: 12 }}
                      onClick={() => {
                        onNavigate(msg.targetPage!);
                        setOpen(false);
                      }}
                    >
                      {msg.actionLabel}
                    </Button>
                  )}
                </Paper>
                <Typography variant="caption" color="text.secondary" sx={{ mt: 0.25, px: 0.5 }}>
                  {msg.time}
                </Typography>
              </Box>
            );
          })}

          {typing && (
            <Box sx={{ alignSelf: 'flex-start' }}>
              <Paper elevation={0} variant="outlined" sx={{ px: 1.75, py: 1, borderRadius: 2.5 }}>
                <Typography variant="body2" color="text.secondary">
                  Checking your latest figures...
                </Typography>
              </Paper>
            </Box>
          )}
          <div ref={endRef} />
        </Box>

        <Divider />

        {/* Business quick questions */}
        <Box sx={{ p: 1.5, bgcolor: 'background.paper' }}>
          <Typography
            variant="caption"
            fontWeight={600}
            color="text.secondary"
            display="block"
            sx={{ mb: 1 }}
          >
            Business questions
          </Typography>
          <Stack
            direction="row"
            spacing={0.75}
            useFlexGap
            flexWrap="wrap"
            sx={{ maxHeight: 140, overflowY: 'auto' }}
          >
            {BUSINESS_QUESTIONS.map((item) => (
              <Chip
                key={item.id}
                label={item.question}
                size="small"
                clickable
                variant="outlined"
                color="primary"
                disabled={typing}
                onClick={() => void sendQuestion(item.question, item)}
                sx={{ height: 'auto', py: 0.5, '& .MuiChip-label': { whiteSpace: 'normal' } }}
              />
            ))}
          </Stack>
        </Box>

        <Divider />

        {/* Input box */}
        <Box
          component="form"
          onSubmit={handleFormSubmit}
          sx={{ p: 1.5, bgcolor: 'background.paper' }}
        >
          <TextField
            size="small"
            fullWidth
            placeholder="Ask about margin, reorders, exports..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={typing}
            InputProps={{
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    type="submit"
                    size="small"
                    color="primary"
                    disabled={!input.trim() || typing}
                    aria-label="Send message"
                  >
                    <SendIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ),
            }}
          />
        </Box>
      </Drawer>
    </>
  );
}
