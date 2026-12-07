# DESIGN.md — 轻食策 · NutriAgent Design System

## 1. Visual Direction
**Warm Botanical Clinical**: A trustworthy, calm, consumer-grade nutrition workspace combining organic oat/sage warmth with clinical numeric clarity. Designed mobile-first (375px) for instant WeChat/browser sharing, scaling cleanly to desktop (1280px) two-column workbench layouts.

## 2. Color Tokens
- `--bg-canvas`: `#FAF9F5` (Warm Oat Canvas)
- `--bg-surface`: `#FFFFFF` (Elevated Card Surface)
- `--bg-subtle`: `#F2F4EF` (Soft Sage Tint)
- `--text-primary`: `#18221D` (Deep Forest Ink)
- `--text-secondary`: `#526058` (Muted Slate Sage)
- `--color-primary`: `#15803D` (Botanical Emerald — primary actions, protein/healthy status)
- `--color-primary-hover`: `#166534`
- `--color-carbs`: `#D97706` (Warm Amber — carbohydrate & calorie progress)
- `--color-fat`: `#0284C7` (Clear Sky — healthy fat indicator)
- `--color-warning`: `#B45309` (Safety guardrail & sodium/sugar alert)
- `--color-danger`: `#DC2626` (Clinical boundary alert)
- `--border-subtle`: `#E3E7DF`

## 3. Typography
- Body: `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Inter", system-ui, sans-serif`
- Numbers: `font-variant-numeric: tabular-nums` on all kcal, gram, and percentage metrics.

## 4. Accessibility & Interaction
- Minimum contrast >= 4.5:1 for all text tokens.
- Visible `:focus-visible` ring (`2px solid #15803D`, `2px` offset).
- All interactive controls use semantic `<button type="button">` or `<label htmlFor>`.
