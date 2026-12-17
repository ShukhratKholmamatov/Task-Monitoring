# Design system

Calm, minimal, professional. Thin borders instead of shadows, 6 px radius, no gradients or decorative illustrations.
Implementation: Tailwind with CSS-variable tokens (`frontend/src/index.css`, `tailwind.config.js`), primitives in
`frontend/src/components/ui.tsx`, task-specific bits in `components/task-bits.tsx`.

## Tokens
| Token | Light | Dark | Use |
|---|---|---|---|
| `brand` | #183653 | #94B3D4 | primary buttons, active nav, wordmark |
| `accent` | #2563EB | #6091FA | links, focus ring, selection, progress |
| `bg` | #F8FAFC | #0D1117 | page background |
| `surface` | #FFFFFF | #161B22 | cards, inputs, dialogs |
| `subtle` | #F1F5F9 | #212832 | hover, table header, zebra |
| `fg` | #0F172A | #E6EDF3 | text |
| `muted` | #64748B | #8B98A8 | secondary text |
| `line` | #E2E8F0 | #303844 | borders |
| `success` / `warning` / `danger` | #059669 / #D97706 / #DC2626 | lighter variants | status semantics |

Text on surfaces meets WCAG AA (fg/surface ≈ 17:1, muted/surface ≈ 4.8:1; accent links ≈ 5.2:1).
Theme: light / dark / system (header menu), stored per browser; dark mode is a `.dark` class swap of the same tokens.

## Typography & spacing
Inter Variable, bundled locally (`@fontsource-variable/inter`), base 14 px. Headings 18 px semibold (page), 14 px semibold
(section). Section labels: 11 px uppercase, tracked. Spacing scale = Tailwind 4 px steps; cards use 12–16 px padding.

## Status & priority
- Status badges: dot + label; colors — new (neutral), in progress (blue), under review (violet), changes requested (amber),
  awaiting approval (teal), on hold (grey), completed (green), cancelled (struck-through grey). Overdue is a separate red badge.
- Priority: flag icon — urgent (red, filled), high (amber, filled), normal (blue outline), low (grey outline).
  Labels in Uzbek: Tezkor, Muhim, Oddiy, Past.

## Components
Button (primary/secondary/ghost/danger/success, sm/md), IconButton (always labelled), Badge, Avatar (initials + user color),
ProgressBar (role=progressbar), Modal (Radix Dialog: focus trap, Esc), Menu (Radix Dropdown), Segmented control, Tabs,
Toggle (role=switch), Section card, PageHeader, Toasts (aria-live), Loading skeletons, EmptyState, ErrorState
(distinguishes offline / error / no access / not found).

## Layout
Sidebar 228 px (collapsible to 52 px, drawer on mobile), 48 px header with global search (Ctrl+K), New task (N),
notifications and user menu. Content max width 1440 px. Every page has loading, empty, error, permission-denied states.

## Interaction
Keyboard: Ctrl+K search, N new task, Esc close, Ctrl+Enter submit forms/comments, ? shortcut help; shortcuts never fire
while typing. Animations limited to color transitions; `prefers-reduced-motion` disables them. Charts are restrained
(three colors, no animation).

## Localization
`frontend/src/i18n/strings.ts`: one `[uz, ru, en]` tuple per key. Uzbek (Latin) is default; terminology follows the
brief (Boshqaruv paneli, Mening vazifalarim, Barcha vazifalar, Haftalik ish reja, Tasdiqlash, Hujjatlar, Xodimlar,
Hisobotlar, Kalendar, Bajarilmoqda, Tekshiruvda, Qayta ishlashga yuborilgan, Bajarilgan, Muddati o‘tgan). Server-side
texts (Telegram, reports) live in `backend/apps/core/i18n.py` and `reports/builder.py`.
