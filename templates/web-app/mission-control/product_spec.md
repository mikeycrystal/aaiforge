# Web App — Product Spec  (STARTER — replace the echo feature with your own)

Single source of truth for what this app does and how it behaves. Behavior is **exact and deterministic**.
This starter ships one trivial feature (echo) to demonstrate the conventions end-to-end; replace it.

## 1. Purpose
A minimal spec-driven web app (1 backend + 1 frontend) wired so that each spec-first commit auto-extracts
into a fair benchmark task.

## 2. Feature: echo
- `echo(text)` returns `{ echo: text, length: <number of characters in text> }`. Deterministic.

## 3. User flow
1. User opens the app and sees a textbox labelled **"Text"** and an **"Echo"** button, plus an empty
   results region (role `status`).
2. User types text and presses **Echo**.
3. The results region shows the **echo** (the text) and its **length** (an integer).
4. Empty text yields echo `""` and length `0`.

## 4. Contracts
See `openapi.yaml` for the wire contract. Summary:
- `GET /api/health -> 200 {ok:true}`
- `POST /api/echo {text} -> 200 {echo, length}`; `400 {error}` if `text` is missing/not a string.
- **UI handles** (the UI may be built any way as long as these hold):
  | handle | role / name | shows |
  |---|---|---|
  | input | textbox, name "Text" | the user's text |
  | echo (button) | button, name "Echo" | — |
  | results | role `status`, `data-testid="results"` | container |
  | echo (value) | `data-testid="echo"` | the echoed text |
  | length | `data-testid="length"` | the integer length |

## 5. Determinism
Pure functions only (no clock/rng/network in logic).
