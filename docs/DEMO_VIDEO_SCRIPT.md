# 3-minute demo video script + submission checklist

Record screen at 360px width for part, desktop for rest. One take, narrate.
- 0:00-0:20 Problem + login as student (student@campus360.edu). Show dashboard, attendance 75% calculators.
- 0:20-1:00 R2: Ask assistant "I need a bonafide certificate" -> verified answer, citation doc+date, office. Ask an out-of-scope question -> abstains + redirects to office.
- 1:00-1:40 R1: Tap Navigate -> route. Then Navigation: enter/scan QR-CORRIDOR-ACADEMIC-F2 (print docs/qr-codes/qr-sheet.html) -> route to CSE Lab 302 another floor, turn-by-turn, toggle Accessible (lift, no stairs).
- 1:40-2:10 R3: Faculty login marks attendance (bulk), posts assignment/notice; back to student: notification (15s polling + browser notification if permission granted; not FCM push), notice read receipt % on management.
- 2:10-2:35 R4: Student tries faculty/management action -> 403. Admin login -> audit log. Mention 429 rate limits on main writes (tests/test_rate_limits.py).
- 2:35-3:00 R5+NFR: Switch Telugu, TTS Listen, onboarding replay, 360px no h-scroll. Show `docker compose up` / `.\start.ps1` one command, pytest + npm test results, coverage.

## Submission checklist (MC-4)
- [ ] Merge campus360-phase2-polish PR to main, THEN tag: `git tag phase2-final && git push origin phase2-final` (do not tag before final merge)
- [ ] >=1 commit per member before each Mentor Connect (check `git shortlog -sn`)
- [ ] 3-minute demo video recorded from script above
- [ ] README + docs/ARCHITECTURE_ONEPAGE.svg, test evidence (docs/coverage.txt, docs/perf.txt, docs/EVAL_REPORT.json)
- [ ] Run Lighthouse per docs/LIGHTHOUSE.md and screenshot score
