# Readiness review: suite 154914

Reviewed on 2026-12-15. Scope: TC-154921 to TC-154925 and TC-154927 to TC-154946 (25 cases); the other 11 entries are unchanged.

## Counts

| Verdict | Cases |
|---|---|
| READY | 6 |
| NEEDS_CLARIFICATION | 27 |
| NOT_PLAYWRIGHT | 2 |
| BLOCKED | 1 |
| OUTDATED | 0 |
| UNREVIEWED | 73 |

## READY

| ID | Title | Reason | Flags | Complexity |
|---|---|---|---|---|
| 154916 | Verify user can create an Audit workflow as Draft with valid name, module and form | Step 4: module, form and name are given in Test Data and the expected result (Draft, v1, listed in Workflows) is verifiable; use a unique name suffix to avoid duplicates. | creates_data, login_only_step1 | M |
| 154917 | Verify mandatory validation is displayed when workflow name is blank | Step 4: blank name and Save must show a required-field message and not save; single validation on one screen. | login_only_step1 | S |
| 154921 | Verify AI Submission Review trigger can be added with severity threshold 50 and look-back 180 days | Step 4: rule, severity >= 50 and history 180 days are given in Test Data and step 5 "Rule persists after reopening the workflow" is verifiable; use a Draft workflow created by the test with a unique name. | deletes_or_changes_data, login_only_step1 | M |
| 154922 | Verify severity threshold boundary values are validated in AI Submission Review rule | Steps 4-5: values to enter are listed (0, 1, 99, 100 accepted; -1, 101 and abc rejected with a validation message), nothing is saved; needs a Draft workflow to open. | login_only_step1 | S |
| 154923 | Verify Score % trigger can be added with a threshold (score 80 or below) | Step 4: Test Data gives rule Score %, operator <= and value 80, and "Rule is saved and shown in the workflow with its condition" is verifiable; use a Draft workflow created by the test. | deletes_or_changes_data, login_only_step1 | M |
| 154943 | Verify passing audit (all Yes, score 100%) does not create a work item | Step 3: all answers Yes gives a specific expected result ("No action needed. Nothing in this audit needs a work item", rules checked 2 of 2) and step 4 checks no new work item; relies on the prerequisite published workflow for DD_Foodquality at AD-0001 Edison. | creates_data, depends_on_other_case, login_only_step1 | M |

## NEEDS_CLARIFICATION

