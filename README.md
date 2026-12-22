# Agri-Input Inventory Management

Inventory management web app for an agri-input dealer in India (seeds, fertilisers, pesticides), backed by a single Google Spreadsheet accessed exclusively by the FastAPI backend via a service account.

## Stack

- **Frontend:** React (Vite), TypeScript, MUI (mobile-friendly)
- **Backend:** Python, FastAPI, Pydantic, gspread
- **Data:** Local Excel workbook (`./data/inventory.xlsx` via `openpyxl`) by default, or Google Sheets via service account — both isolated in `backend/app/repository.py` and toggled with `STORAGE_BACKEND=excel|sheets` in `.env`

## Spreadsheet Schema

Row 1 headers (exact order, created by `backend/scripts/seed_sheet.py` for Excel or `backend/scripts/setup_sheet.py` for Google Sheets):

| Tab | Headers |
| --- | --- |
| `Products` | `sku, name, category, unit, pack_size, hsn_code, gst_rate, selling_price, reorder_level` |
| `Suppliers` | `supplier_id, name, phone, gstin, licence_no` |
| `Batches` | `batch_id, sku, batch_no, mfg_date, expiry_date, supplier_id, cost_price` |
| `Movements` | `movement_id, timestamp, batch_id, type, qty, unit_price, user_email` |
| `Stock` | `batch_id, current_qty` (formulas only — the app never writes here) |
| `Users` | `email, name, role, active` (reserved for future auth) |

## Quick Start (Excel Mode — No GCP Needed)

1. Ensure `.env` has:
   ```env
   STORAGE_BACKEND=excel
   EXCEL_FILE=./data/inventory.xlsx
   ```
2. Create tabs, formulas, and seed sample data (10 suppliers, 25 products, 35 batches, 100 movements):
   ```powershell
   backend\.venv\Scripts\python.exe backend\scripts\seed_sheet.py
   ```
   *(Close `data\inventory.xlsx` in Microsoft Excel while saving changes in the app.)*

## Optional: Google Cloud & Sheet Setup (`STORAGE_BACKEND=sheets`)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g. `agri-inventory`).
2. Enable the **Google Sheets API** under **APIs & Services → Library**.
3. Go to **IAM & Admin → Service Accounts**, create a service account, and download a **JSON key**.
4. Save the key outside git (e.g. `./secrets/service-account.json` — already ignored by `.gitignore`).
5. Create a blank Google Spreadsheet and copy its `SHEET_ID` from the URL:
   `https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit`
6. Click **Share** on the spreadsheet and grant **Editor** access to the service account's `client_email`.
7. Copy `.env.example` to `.env` and fill in `GOOGLE_KEY_FILE` and `SHEET_ID`.
8. Run the setup script:
   ```powershell
   python backend/scripts/setup_sheet.py
   ```

## Running Locally

### Backend (single worker required for in-process stock lock)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

### Tests

```powershell
cd backend
pytest
```

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests to `http://127.0.0.1:8000`.
