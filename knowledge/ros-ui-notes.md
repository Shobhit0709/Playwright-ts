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
- Later observation (2026-12-15, `scripts/inspect-workflow-editor.mts`): the form is not chosen on the workflow. It is chosen per trigger rule, in the Add Rule dialog under "Entity scope" (a list of about 60 forms; DD_Foodquality is not in it).

## Creating a workflow and the editor (observed 2026-12-15, `scripts/inspect-workflow-editor.mts`, QA)

Inspection workflow: `AUTO-INSPECT-20261215132858211` (id 40), created once, never published or activated.

- Saving the New Workflow dialog (App Audit, Status Draft, other fields default) shows a success toast titled "Unified Plan" with the text **"Workflow created"** (class `toast fade wp-toast show success`, `role="alert"`). It is inside the iframe, outside the dialog, top right. The dialog closes and the **editor opens in place**: the iframe moves to `/wp/#/unifiedplan/config/workflows/40` while the **outer page URL stays** `https://qasite.workpulse.com/UnifiedPlan#/wp/#/unifiedplan/config/workflows`.
- The list went from 17 to 18 workflows ("Showing 1–18 of 18"). The new row reads "<name> Audit v1 · Draft 0 0 0 Draft" and has a Publish button (never clicked). RULES counts in the list row follow the rules saved (3, then 4).
- Because the outer URL does not change, going to the list URL again does not leave the editor. **"Back to workflows"** is an icon button in the editor with the title "Back to workflows" and an empty accessible name (find it with `getByTitle`). The sidebar "Workflows" link did not bring the list back from the editor within 8 s.
- A workflow is opened from the list with the icon button titled "Open workflow" in its row.

### Editor layout

- Heading = workflow name; below it "Audit v1 Draft". Buttons: Back to workflows, Version history, Edit Workflow, Publish, **Delete Draft** (Publish and Delete Draft were never clicked). Line "Statuses: Open  In Progress Done  Locations: all".
- Tabs: **Trigger Rules N** (N = number of rules), **Steps 0**, **Closed Loop**. The Trigger Rules tab has an **Add Rule** button and a table with columns Rule, Condition, Priority, Owner, Re-fire, Scope, Enabled, Actions. With no rules it says "No trigger rules yet — plans can still be created manually."
- Not observed: the Steps tab, the Closed Loop tab, Version history, Edit Workflow.

### Add Rule dialog "New Trigger Rule"

