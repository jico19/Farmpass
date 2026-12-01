#!/usr/bin/env bash
set -euo pipefail

# FarmPass local setup script for Windows Git Bash
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "=========================================="
echo "  FarmPass Local Setup (Windows Git Bash)"
echo "=========================================="
echo ""

# 1. Pre-flight checks
if command -v python >/dev/null 2>&1; then
    SYS_PYTHON="python"
elif command -v py >/dev/null 2>&1; then
    SYS_PYTHON="py -3"
else
    echo "[ERROR] Python is not installed or not on PATH."
    echo "        Install Python 3.14+ and re-run this script."
    exit 1
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "[ERROR] Node.js / npm is not installed or not on PATH."
    echo "        Install Node.js 20+ and re-run this script."
    exit 1
fi

if [ ! -f "backend/.env" ]; then
    echo "[ERROR] Missing backend/.env"
    echo "        Place the backend .env file you received into backend/.env and re-run."
    exit 1
fi

if [ ! -f "frontend/.env" ]; then
    echo "[ERROR] Missing frontend/.env"
    echo "        Place the frontend .env file you received into frontend/.env and re-run."
    exit 1
fi

echo "[1/5] Setting up Python virtual environment..."
if [ ! -f "backend/venv/Scripts/python.exe" ]; then
    $SYS_PYTHON -m venv backend/venv
fi
VENV_PY="$ROOT_DIR/backend/venv/Scripts/python.exe"

echo "[2/5] Installing backend dependencies..."
"$VENV_PY" -m pip install --upgrade pip >/dev/null
"$VENV_PY" -m pip install -r backend/requirements/dev.txt

echo "[3/5] Checking PostgreSQL database (with SQLite fallback)..."
"$VENV_PY" - <<'PYEOF'
import os
from pathlib import Path
from dotenv import load_dotenv
import psycopg2
from psycopg2 import sql

env_path = Path("backend/.env")
load_dotenv(env_path)

def enable_sqlite_fallback(reason):
    print(f"      {reason}")
    print("      Falling back to SQLite (backend/db.sqlite3)...")
    content = env_path.read_text(encoding="utf-8")
    lines = content.splitlines()
    updated = [line for line in lines if not line.strip().startswith("USE_SQLITE=")]
    updated.append("USE_SQLITE=true")
    env_path.write_text("\n".join(updated) + "\n", encoding="utf-8")

if os.environ.get("USE_SQLITE", "").lower() == "true":
    print("      USE_SQLITE=true is set; using SQLite (backend/db.sqlite3).")
else:
    db_name = os.environ.get("DB_NAME")
    db_user = os.environ.get("DB_USER")
    db_password = os.environ.get("DB_PASSWORD")
    db_host = os.environ.get("DB_HOST") or "localhost"
    db_port = os.environ.get("DB_PORT") or "5432"

    if not db_name or not db_user:
        enable_sqlite_fallback("DB_NAME/DB_USER not configured in backend/.env.")
    else:
        try:
            conn = psycopg2.connect(
                dbname=db_name,
                user=db_user,
                password=db_password,
                host=db_host,
                port=db_port,
            )
            conn.close()
            print(f"      Connected to PostgreSQL database '{db_name}'.")
        except psycopg2.OperationalError as exc:
            msg = str(exc)
            if f'database "{db_name}" does not exist' in msg:
                print(f"      Database '{db_name}' not found. Creating it...")
                try:
                    admin_conn = psycopg2.connect(
                        dbname="postgres",
                        user=db_user,
                        password=db_password,
                        host=db_host,
                        port=db_port,
                    )
                    admin_conn.autocommit = True
                    with admin_conn.cursor() as cur:
                        cur.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(db_name)))
                    admin_conn.close()
                    print(f"      Created PostgreSQL database '{db_name}'.")
                except Exception as create_exc:
                    enable_sqlite_fallback(f"Could not create PostgreSQL database '{db_name}': {create_exc}")
            else:
                enable_sqlite_fallback(f"PostgreSQL unavailable ({db_host}:{db_port}).")
PYEOF

echo "[4/5] Running migrations, cache table, and seeding data..."
(
    cd "$ROOT_DIR/backend"
    "$VENV_PY" manage.py migrate
    "$VENV_PY" manage.py createcachetable
    FARMPASS_SEED_ENABLED=true "$VENV_PY" manage.py runscript seed_realistic_operations
)

echo "[5/5] Installing frontend dependencies..."
(
    cd "$ROOT_DIR/frontend"
    npm install
)

echo ""
echo "=========================================="
echo "  Setup Complete!"
echo "=========================================="
echo ""
echo "Open 3 Git Bash terminals to run the app:"
echo ""
echo "  Terminal 1 (Backend API):"
echo "    cd backend && ./venv/Scripts/python.exe manage.py runserver 8000"
echo ""
echo "  Terminal 2 (Background PDF/Task Worker):"
echo "    cd backend && ./venv/Scripts/python.exe manage.py db_worker"
echo ""
echo "  Terminal 3 (Frontend):"
echo "    cd frontend && npm run dev"
echo ""
echo "App URL: http://localhost:5173"
echo ""
echo "Seeded Demo Accounts (password: password123):"
echo "  - MAO Agri Staff : agri_user123"
echo "  - OPV Officer    : opv_user123"
echo "  - Inspector      : inspector_mario"
echo "  - Barangay       : brgy_lutucan"
echo "  - Farmer         : farmer_lucio"
echo ""
