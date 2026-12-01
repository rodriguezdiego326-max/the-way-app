# Project memory

## Product intent & audience

- Mobile-first Reformed Christian discipleship web app
- Three core pillars: physical Bible reading, AI theological assistance, structured prayer tracking
- Implied membership/subscription model (membership preview status function exists)
- Target audience: Reformed Christians seeking structured, theology-grounded discipleship

## Brand personality & voice

- Theologically grounded in Reformed tradition (inferred from "Reformed Christian" framing)
- Disciplined, reverent tone implied by discipleship and physical-Bible-reading emphasis
- Production-grade polish expected (see global instructions in `.bolt/prompt`)

## Visual design & UX direction

- Mobile-first responsive layout
- Stack: Vite + React + JSX, Tailwind CSS, Lucide React icons; `@/` alias maps to `src/`
- Non-cookie-cutter, production-worthy aesthetic expected per `.bolt/prompt`
- Component imports should use `@/` alias, not deep relative paths

## Decisions, constraints & rationale

- Backend: Supabase (project ref `tmdozaxdvammarxsxjai`; hostname `tmdozaxdvammarxsxjai.supabase.co`)
- DB functions present:
  - `public.get_my_membership_preview_status()` — no args
  - `private.is_app_owner()` — no args
- Use of `private` schema plus `is_app_owner()` implies RLS-gated authorization model with an app-owner role
- Inspection-only constraint honored: no migrations, builds, publishes, or code changes
- Never print secrets, API keys, tokens, or full env files

## Open questions & assumptions

- Membership tier structure and gating behavior not yet specified
- App-owner role definition and privileges unknown
- Full feature surface beyond the three pillars not yet detailed
- AI theological assistance UX flow and safety guardrails unspecified