| ID | Title | Reason | Flags | Complexity |
|---|---|---|---|---|
| 154918 | Verify workflow name accepts minimum (1 char) and maximum allowed characters and rejects above maximum | Steps 5 and 6: what is the maximum allowed name length, and is above-maximum entry blocked or does it show a message (and what text)? | creates_data, login_only_step1 | M |
| 154919 | Verify duplicate workflow name is handled when creating a workflow | Step 4: "A duplicate-name validation is shown or the behavior defined by the requirement is observed" is not a single result; what exactly happens on a duplicate name, and which existing workflow should be used? | depends_on_other_case, login_only_step1 | M |
| 154920 | Verify audit form dropdown lists only forms available to the Audit module and is mandatory | Step 4: "Audit forms are listed" does not say which forms must appear or not appear; which forms are expected, and what is the required-field message in step 5? | login_only_step1 | S |
| 154924 | Verify Score % rule boundary values 0, 1, 79, 80, 81, 99, 100, 101 | Step 3: "Add a Score % rule" does not say which workflow to open or whether it must be Draft; which workflow and which operator is used while entering the boundary values in step 4? | login_only_step1 | M |
| 154925 | Verify a workflow can contain multiple triggers (AI Submission Review and Score %) together | Step 3: "Add both rules to the same workflow and save" does not say which workflow is used; Test Data "AI Review >=50; Score <=80" gives no look-back days for the AI rule. Which workflow and which history value? | deletes_or_changes_data, login_only_step1 | M |
| 154926 | Verify each trigger rule type available in the rule selector can be added to a workflow | Step 3: "All supported trigger types are listed" does not say which types; step 4 "valid values" per rule type are not given. Which types and which values? | creates_data, deletes_or_changes_data, depends_on_other_case, login_only_step1 | L |
| 154927 | Verify Ticket step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for a Ticket step; what are the fields and values? | deletes_or_changes_data, login_only_step1 | M |
| 154928 | Verify Audit step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for an Audit step (for example which form); what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154929 | Verify Quiz step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for a Quiz step (for example which quiz); what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154930 | Verify Knowledge step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for a Knowledge step; what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154931 | Verify General Task step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for a General Task step; what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154932 | Verify Corrective Action step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for a Corrective Action step; what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154933 | Verify Training step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for a Training step; what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154934 | Verify Assessment step can be added to a workflow with required configuration | Step 4: "configure its mandatory fields and assignee" does not say which mandatory fields exist or what values to enter for an Assessment step; what are they? | deletes_or_changes_data, login_only_step1 | M |
| 154935 | Verify sequential steps can be configured and a non-sequential step is shown as parallel | Step 3: "Mark three steps as Sequential and save" does not say which workflow or how the three steps are created, and no step covers the non-sequential step shown as parallel from the title; what exactly is done and expected for it? | deletes_or_changes_data, login_only_step1 | M |
| 154936 | Verify step reorder, edit and delete in a Draft workflow | Step 3: "Reorder a step using the arrows" does not name the workflow; Test Data "Move step 5 up; edit due days; delete step 11" implies a workflow with at least 11 steps and no new due-days value is given. Which workflow and which values? | deletes_or_changes_data, depends_on_other_case, login_only_step1 | M |
| 154937 | Verify publishing a workflow makes it Active and publishing an edit creates a new version | Step 4: "Edit and publish again" does not say what is edited, and "new audits use v2" is not verifiable from a stated action; which workflow is published and what edit is made? | deletes_or_changes_data, login_only_step1 | M |
| 154938 | Verify activate/deactivate toggle: inactive workflow does not generate work items | Step 4: "Submit a failing audit at AD-0001 Edison" does not say which answers make the audit fail; which answers are entered, and how is "No work item is created" checked against a baseline? | creates_data, deletes_or_changes_data, depends_on_other_case, login_only_step1 | L |
| 154939 | Verify workflow list columns, filters and search | Step 4: "Apply status and closed-loop filters and search by name" gives no filter values or search text, and "List is filtered accordingly" does not say what rows are expected; which values and which results? | login_only_step1 | S |
| 154940 | Verify closed-loop option can be enabled on a workflow | Step 3: "Enable Closed Loop and save" does not say which workflow is opened or where the option is found, since no step opens a workflow; which workflow and screen? | deletes_or_changes_data, login_only_step1 | S |
| 154941 | Verify unauthorized user cannot access workflow configuration | Step 3: "Access is denied or the Configuration menu is not displayed" is two possible results, and Test Data "User without Unified Plan configuration permission" has no account while step 1 logs in with valid credentials and the prerequisite says the user has access. Which user logs in and which single result is expected? | needs_second_role_or_user, login_only_step1 | S |
| 154942 | Verify failing audit submission on web creates a work item with all configured steps | Steps 3 and 5: "answer questions with No selecting issue options" does not say which questions or what issue notes are entered, and "owner, priority and steps count equal to the workflow steps" gives no expected owner, priority or count. What values are expected? | creates_data, depends_on_other_case, login_only_step1 | L |
| 154944 | Verify Score % rule fires at boundary score 80 and does not fire at 81 | Step 3: "Submit audits scoring 80 or below" does not say which answers produce scores 79, 80 and 81 on DD_Foodquality; how is each exact score reached? | creates_data, depends_on_other_case, login_only_step1 | L |
| 154945 | Verify AI Submission Review fires only when severity >= 50 | Step 3: "Submit an audit producing severity below 50" does not say which answers or content produce severity 49 or 50, which an AI review decides; how is each severity reached? | creates_data, depends_on_other_case, login_only_step1 | L |
| 154946 | Verify results screen displays Rules checked with severity, reason and timestamp | Step 3: "Submit a failing audit" does not say which answers are entered, and "Results screen lists each rule with status, severity/score, AI reasoning and time" gives no specific values or format to assert; what exactly is expected? | creates_data, depends_on_other_case, login_only_step1 | M |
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

Only 6 READY cases exist.

1. 154917, Verify mandatory validation is displayed when workflow name is blank, read-only validation on one screen with no setup.
2. 154922, Verify severity threshold boundary values are validated in AI Submission Review rule, validation only, nothing saved.
3. 154916, Verify user can create an Audit workflow as Draft with valid name, module and form, creates one record with a unique name.
4. 154921, Verify AI Submission Review trigger can be added with severity threshold 50 and look-back 180 days, edits one Draft workflow created by the test.
5. 154923, Verify Score % trigger can be added with a threshold (score 80 or below), edits one Draft workflow created by the test.
6. 154943, Verify passing audit (all Yes, score 100%) does not create a work item, submits an audit and depends on a pre-existing published workflow.