- Buttons: Cancel, Save Rule. Fields before a metric is chosen: **Rule name** (placeholder "e.g. Food cost above 32% for 2 periods", counter 0/150, "Must be unique within the workflow"), **Priority** (default High; options Critical, High, Medium, Low), **Metric** ("Select the metric this rule watches"), **Plan owner** (default Location Manager; options District Manager, Location Manager, Employee's Manager, Metric Owner, Specific Role, Escalation Chain), **Requires approval** switch (off), **Re-fire before outcome** switch (on, disabled, "No closed loop on this workflow — re-fire is always on."), **Cooldown (days)** (number, placeholder "0 = fire every time", min 0), **Plan due (days)** (default 7, min 1), **Enabled** switch (on).
- The rule type is chosen in the **Metric** dropdown. Options for an Audit workflow: "Audit - AI Submission Review" (AI review · StoreForm · Score), "Audit - Overdue Audits" (Threshold · Count), "Audit - Question Answer" (Event · Audit question · Count), "Audit - Score %" (Threshold · StoreForm · Percentage), "Audit - Score Trend" (PeriodOverPeriod · StoreForm · Percentage).

### AI Submission Review rule form

- Extra fields after choosing the metric: **Evaluation instructions \*** (textarea, counter 0/4000, 20–4000 characters, with an Expand button), **Days** (default 180, min 30, max 365: earlier audits of the same store and form within this many days are compared), **AI severity score** (default 50, min 0, max 100: "This score and above creates a work item"), **Entity scope \*(StoreForm)** (dropdown "Select StoreForm", one form per rule), **Approver** (Location Manager by default; options District Manager, Location Manager, Employee's Manager, Metric Owner, Specific Role). **Requires approval** is switched on by default for this metric.
- **The operator is fixed**: there is no operator control; a saved rule reads "severity >= N".
- The Entity scope list has about 60 forms (for example "General Audit", "DD Food Safety Assessment", "Dunkin Store Operations & Compliance Audit 2025"). **"DD_Foodquality" is not in the list** (not observed under that name).

### Score % rule form

- Extra fields: **Condition** operator dropdown (default "> greater than"; options "> greater than", "≥ greater or equal", "< less than", "≤ less or equal", "= equal", "drop greater than", "between"), **Value** (number, no default), **Entity scope \*(StoreForm)**. A note says the metric is evaluated over the current fiscal week and fires on the first breach (no "hold for N periods" option). **The operator is chosen** by the user. **Requires approval** is off by default.
- Score % value validation (for example a value above 100) was **not observed**.

### Severity validation, AI Submission Review (observed 2026-12-15)

- Typed **-1**: no message; Save Rule accepted it ("Rule created" toast) and the saved rule reads **"severity >= 0"** (the value was changed to 0).
- Typed **101**: no message; accepted; the saved rule reads **"severity >= 100"** (changed to 100).
- Typed **"abc"**: the number input does not accept letters, so the field stayed empty. With the field empty, an inline message "**The AI severity score must be between 0 and 100.**" (class `invalid-feedback d-block`, inside the dialog) was shown, and Save Rule showed a warning toast "Unified Plan — **The AI severity score must be between 0 and 100.**" (inside the iframe, outside the dialog). The dialog stayed open.
- The browser's own validation message was empty in all three cases. Whether the -1 and 101 values are changed by the app or by the number input was **not observed**; the outcome (saved as 0 and 100, no rejection) is what was seen.

### Saved rules and persistence (observed 2026-12-15)

- Saving a valid rule shows a success toast "Unified Plan — Rule created" (inside the iframe, outside the dialog) and the dialog closes. The Trigger Rules tab counter and the table update.
- A saved AI review rule shows in the table as: Rule "AUTO-INSPECT rule A (50, 180)" with the line "Audit - AI Submission Review · StoreForm"; Condition "AI review · severity >= 50 · 180 days history"; Priority "High"; Owner "Location Manager"; Re-fire "Every time"; Scope "1 selected"; the Enabled cell has no text (a switch); Actions has two icon buttons with no accessible name (not clicked).
- A saved Score % rule (operator ≤, value 80) shows Condition "Audit - Score % <= 80".
- After going back to the list with "Back to workflows" and opening the workflow again, **all 4 rules were still there** and the tab read "Trigger Rules 4".
- Not observed: editing or removing a rule (the Actions icons were not clicked).

### State left on QA by the inspection

Workflow `AUTO-INSPECT-20261215132858211` (id 40), Draft, v1, with 4 rules: "AUTO-INSPECT rule V1" (severity >= 0), "AUTO-INSPECT rule V2" (severity >= 100), "AUTO-INSPECT rule A (50, 180)" and "AUTO-INSPECT rule B (score <= 80)". The list has 18 workflows. Nothing was published, activated or deleted. Removing this workflow is still to be done by hand.

### Toasts and messages (summary)

Every toast and message seen (workflow created, rule created, the severity warning, the blank-name warning) appeared inside the iframe and none outside it. Toasts are at the top right, outside the dialog; inline field messages are inside the dialog.

## Decisions (human)

These are decisions made by a person, not observations of the app. They can be changed only by the person who made them.

- **D1 (2026-12-15, Shobhit):** tests create their own Draft workflow in setup, with App "Audit" and a name from `uniqueName()` (prefix `AUTO-`). Cleaning up `AUTO-` workflows is still to be planned.

## Workflows list: filters and search (observed 2026-12-16, `scripts/inspect-workflow-list.mts`, read-only)

- Above the table: search box (placeholder "Search workflow or module..."), four dropdowns (ng-select, each a `combobox`), a **Reset** button (disabled until a filter is set) and three tab-like buttons with counts: **All 25**, **Published 22**, **Draft 3** (counts at the time; they change when data is added).
- Dropdowns and their options: **All Modules** (Asset, Audit, Book, Desk, Drive Thru, GiSMo, Inventory, Labor, People, Sales, Tip Pool); **All Versions** (Published, Draft); **All Status** (Active, Draft, Disabled); **All Closed Loop** (Closed Loop On, Closed Loop Off). Only the Module dropdown's combobox is visible to `getByRole('combobox').nth(i)` clicks; the others were opened through their `ng-select` element.
- Column headings: WORKFLOW, VERSION, RULES, STEPS, CLOSED LOOP, WORK ITEMS, STATUS, ACTIONS. The row text has the module in the first cell after the name (for example "Audit_Audit for Store Management Audit"), the version cell reads "v8 · Published", STATUS reads Active or Draft, and CLOSED LOOP cells were empty in every row read.
- Search by the full name of the first row ("Audit _Title Assign Sequential_Beverage Quality Check 2025 (Cold Brew)") gave "Showing 1–1 of 1" and that single row. Search for a string with no match shows "No workflows match the current filters." with a **Reset Filters** button, the tabs read All 0 / Published 0 / Draft 0, and the footer is gone.
- Not observed: the effect of choosing a filter option (no option was chosen), and what the CLOSED LOOP column shows for a workflow with closed loop on.

## Delete Draft (observed 2026-12-16, one-off script, since replaced by `WorkflowsPage.deleteDraft`; the confirmation was NOT clicked in the first look)

- In a workflow opened from the list ("Open workflow" button in its row), the heading is the workflow name and the buttons are: Version history, Edit Workflow, Publish, **Delete Draft**, Add Rule.
- Clicking **Delete Draft** opens a `dialog` named "Delete draft" with the text "Are you sure you want to delete draft version 1? All changes in this draft will be lost. This cannot be undone." and two buttons, **Cancel** and **Delete**. There is no `alertdialog`.
- Not observed: what the app does after **Delete** (where it navigates, whether the list count drops, whether a toast appears), and whether a workflow with a published version offers Delete Draft or something else.
- Observed 2026-12-16 after clicking **Delete**: the dialog closes, a toast "Unified Plan" / "Draft deleted" appears, and the app returns to the Workflows list (heading "Workflow Configuration"). The deleted workflow no longer exists (a search for its name gives "No workflows match the current filters."; `npm run cleanup` finds no AUTO- rows).
