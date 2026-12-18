# Campus360 Frontend

React + TypeScript + Vite + Tailwind CSS v4 frontend for Campus360.

## Prerequisites
- Node.js 20+ (tested on Node 24)
- Running Campus360 backend on `http://localhost:8000` (see root `start.ps1` or `start.sh`)

## Environment Variable
Copy `.env.example` to `.env` if you want to override the API base URL:
```env
VITE_API_URL=http://localhost:8000
```

## Run Commands
```bash
cd frontend
npm install
npm run dev      # http://localhost:5173
npm run build    # Type-check + production bundle
```

## Demo Seed Accounts
| Role | Email | Password |
|---|---|---|
| `student` | `student@campus360.edu` | `Student@123` |
| `faculty` | `faculty@campus360.edu` | `Faculty@123` |
| `management` | `management@campus360.edu` | `Management@123` |
| `admin` | `admin@campus360.edu` | `Admin@123` |
