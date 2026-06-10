# Web App — Product Spec

Single source of truth for what this app does and how it behaves.

## 1. Purpose

A minimal web app (1 backend + 1 frontend). The starting point — add your own features on top.

## 2. User flow

1. User opens the app URL and sees a page titled **"Web App"** with a status message: **"Server is up."**

## 3. Backend

- `GET /api/health` → `200 {ok: true}`.
- The backend uses [Elysia](https://elysiajs.com/) as the HTTP framework, running on the Bun runtime.
