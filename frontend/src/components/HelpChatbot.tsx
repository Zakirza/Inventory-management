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
import type { PageId } from '../types/inventory';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
  keywords: string[];
  actionLabel?: string;
  targetPage?: PageId;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'fefo',
    question: 'What is FEFO sales allocation?',
    answer:
      'FEFO stands for First-Expiry, First-Out. When you record a sale, AgriStock automatically picks batches with the earliest expiry date first, skips expired batches, splits across multiple batches if needed, and uses batches with no expiry date last.',
    keywords: ['fefo', 'expiry', 'sale', 'split', 'allocate', 'order'],
    actionLabel: 'Open Sales Entry',
    targetPage: 'sales',
  },
  {
    id: 'alerts',
    question: 'How do I check low stock & expiring items?',
    answer:
      'Open the Dashboard to see three live alerts calculated in IST (Asia/Kolkata): Low Stock SKUs (where sellable qty is at or below reorder level), Expired Batches, and Batches Expiring Within 90 Days.',
    keywords: ['low stock', 'expiring', 'alert', '90', 'dashboard', 'reorder'],
    actionLabel: 'Go to Dashboard',
    targetPage: 'dashboard',
  },
  {
    id: 'purchase',
    question: 'How do I record a purchase entry?',
    answer:
      'Go to Purchase Entry, choose a supplier, and add one or more product lines with batch number, qty, cost price, and optional mfg/expiry dates. Each entry carries a unique Request ID so retries never create duplicate batches.',
    keywords: ['purchase', 'buy', 'supplier', 'receive', 'stock in', 'batch'],
    actionLabel: 'Open Purchase Entry',
    targetPage: 'purchases',
  },
  {
    id: 'expired',
    question: "Why can't I sell an expired batch?",
    answer:
      'To protect farmers and follow agri-input regulations, batches whose expiry date is before today (IST) are blocked from sales and excluded from sellable stock. You can review or write them off from Adjustments.',
    keywords: ['expired', 'block', 'cannot sell', 'old batch', 'write off'],
    actionLabel: 'View Stock by Batch',
    targetPage: 'stock',
  },
  {
    id: 'adjustments',
    question: 'How do stock adjustments work?',
    answer:
      'On the Adjustments screen, select a batch, enter a signed quantity (negative to deduct, positive to add), and provide a reason. A confirmation dialog shows the reason before posting. Adjustments never allow stock to go below zero.',
    keywords: ['adjust', 'damage', 'loss', 'correction', 'reason', 'negative'],
    actionLabel: 'Open Adjustments',
    targetPage: 'adjustments',
  },
  {
    id: 'exports',
    question: 'How do Export Products shipments work?',
    answer:
      'Open Export Products to see every exported batch with its shipment number, destination country, customer name, and USD amount. Click "New Export Shipment" whenever you need to dispatch a new order—batches are allocated automatically via FEFO.',
    keywords: ['export', 'shipment', 'country', 'usd', 'customer', 'international', 'dispatch'],
    actionLabel: 'Open Export Products',
    targetPage: 'exports',
  },
  {
    id: 'reports',
    question: 'How do I export CSV reports?',
    answer:
      'Open Reports & CSV, choose one of the five tabs (Stock Summary, Batch Stock, Movements Ledger, Low Stock, or Expiry Report), apply any filters, and click Export CSV to download a spreadsheet-ready file.',
    keywords: ['csv', 'report', 'export', 'download', 'ledger', 'movements'],
    actionLabel: 'Open Reports & CSV',
    targetPage: 'reports',
  },
  {
    id: 'roles',
    question: 'What can Admin, Staff & Viewer do?',
    answer:
      'Admin has full access including adding/editing Products and Suppliers. Staff can view data and record Purchases, Sales, and Adjustments. Viewer is read-only (Dashboard, Stock, Sales Preview, and Reports). Every movement logs your real email.',
    keywords: ['role', 'admin', 'staff', 'viewer', 'permission', 'login', 'user'],
  },
  {
    id: 'excel-lock',
    question: 'What if Excel says the file is locked?',
    answer:
      'Windows locks inventory.xlsx while it is open in Microsoft Excel. You can open it anytime to inspect formulas and rows—just close Excel before saving new purchases, sales, or adjustments in AgriStock.',
    keywords: ['excel', 'lock', 'permission', 'xlsx', 'busy', 'save'],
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
      text: 'Hello! 👋 How can I help you manage your inventory today? You can tap a quick question below or ask me about stock, sales, exports, reports, or Excel.',
      time: nowTime(),
    },
  ];
}

function matchFaq(input: string): FaqItem | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  const exact = FAQ_ITEMS.find((item) => item.question.toLowerCase() === text);
  if (exact) return exact;
  let best: FaqItem | null = null;
  let bestScore = 0;
  for (const item of FAQ_ITEMS) {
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

export function HelpChatbot({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typing, open]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const sendQuestion = (questionText: string, preset?: FaqItem) => {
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

    const matched = preset ?? matchFaq(cleaned);
    timerRef.current = window.setTimeout(() => {
      const botMsg: ChatMessage = matched
        ? {
            id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender: 'bot',
            text: matched.answer,
            time: nowTime(),
            actionLabel: matched.actionLabel,
            targetPage: matched.targetPage,
          }
        : {
            id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender: 'bot',
            text: "I can help with FEFO sales, purchases, export shipments, low-stock alerts, adjustments, CSV reports, user roles, or Excel file locks. Try picking one of the quick questions below!",
            time: nowTime(),
          };
      setMessages((prev) => [...prev, botMsg]);
      setTyping(false);
      timerRef.current = null;
    }, 280);
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  const handleClear = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setTyping(false);
    setMessages(initialMessages());
  };

  return (
    <>
      {!open && (
        <Tooltip title="Quick Help Assistant" placement="left">
          <Fab
            color="primary"
            aria-label="Open help chatbot"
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
            width: { xs: '100%', sm: 380 },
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
              Inventory Help Assistant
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
                    maxWidth: '88%',
                    borderRadius: 2.5,
                    borderTopRightRadius: isUser ? 4 : 20,
                    borderTopLeftRadius: isUser ? 20 : 4,
                    bgcolor: isUser ? 'primary.main' : 'background.paper',
                    color: isUser ? 'primary.contrastText' : 'text.primary',
                  }}
                >
                  <Typography variant="body2" sx={{ lineHeight: 1.45 }}>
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
                  Typing...
                </Typography>
              </Paper>
            </Box>
          )}
          <div ref={endRef} />
        </Box>

        <Divider />

        {/* Hardcoded quick questions */}
        <Box sx={{ p: 1.5, bgcolor: 'background.paper' }}>
          <Typography
            variant="caption"
            fontWeight={600}
            color="text.secondary"
            display="block"
            sx={{ mb: 1 }}
          >
            Suggested questions
          </Typography>
          <Stack
            direction="row"
            spacing={0.75}
            useFlexGap
            flexWrap="wrap"
            sx={{ maxHeight: 132, overflowY: 'auto' }}
          >
            {FAQ_ITEMS.map((item) => (
              <Chip
                key={item.id}
                label={item.question}
                size="small"
                clickable
                variant="outlined"
                color="primary"
                disabled={typing}
                onClick={() => sendQuestion(item.question, item)}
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
            placeholder="Ask me anything about AgriStock..."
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
