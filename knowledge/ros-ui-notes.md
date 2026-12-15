# ROS UI notes (observations)

These are **observations of the QA site, not requirements**. Each fact says where it came from. They can go stale when the app changes, and they never override a test case: if a note contradicts a case, the generator asks a question instead of guessing (see `.claude/agents/test-generator.md`). Only add a fact after it has been seen; mark anything not confirmed as "not tested".

Environment: login host `qalogin.workpulse.com`, app `qasite.workpulse.com` (QA). All dates below are when the fact was observed.

## Login (observed 2026-12-15, `scripts/inspect-login.mts`, `tests/auth/login.spec.ts`)

- The login page has three required fields: **Username**, **Password**, **Access ID**, and a **Login** button (textboxes found by role and name).
- A valid login lands on `https://qasite.workpulse.com/Home/Dashboard`, page title "Dashboard - Workpulse".
- Wrong password shows the error "Invalid username or password" and stays on the login page (LOCAL-02, tagged `@single-attempt`; counts toward lockout, so it is run once and only when asked).
- Empty username and password (Access ID filled) show "The Username field is required." and "The Password field is required." with no login (LOCAL-03).
- The saved session in `.auth/user.json` opens the app without logging in again (LOCAL-04).

## Home and navigation (observed 2026-12-15, `scripts/inspect-workflows.mts`)

- The home page sidebar shows app links as icons (accessible names such as "Unified Plan", "Audit", "Book", "Projects"). Unified Plan links to `/UnifiedPlan`.
- The sidebar renders after the page `load` event; waiting for `waitUntil: 'networkidle'` on the home page timed out after 30 s, so use `load` and wait for the element instead.
- Unified Plan opens at `/UnifiedPlan#/wp/#/unifiedplan/web/actioncenter`. Its sidebar has **Action Center**, **Configuration** (a button) and **Workflows** (a link).
- Workflows URL: `https://qasite.workpulse.com/UnifiedPlan#/wp/#/unifiedplan/config/workflows`, page title "Unified Plan - Workpulse".

## The Unified Plan screens are inside an iframe (observed 2026-12-15, `scripts/inspect-workflows.mts`, `scripts/inspect-workflow-validation.mts`)

- The content area of the Workflows page is the first `iframe`, `src="/wp/#/unifiedplan/config/workflows"`. The page itself holds only the sidebar and the top bar.
- Other iframes exist on the page (`NotificationCards`, a help modal, a login `checksession` frame), so the content iframe is selected by its `src` (`iframe[src*="unifiedplan"]`), not by position.
- The New Workflow dialog (`role=dialog`) and the list (`table`) are both inside that iframe.

## Workflows list (observed 2026-12-15, `scripts/inspect-workflows.mts`, `scripts/inspect-workflow-validation.mts`)

- Column headings: WORKFLOW, VERSION, RULES, STEPS, CLOSED LOOP, WORK ITEMS, STATUS, ACTIONS.
- A search box with placeholder "Search workflow or module..." (empty by default).
- A footer "Showing 1–17 of 17" and "Rows per page:". On 2026-12-15 there were 17 workflows (the count changes when data is added; read it from the footer).
- A **New Workflow** button exists (role button).
- ACTIONS column: every row has an icon button titled "Open workflow"; some rows also have "Publish" or "Activate" buttons. There is no dropdown menu. None of these were clicked, except "Open workflow" once by mistake during inspection (it only opened the workflow).

## New Workflow dialog (observed 2026-12-15, `scripts/inspect-workflows.mts`)

- Title "New Workflow", buttons **Cancel** and **Save**.
- **Name**: textbox, placeholder "e.g. Food Cost Recovery", a counter showing "0/150", help text "The workflow family name shown in the configurator list. Must be unique within the app." The 150 limit and the uniqueness rule come from the counter and help text; rejection of a 151-character or duplicate name has **not been tested**.
- **App**: dropdown, placeholder "Select app", help text "The module this workflow belongs to — decides which metrics can trigger it. Fixed after creation." Options: Asset, Audit, Book, Desk, Drive Thru, GiSMo, Inventory, Labor, People, Sales, Tip Pool.
- **Status**: dropdown, default "Draft". Options: Active, Draft, Disabled. Help text for Draft: "Draft — not running; no work items are created. Set to Active to start. Publishing a version does not start it."
- **SLA warning at (%)**: number field, default 75.
- **Location scope**: button "Choose locations"; shows "All my locations" by default.
- **Lifecycle statuses**: an "Add Status" button and three pre-filled rows: Open (Initial selected), In Progress, Done (Terminal checked). Each row has a "Status name" textbox, an "Initial" radio and a "Terminal" checkbox.
- The dialog has **no field named "Module" or "Form"**, and **"DD_Foodquality" is not listed** in any dropdown of this dialog. Whether a form is chosen later (for example in rules or steps) has not been looked at.

## Validation with a blank name (observed 2026-12-15, `scripts/inspect-workflow-validation.mts`, `tests/unified-plan/workflows.spec.ts`)

- With Name and App left empty, clicking Save shows a warning **toast** titled "Unified Plan" with the text **"A name and an app are required."** (the message names both fields because App was also empty; a blank name with an App selected was not tested).
- The toast appears at the top right, **outside the dialog**, inside the same iframe. The browser's own field validation does not fire.
- The dialog **stays open** and the list is unchanged (17 rows before and after).
- The toast has `role="alert"` in the page, but `getByRole('alert')` did not find it in Playwright; `getByText('A name and an app are required.', { exact: true })` does.

## Known mismatch with a case (observed 2026-12-15)

- **TC-154916** ("create an Audit workflow as Draft with valid name, module and form") says to select a module and a form. The dialog has App and Status but no Form field and no DD_Foodquality. A human override set it to NEEDS_CLARIFICATION (by Shobhit, 2026-12-15) and it is on hold in `config/pilot.json` until the case author says where the form is chosen.
