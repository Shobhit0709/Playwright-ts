# Sync report: suite 154914 (Unified plan and Action center), plan 128792

Run: 2026-12-15T09:56:24.496Z  
Scope: whole suite

| NEW | CHANGED | REMOVED | UNCHANGED | Needs manual check |
|---|---|---|---|---|
| 104 | 0 | 0 | 5 | 0 |

## NEW

- **TC-154921** rev 1: Verify AI Submission Review trigger can be added with severity threshold 50 and look-back 180 days
- **TC-154922** rev 1: Verify severity threshold boundary values are validated in AI Submission Review rule
- **TC-154923** rev 1: Verify Score % trigger can be added with a threshold (score 80 or below)
- **TC-154924** rev 1: Verify Score % rule boundary values 0, 1, 79, 80, 81, 99, 100, 101
- **TC-154926** rev 1: Verify each trigger rule type available in the rule selector can be added to a workflow
- **TC-154925** rev 1: Verify a workflow can contain multiple triggers (AI Submission Review and Score %) together
- **TC-154927** rev 1: Verify Ticket step can be added to a workflow with required configuration
- **TC-154928** rev 1: Verify Audit step can be added to a workflow with required configuration
- **TC-154929** rev 1: Verify Quiz step can be added to a workflow with required configuration
- **TC-154930** rev 1: Verify Knowledge step can be added to a workflow with required configuration
- **TC-154931** rev 1: Verify General Task step can be added to a workflow with required configuration
- **TC-154932** rev 1: Verify Corrective Action step can be added to a workflow with required configuration
- **TC-154933** rev 1: Verify Training step can be added to a workflow with required configuration
- **TC-154934** rev 1: Verify Assessment step can be added to a workflow with required configuration
- **TC-154935** rev 1: Verify sequential steps can be configured and a non-sequential step is shown as parallel
- **TC-154936** rev 1: Verify step reorder, edit and delete in a Draft workflow
- **TC-154937** rev 1: Verify publishing a workflow makes it Active and publishing an edit creates a new version
- **TC-154938** rev 1: Verify activate/deactivate toggle: inactive workflow does not generate work items
- **TC-154939** rev 1: Verify workflow list columns, filters and search
- **TC-154940** rev 1: Verify closed-loop option can be enabled on a workflow
- **TC-154941** rev 1: Verify unauthorized user cannot access workflow configuration
- **TC-154942** rev 1: Verify failing audit submission on web creates a work item with all configured steps
- **TC-154943** rev 1: Verify passing audit (all Yes, score 100%) does not create a work item
- **TC-154944** rev 1: Verify Score % rule fires at boundary score 80 and does not fire at 81
- **TC-154945** rev 1: Verify AI Submission Review fires only when severity >= 50
- **TC-154946** rev 1: Verify results screen displays Rules checked with severity, reason and timestamp
- **TC-154947** rev 1: Verify work item header details (title, rule, location, owner, priority, SLA, due, age)
- **TC-154948** rev 1: Verify work item Activity Trail records the firing rule and location
- **TC-154949** rev 1: Verify repeat failing audit at same location and form joins existing open work item
- **TC-154950** rev 1: Verify failing audit at a different location creates a separate work item
- **TC-154951** rev 1: Verify 180-day look-back history is applied by the AI Submission Review rule
- **TC-154952** rev 1: Verify work item is not created when audit is saved as draft/in progress
- **TC-154953** rev 1: Verify required validation prevents submitting an incomplete audit and no work item is created
- **TC-154954** rev 1: Verify Approve, Reject and Flag actions on a Pending Approval work item
- **TC-154955** rev 1: Verify steps are assigned to the configured assignee (Location Manager) after approval
- **TC-154956** rev 1: Verify Ticket step: create/open ticket and close it to complete the step
- **TC-154957** rev 1: Verify Audit step: start and submit the linked audit completes the step
- **TC-154958** rev 1: Verify Quiz step completes after submitting the quiz regardless of passing score as configured
- **TC-154959** rev 1: Verify Quiz question types validation (unanswered, invalid ranking, invalid date)
- **TC-154960** rev 1: Verify Knowledge step completes only after the article is opened and read
- **TC-154961** rev 1: Verify General Task step requires root cause and Mark Complete
- **TC-154962** rev 1: Verify Corrective Action step completes after answering the items
- **TC-154963** rev 1: Verify Training step completes after required viewing time and Complete action
- **TC-154964** rev 1: Verify Assessment step flow: evaluator stages and employee sign-off
- **TC-154965** rev 1: Verify sequential step cannot be started before the previous sequential step is done
- **TC-154966** rev 1: Verify work item progress counter, status and Closed state after all steps are complete
- **TC-154967** rev 1: Verify Add Step, reorder and delete step in a work item
- **TC-154968** rev 1: Verify failing audit submitted from Android app creates a work item
- **TC-154969** rev 1: Verify failing audit submitted from iOS app creates a work item
- **TC-154970** rev 1: Verify passing audit submitted from Android app does not create a work item
- **TC-154971** rev 1: Verify passing audit submitted from iOS app does not create a work item
- **TC-154972** rev 1: Verify work item list and details UI on Android Audit app
- **TC-154973** rev 1: Verify work item list and details UI on iOS Audit app
- **TC-154974** rev 1: Verify Quiz step submission from Quiz app on Android
- **TC-154975** rev 1: Verify Quiz step submission from Quiz app on iOS
- **TC-154976** rev 1: Verify Assessment step submission from People app on Android
- **TC-154977** rev 1: Verify Assessment step submission from People app on iOS
- **TC-154978** rev 1: Verify Training step submission from People app on Android
- **TC-154979** rev 1: Verify Training step submission from People app on iOS
- **TC-154980** rev 1: Verify Audit step submission from Audit app on Android
- **TC-154981** rev 1: Verify Audit step submission from Audit app on iOS
- **TC-154982** rev 1: Verify Ticket step submission from Desk app on Android
- **TC-154983** rev 1: Verify Ticket step submission from Desk app on iOS
- **TC-154984** rev 1: Verify Knowledge step opens and completes from every app on Android
- **TC-154985** rev 1: Verify Knowledge step opens and completes from every app on iOS
- **TC-154986** rev 1: Verify General Task and Corrective Action steps on Android
- **TC-154987** rev 1: Verify General Task and Corrective Action steps on iOS
- **TC-154988** rev 1: Verify web notification is received when a work item/step is assigned
- **TC-154989** rev 1: Verify web notification deeplink for a logged-out user redirects after login
- **TC-154990** rev 1: Verify push notification on Android when a work item step is assigned
- **TC-154991** rev 1: Verify Android notification deeplink when the app is killed
- **TC-154992** rev 1: Verify Android notification deeplink when user is logged out or is a different user
- **TC-154993** rev 1: Verify Android in-app notification list opens the correct step and marks it read
- **TC-154994** rev 1: Verify push notification on iOS when a work item step is assigned
- **TC-154995** rev 1: Verify iOS notification deeplink when the app is killed
- **TC-154996** rev 1: Verify iOS notification deeplink when user is logged out or is a different user
- **TC-154997** rev 1: Verify iOS in-app notification list opens the correct step and marks it read
- **TC-154999** rev 1: Verify MDR on Android shows work items only for the registered locations
- **TC-155000** rev 1: Verify MDR on iOS shows work items only for the registered locations
- **TC-155003** rev 1: Verify registering an additional location in MDR makes its work items visible
- **TC-155006** rev 1: Verify pin user sees only own pin-specific data on the Audit app work item screen (Android)
- **TC-155007** rev 1: Verify pin user sees only own pin-specific data on the Audit app work item screen (iOS)
- **TC-155008** rev 1: Verify pin user with invalid or empty PIN cannot access the work item screen
- **TC-155009** rev 1: Verify step assigned to a pin user is shown and can be completed from the Audit app
- **TC-155010** rev 1: Verify pin user cannot see steps assigned to other users
- **TC-155011** rev 1: Verify session timeout during work item step submission shows login and preserves nothing unsaved
- **TC-155014** rev 1: Verify work item data persists after refresh and re-login
- **TC-155015** rev 1: Verify updated workflow v2 applies only to new audits while existing work items keep v1
- **TC-155016** rev 1: Verify resubmitting the same audit at the same location while the work item is open joins the existing work item and does not create a new work item
- **TC-155017** rev 1: Verify no duplicate steps are generated for still-open steps when the same audit is resubmitted on the same location
- **TC-155018** rev 1: Verify new copies are generated only for completed steps when the same audit is resubmitted while the work item is open
- **TC-155019** rev 1: Verify the activity trail shows the joined audit number and counts of steps added and still open
- **TC-155020** rev 1: Verify repeated resubmissions (three times) do not multiply open steps or duplicate previously added copies
- **TC-155021** rev 1: Verify passing resubmission (all Yes) at the same location while the work item is open adds no steps
- **TC-155022** rev 1: Verify resubmission for a different form or a different location does not join the open work item
- **TC-155023** rev 1: Verify copied steps keep the configured assignee, step type and sequential order
- **TC-155024** rev 1: Verify editing a submitted audit from the Summary report on Android and resubmitting with failing answers joins the open work item without duplicate steps
- **TC-155025** rev 1: Verify editing an audit from the Summary report on Android and changing to passing answers does not add steps to the open work item
- **TC-155026** rev 1: Verify editing an audit from the Summary report on Android copies only completed steps when the work item has completed and open steps
- **TC-155027** rev 1: Verify discarding or cancelling an audit edit from the Summary report on Android makes no change to the work item
- **TC-155028** rev 1: Verify editing a submitted audit from the Summary report on iOS and resubmitting with failing answers joins the open work item without duplicate steps
- **TC-155029** rev 1: Verify editing an audit from the Summary report on iOS and changing to passing answers does not add steps to the open work item
- **TC-155030** rev 1: Verify editing an audit from the Summary report on iOS copies only completed steps when the work item has completed and open steps
- **TC-155031** rev 1: Verify discarding or cancelling an audit edit from the Summary report on iOS makes no change to the work item

## CHANGED

_None._

## REMOVED

_None._

## Needs manual check: shared steps

_None._

## UNCHANGED

Unchanged: TC-154916, TC-154917, TC-154918, TC-154919, TC-154920
