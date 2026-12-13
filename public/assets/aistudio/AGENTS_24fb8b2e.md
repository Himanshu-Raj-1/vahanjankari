<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Provider work (Way2API, Cashfree, storage, pricing) lives in `src/lib/*.server.ts`, exposed through `src/lib/*.functions.ts`; the browser never decides price, role, payment status or ownership. Why: nothing sent by the browser is trusted.
- Admin reads use the admin's own session (RLS); admin writes go through `src/lib/admin.functions.ts`, which re-checks the role and writes an audit log. Why: one audited path for every admin change.
- Dashboard pages are components in `src/components/portal/` (`pages.tsx` for partner/user, `admin-pages.tsx` for admin); route files only wire head, search params and the component. Why: partner and user routes share the same pages.
- No Supabase Edge Functions and no host-specific APIs; hosting target is chosen only with `NITRO_PRESET`. Why: the app must deploy anywhere without code changes.
- Never log request payloads or provider responses. Why: they hold personal data.
- `/api/public/health` reports only the names of missing server settings and fixed messages about whether the database and storage accept the server, never values or data. Why: lets the owner diagnose a new host without exposing secrets.
