# Web App — Product Spec

Single source of truth for what this app does and how it behaves. Behavior is **exact and deterministic**.
This starter ships one trivial feature (echo) to demonstrate the conventions; replace it with your own.

## 1. Purpose
A spec-driven web app (1 backend + 1 frontend) wired so each atomic commit auto-extracts into a fair
benchmark task. Built with Bun + Elysia (typed routes via TypeBox — the schema in code is the contract).

## 2. Feature: echo
- `echo(text)` returns `{ echo: text, length: text.length }`. Deterministic.

## 3. User flow
1. User opens the app and sees a textbox labelled **"Text"** and an **"Echo"** button, plus an empty
   results region (role `status`).
2. User types text and presses **Echo**.
3. The results region shows the **echo** (the text) and its **length** (an integer).
4. Empty text yields echo `""` and length `0`.

## 4. Contracts
- **Backend:** `GET /api/health → 200 {ok:true}`; `POST /api/echo {text:string} → 200 {echo, length}`;
  invalid body → `422` (Elysia validation). Schema defined in code via TypeBox (see `src/server.ts`).
- **UI handles** (the UI may be built any way as long as these hold):
  | handle | role / name | shows |
  |---|---|---|
  | input | textbox, name "Text" | the user's text |
  | echo | button, name "Echo" | — |
  | results | role `status`, `data-testid="results"` | container |
  | echo | `data-testid="echo"` | the echoed text |
  | length | `data-testid="length"` | the integer length |

## 5. Determinism
Pure functions only (no clock/rng/network in logic).
