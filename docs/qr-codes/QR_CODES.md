# Campus360 QR codes — print & place

R1 requires QR codes at 5 corridor points. Campus360 has **6 corridor-junction QR codes** plus 7 entrance/office codes (13 total).
Each QR encodes its code (e.g. `QR-CORRIDOR-ACADEMIC-F2`); scanning in Navigation (or typing the code) calls `GET /api/navigation/qr/{code}` and sets that node as the route start.

| Code | Location | Building | Floor | Type |
|---|---|---|---|---|
| `QR-ACADEMIC-ENTRANCE` | Academic Block Main Entrance | Academic Block | G1 | entrance |
| `QR-ACCOUNTS` | Accounts & Fees Office | Admin Block | G1 | office |
| `QR-ADMIN-ENTRANCE` | Admin Block Main Entrance | Admin Block | G1 | entrance |
| `QR-CORRIDOR-ACADEMIC-F1` | Academic Block F1 Landing | Academic Block | F1 | junction |
| `QR-CORRIDOR-ACADEMIC-F2` | Academic Block F2 Corridor | Academic Block | F2 | junction |
| `QR-CORRIDOR-ACADEMIC-F3` | Academic Block F3 Corridor | Academic Block | F3 | junction |
| `QR-CORRIDOR-ACADEMIC-G1` | Academic Block G1 Corridor Junction (Lobby) | Academic Block | G1 | junction |
| `QR-CORRIDOR-ADMIN-F1` | Admin Block F1 Central Corridor | Admin Block | F1 | junction |
| `QR-CORRIDOR-ADMIN-G1` | Admin Block G1 Corridor Junction (Lobby) | Admin Block | G1 | junction |
| `QR-EXAM-CELL` | Examination Cell | Admin Block | F1 | office |
| `QR-HOSTEL-OFFICE` | Hostel Office | Admin Block | G1 | office |
| `QR-LIBRARY` | Central Library | Academic Block | F2 | office |
| `QR-PLACEMENT` | Training & Placement Cell | Academic Block | F3 | office |

Printable sheet: open `qr-sheet.html` in a browser and print (Ctrl+P). SVG per code (printable, scales cleanly) in this folder.
