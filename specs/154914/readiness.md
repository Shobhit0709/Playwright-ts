# Readiness review: suite 154914

Reviewed on 2026-12-15. Scope: TC-154964 only (re-review); the other 10 entries are unchanged.

## Counts

| Verdict | Cases |
|---|---|
| READY | 2 |
| NEEDS_CLARIFICATION | 6 |
| NOT_PLAYWRIGHT | 2 |
| BLOCKED | 1 |
| OUTDATED | 0 |
| UNREVIEWED | 98 |

## READY

| ID | Title | Reason | Flags | Complexity |
|---|---|---|---|---|
| 154916 | Verify user can create an Audit workflow as Draft with valid name, module and form | Step 4: module, form and name are given in Test Data and the expected result (Draft, v1, listed in Workflows) is verifiable; use a unique name suffix to avoid duplicates. | creates_data, login_only_step1 | M |
| 154917 | Verify mandatory validation is displayed when workflow name is blank | Step 4: blank name and Save must show a required-field message and not save; single validation on one screen. | login_only_step1 | S |

## NEEDS_CLARIFICATION

| ID | Title | Reason | Flags | Complexity |
|---|---|---|---|---|
| 154918 | Verify workflow name accepts minimum (1 char) and maximum allowed characters and rejects above maximum | Steps 5 and 6: what is the maximum allowed name length, and is above-maximum entry blocked or does it show a message (and what text)? | creates_data, login_only_step1 | M |
| 154919 | Verify duplicate workflow name is handled when creating a workflow | Step 4: "A duplicate-name validation is shown or the behavior defined by the requirement is observed" is not a single result; what exactly happens on a duplicate name, and which existing workflow should be used? | depends_on_other_case, login_only_step1 | M |
| 154920 | Verify audit form dropdown lists only forms available to the Audit module and is mandatory | Step 4: "Audit forms are listed" does not say which forms must appear or not appear; which forms are expected, and what is the required-field message in step 5? | login_only_step1 | S |
| 154926 | Verify each trigger rule type available in the rule selector can be added to a workflow | Step 3: "All supported trigger types are listed" does not say which types; step 4 "valid values" per rule type are not given. Which types and which values? | creates_data, deletes_or_changes_data, depends_on_other_case, login_only_step1 | L |
| 154964 | Verify Assessment step flow: evaluator stages and employee sign-off | Steps 3-4: which user performs each action, given the prerequisite says all steps are assigned to the logged-in user while Test Data names evaluator Dev Nagar and employee Nitisha; what comment text and signature are entered in step 3; and how does the employee complete sign-off in step 4 (which control, and does it need a separate login)? Also applies, lower priority: BLOCKED, because the prerequisite approved work item must already exist and a second user is needed. | deletes_or_changes_data, needs_second_role_or_user, depends_on_other_case, login_only_step1 | L |
| 154989 | Verify web notification deeplink for a logged-out user redirects after login | Step 3: which notification link is used and how is it obtained, how does the user get logged out, and which work item is the target? Test Data only says "Notification link". | depends_on_other_case, login_only_step1 | M |

## NOT_PLAYWRIGHT

| ID | Title | Reason | Flags | Complexity |
|---|---|---|---|---|
| 154968 | Verify failing audit submitted from Android app creates a work item | Title and step 1: the audit is submitted from the Audit app on an Android device (steps 2-4); web is used only in step 5. | creates_data, depends_on_other_case, multi_platform | L |
| 155009 | Verify step assigned to a pin user is shown and can be completed from the Audit app | Title and step 2: "Open Audit app > Work Items" and the pin user login in step 3 use the Audit app, not the web application. | deletes_or_changes_data, needs_second_role_or_user, depends_on_other_case, multi_platform | L |

## BLOCKED

| ID | Title | Reason | Flags | Complexity |
|---|---|---|---|---|
| 155011 | Verify session timeout during work item step submission shows login and preserves nothing unsaved | Step 3: "Let the session expire" needs control of the session or environment, and the prerequisite approved work item must already exist. | deletes_or_changes_data, depends_on_other_case, login_only_step1 | M |

## OUTDATED

_None._

## Suggested pilot order

Only 2 READY cases exist.

1. 154917, Verify mandatory validation is displayed when workflow name is blank, read-only validation on one screen with no setup.
2. 154916, Verify user can create an Audit workflow as Draft with valid name, module and form, creates one record with a unique name.
