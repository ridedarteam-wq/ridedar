# Documentation of AI Prompts Used

**Project:** RideDar — Jeepney Trip Monitoring and Commuter Information Platform for Transport Cooperatives Operating at LCC Transport Terminal, Naga City

This file records the prompts given to AI tools while building RideDar, what each prompt produced, and how the team checked the result. AI output was reviewed, run and tested before it was kept; see the test evidence in [`docs/hci/HCI-REFINEMENTS-REPORT.md`](hci/HCI-REFINEMENTS-REPORT.md).

| Phase | Tool | Who prompted | Result |
|---|---|---|---|
| 1. Initial application build | *(to be completed by the group member who built it — see Part 1)* | Group member | Working app: commuter, driver and admin roles, server, database, tests |
| 2. HCI final refinements | Claude Code (Claude Opus 5.5) in VS Code, 27 Nov 2026 | Francheska | The five refinements, tests, audits, report (Part 2) |
| 3. Learning, deployment and submission help | Claude Code (Claude Opus 5.5) in VS Code, 27 Nov 2026 | Francheska | Explanations, study guide, design handoff, GitHub setup (Part 3) |

---

## Part 1 — Initial build prompts

> **To complete:** paste here the prompts the group used to create the first version of RideDar (the app that existed before 27 Nov 2026), with the tool, date and a one-line note of what each produced. Do not reconstruct prompts from memory as if they were exact; mark anything paraphrased as "(paraphrased)".

| # | Date | Tool | Prompt (or summary, marked paraphrased) | What it produced |
|---|---|---|---|---|
| 1 | | | | |

---

## Part 2 — HCI final refinements (27 Nov 2026)

### Prompt 2.1 — Final HCI frontend refinements and functionality corrections

**Full prompt as given:**

<details>
<summary>Show the full prompt</summary>

```text
# RIDEDAR — FINAL HCI FRONTEND REFINEMENTS AND FUNCTIONALITY CORRECTIONS

Act as a Senior React and TypeScript Developer, Full-Stack Engineer, HCI/UI/UX Specialist, Accessibility Engineer, and QA Tester.

I need you to make specific improvements to our existing, working RideDar application.

Project: RideDar — Jeepney Trip Monitoring and Commuter Information Platform for Transport Cooperatives Operating at LCC Transport Terminal, Naga City

Existing application: http://localhost:5173

Latest Figma prototype:
https://www.figma.com/proto/VSQdFMtWs9dACCm7QbEXxq/Untitled?node-id=1-3&starting-point-node-id=1%3A2555&t=6aVWGv17AgUAqPMt-1

IMPORTANT: Our current design layout is already acceptable. DO NOT redesign the entire application or rebuild working components unnecessarily.

Prioritize the following five improvements while preserving the current RideDar styling and functionality.

## 1. LOGIN SCREEN — RED INPUT BORDERS FOR INCORRECT CREDENTIALS

Current issue:
In LoginForm.tsx, an incorrect login displays an error banner and clears the password, but the actual input borders do not visually indicate the error.

Required improvement:
When authentication fails due to incorrect credentials:
- Change the email/username and password input borders to red.
- Display clear error helper text near the inputs.
- Use a visible error icon when appropriate.
- Retain an accessible general authentication error message.
- Do not unexpectedly move the cursor to another input.
- Allow the user to correct their credentials.
- Clear the error indication appropriately when the user edits or retries.
- Apply this to relevant commuter, driver, and admin login forms.

If the server returns only "Invalid credentials," do not reveal whether the username or password was incorrect.

Use styling such as:
- Error border: #DC2626
- Light error background: #FEF2F2
- Visible focus ring

Use aria-invalid, associated helper text, and accessible error announcements.
Do not rely on color alone.

Expected result: Incorrect credentials visibly turn the relevant input borders red, and users understand what needs correction.

## 2. REGISTRATION — REAL-TIME PASSWORD MATCH INDICATOR

Current issue:
In CommuterAuth.tsx, Password and Confirm Password are compared only after clicking Create Account.

Required improvement:
Implement real-time password comparison while the user types.

### Empty confirmation
- Neutral input border
- No premature success or error message

### Passwords do not match
- Red border on Confirm Password
- Error icon
- Helper message: Passwords do not match.

### Passwords match
- Green border on Confirm Password
- Check icon
- Helper message: Passwords match.

Suggested success color: #16A34A.
Keep password strength requirements separate from matching.
If the original password changes, revalidate confirmation immediately.
Ensure no input loses focus, remounts, or clears unexpectedly while typing.

Expected result: Users receive immediate, accessible feedback before submitting their registration.

## 3. PERSISTENT MINIMIZED "I'M WAITING" BAR

VERY HIGH PRIORITY

Current issue:
In CommuterLayout.tsx, the commuter's active "I'm Waiting" screen disappears when they navigate away or press Back.
This makes users think the request is gone even when they have not cancelled it.

### Required behavior
When a commuter submits an active waiting signal, the request must remain active and accessible throughout the authenticated commuter application.

If the user navigates to Home, Routes, Notifications, Profile, or another jeepney, minimize the waiting-details screen into a persistent bar above the bottom navigation.

Use the interaction concept of an ongoing Grab or Foodpanda transaction, but preserve RideDar's own visual design.

### Example minimized bar
Waiting for J-014
San Fernando · Outbound
Signal Active — Tap to View

Include a jeepney icon, status indicator, and clear action to reopen the request.

### Functional requirements
1. The commuter selects a specific active jeepney.
2. The commuter grants location permission.
3. The commuter confirms the waiting signal.
4. The system saves the request with its selected trip ID.
5. The assigned driver receives the notification.
6. The driver sees the commuter's waiting location on Mapbox.
7. The commuter navigates elsewhere.
8. The minimized waiting bar remains visible.
9. Tapping the bar restores the same active waiting request.
10. The commuter can cancel the signal.

The bar must disappear or update appropriately when the request is cancelled, expires, or is closed because the trip has ended.

Do not allow duplicate active waiting requests.

If the commuter wants to send a signal to another jeepney, explain that an active request already exists and provide a controlled cancellation/replacement workflow.

Do not silently cancel the request when the user simply browses another route.

### Technical requirements
- Use the existing centralized state management, or a suitable shared state provider.
- Do not store the active request only in a tracking-page component.
- Restore the active request from the authoritative backend if one exists.
- Keep state synchronized across commuter and driver views.
- Avoid stale request states after cancellation or expiration.
- Respect mobile safe areas and bottom navigation positioning.
- Ensure keyboard and screen-reader access to the bar.

Expected result: A commuter can browse other pages without losing visibility or control of an active "I'm Waiting" request.

This feature is a waiting-location notification, not a reservation or guarantee of pickup.

## 4. ADMINISTRATOR — LCC ARRIVAL-TIME MONITORING INSTEAD OF A LARGE MAP

IMPORTANT REQUIREMENT FROM THE LCC TERMINAL ADMINISTRATOR

The administrator does not need an actual interactive Mapbox map on the main administrator dashboard.

Their priority is knowing whether jeepneys are coming toward LCC Terminal, especially when commuters ask about available return trips during late afternoon or nighttime.

### Required change
Replace the map-focused administrator monitoring area with an easy-to-read Incoming Jeepneys to LCC Terminal table or cards.

Each inbound active trip should show:
- Jeepney ID
- Plate Number
- Current Driver
- Cooperative
- Registered Jeepney Operator, where authorized for admin viewing
- Origin Municipality
- Travel Direction
- Trip Status
- Estimated Minutes Until Arrival at LCC
- Latest GPS Update

### Example
Incoming Jeepneys to LCC Terminal

| Jeepney | Origin | Status | ETA to LCC |
|---|---|---|---|
| J-014 | San Fernando | Approaching | 5 min |
| J-021 | Minalabac | In Transit | 12 min |
| J-017 | Pasacao | GPS Unavailable | Unavailable |

These are illustrative values, NOT real trip data.

Do not hardcode fictitious ETA values as live results.

Only calculate an ETA from a reliable supported location/routing service, with appropriate data freshness checks.

When the GPS signal is stale or unavailable, show ETA unavailable rather than an invented arrival time.

### Recently arrived jeepneys
Also provide a section showing:
- Jeepney ID
- Current/Actual Trip Driver
- Cooperative
- Actual Recorded Arrival Time
- Minutes Since Arrival
- Last Recorded Update
- Next Departure Status

Distinguish:
Arriving in 5 minutes — future estimated arrival.
Arrived 5 minutes ago — actual past arrival.
Next departure not confirmed — the system does not know whether that jeepney will operate again.

An inbound jeepney arriving at LCC must not automatically be assumed to have another scheduled departure.

Record actual terminal arrival using a clearly defined and verified event or administrative procedure.

### Keep Mapbox where it is needed
- Commuter: Mapbox for selected jeepney tracking.
- Driver: Mapbox for current vehicle location and waiting passenger pins.
- Administrator: Primarily text-based arrival monitoring and reports.

Preserve the existing administrator sidebar and other working features.

Expected result: LCC staff can answer commuters' questions about incoming jeepneys quickly without navigating a complicated map.

## 5. JEEPNEY OPERATOR AND COOPERATIVE RECORD MANAGEMENT

NEW IMPORTANT REQUIREMENT

Every registered jeepney must be associated with its actual recorded operator/owner or authorized vehicle operator, and a cooperative.

The administrator must be able to identify:
- Which cooperative the jeepney belongs to.
- Who its registered operator/owner is.
- Which driver is permanently assigned to it.
- Which driver is currently authorized to operate it.
- Which operator and cooperative are associated with the driver's assignment.

This is important for accountability and for retrieving records when a complaint, incident, or violation occurs.

### Jeepney Registration
In the existing Register Jeepney form, provide clearly organized fields for:

Vehicle Information
- Unit Number
- Plate Number
- Cooperative
- Route
- Vehicle Status

Registered Operator
- Operator/Owner Full Name
- Operator Record or Registration Reference, if available
- Authorized Contact Details
- Cooperative Association

Assigned Driver
- Primary Driver
- Current Authorized Driver
- Assignment Type
- Assignment Effective Date

Supporting Records
- Vehicle registration and other applicable documents
- Document verification status
- Relevant expiration dates, if applicable

Use fields consistent with the real database and verified terminal documentation requirements.
Do not invent mandatory legal documents.

### Driver Profile
Every driver profile must also show:
- Driver Full Name
- Primary Assigned Jeepney
- Plate Number
- Assigned Cooperative
- Associated Vehicle Operator
- Current Assignment Status
- Trip History
- Violations
- Applicable Documents

### Important distinction
A cooperative, vehicle operator, driver, and cooperative chairman are NOT the same entity.
Keep separate records for each.
Do not create separate login accounts for the vehicle operator or chairman.

### Permanent and Substitute Driver Assignments
Each regular driver has a designated primary jeepney.
When that driver is unavailable, the administrator may authorize another registered driver as a temporary substitute.

The system must preserve:
- Primary Driver
- Temporary Driver
- Assigned Jeepney
- Cooperative
- Vehicle Operator
- Replacement Reason
- Start/End of Authorization
- Administrator Who Authorized the Change
- Assignment History

The substitute driver must use their own account.
The commuter must see the current authorized driver for the active trip, not an outdated primary driver name.
Only authorized administrators may edit operator, driver assignment, and private vehicle records.

### Search and Record Retrieval
Allow administrators to search by:
- Driver Name
- Plate Number
- Jeepney Unit Number
- Operator Name
- Cooperative

Opening a result should show the correct linked driver, jeepney, operator, cooperative, and relevant trip or violation records.

Use proper database relationships rather than duplicated text values.

Expected result: The administrator can quickly identify the current driver and responsible operator of a jeepney when an issue is reported.

---

# 6. PRESERVE THE CORRECT RIDEDAR FUNCTIONAL SCOPE

RideDar has only three authenticated roles:
1. Commuter
2. Driver
3. LCC Terminal Administrator

The Trusted Contact is an external person who may view a permission-based shared trip link without a RideDar account.

The supported corridors are:
- San Fernando ↔ Naga City
- Minalabac ↔ Naga City
- Pamplona ↔ Naga City
- Pasacao ↔ Naga City

Outbound: LCC Terminal, Naga City → Selected Municipality.
Inbound: Selected Municipality → LCC Terminal, Naga City.

Commuters choose their route and direction before seeing active jeepneys.
They can view the current driver's name, jeepney number, plate number, trip status, and available ETA.

Drivers log in using administrator-issued credentials, start/end trips, view their Mapbox map, receive selected-trip waiting notifications, and view trip/round counts.

Do not include seat availability, seat reservations, or booking.

## Privacy
The commuter can see the driver's approved public-facing identification, but not:
- Driver's License Number
- Private Telephone Number
- Home Address
- Private Operator Contact Information
- Uploaded Registration Documents
- Sensitive Administrative Records

Ensure authorization is enforced by the server, not merely by hiding buttons.

---

# 7. UI/UX DESIGN REQUIREMENTS

Preserve our current RideDar visual identity:
- Primary Blue: #0069D9
- Accent Yellow: #FFE600
- Background: #F8F9FC
- Consistent white surfaces and readable text

Keep mobile-first layouts for Commuter and Driver.
Keep the Administrator as a responsive desktop portal.
Do not make unnecessary global design changes.

Improve:
- Input-border states
- Validation feedback
- Persistent request status
- Form alignment
- Sidebar spacing
- Text readability
- Focus indicators
- Responsive behavior
- Error recovery
- Confirmation dialogs
- Empty and loading states

Fix existing admin form issues where typing unexpectedly moves focus between inputs.
Use appropriate ARIA attributes and semantic HTML.

---

# 8. ALIGN WITH OUR PROFESSOR'S HCI FINAL RUBRIC

The professor requires the following presentation sections:
1. Project Overview and UCD Alignment
2. Before Design
3. Usability Testing Methodology
4. Quantitative Results: Task Success Rate
5. Accessibility Checklist — POUR
6. Qualitative Findings and Refinements
7. Accessibility Evaluation — Lighthouse/WAVE
8. Before-and-After Comparison
9. Final Coded Design / Working Prototype
10. Design Rationale and UCD Reflection
11. Appendix

Use the uploaded HCI presentation template as the authoritative format.

### HCI Design Rationale
For each implemented improvement, explain the usability issue and relevant principle.

Login red borders
- Visibility of errors
- Error identification and recovery

Live password matching
- Immediate feedback
- Error prevention

Persistent waiting bar
- Visibility of system status
- User control and freedom

Arrival-focused admin dashboard
- Recognition rather than recall
- Reduced unnecessary complexity
- Task-focused information presentation

Operator/cooperative associations
- Clear information architecture
- Consistency
- Efficient administrative record retrieval

Do not claim these improvements came from actual participant feedback unless the group has collected such evidence.

### Accessibility — POUR
Verify:
Perceivable: Contrast, readable labels, informative text alternatives.
Operable: Keyboard access, focus indicators, usable buttons and dialogs.
Understandable: Helpful validation, consistent navigation, understandable status messages.
Robust: Semantic HTML and screen-reader compatibility.

Use WCAG 2.2 AA as an evaluation target.

### Testing Evidence
Perform actual tests where possible.
Prepare before-and-after screenshots of the five changes.
Run Lighthouse/WAVE audits if available, record actual results, and document remaining issues.
Create a usability testing protocol with 5–8 tasks.
Calculate task success rates using actual observed task completions.
Do not fabricate participants, scores, user feedback, or testing results.

---

# 9. MANDATORY REGRESSION AND FUNCTIONAL TESTING

After implementing the changes, verify:

Test A: Incorrect Login
Submit invalid credentials. Verify red borders, accessible messages, and proper focus behavior.

Test B: Password Matching
Enter matching and nonmatching passwords. Verify immediate feedback and correct submission behavior.

Test C: Persistent Waiting Bar
Submit a waiting signal, navigate to different commuter pages, reopen the request, and cancel it. Verify the driver's notification and marker update correctly.

Test D: Incoming LCC ETA
View an active inbound trip and its reliable ETA. Verify stale GPS shows unavailable rather than fabricated values. Confirm recorded arrivals use elapsed time.

Test E: Jeepney Registration
Register a jeepney with a cooperative and operator. Verify the operator and vehicle records are correctly linked.

Test F: Driver Profile
Open a driver record and verify the assigned jeepney, cooperative, operator, and current authorized assignment.

Test G: Substitute Driver
Authorize a substitute driver and verify the correct current driver appears on commuter trip cards while historical trips retain their original driver.

Test H: Accessibility and Regression
Check keyboard navigation, focus, responsive layout, Mapbox, trip start/end, waiting signals, login flows, and administrator record editing.

Run the actual project, build commands, and available automated tests.
Fix identified errors.

---

# 10. FINAL EXPECTED OUTPUT

Make the actual modifications in the existing project and provide:
1. Working red-border authentication error feedback.
2. Live password matching with green confirmation state.
3. Persistent minimized "I'm Waiting" bar.
4. Arrival-focused LCC administrator monitoring.
5. Registered jeepney operator/cooperative relationships.
6. Accurate primary and temporary driver assignments.
7. Commuter-facing current driver identification.
8. Stable admin registration and editing forms.
9. Preserved Mapbox tracking for Commuter and Driver.
10. Updated data models, services, and backend endpoints where necessary.
11. Successful build and functional testing evidence.
12. Before-and-after screenshots of implemented UI improvements.
13. Accessibility test results and a POUR checklist.
14. Usability testing task sheet with actual recorded results where available.
15. A concise report of changed files, fixes, remaining issues, and HCI design rationale.

## FINAL INSTRUCTION

DO NOT redesign the entire RideDar system.
Our layout is already acceptable. Focus on correcting the five requested issues while preserving working functionality.
Make the application reliable, understandable, accessible, and professional for our live HCI final presentation.
Do not simply explain the code changes. Implement them directly in the existing source files, run the project, test the behavior, and report any incomplete functionality honestly.
```

</details>

**What the AI did with it** (all verified by running the app and tests):

1. Captured "before" screenshots of the five areas on a throwaway database before changing code.
2. Implemented the five refinements (red login borders; live password match; persistent "I'm Waiting" bar with one active request per commuter; Incoming Jeepneys to LCC + Recently arrived instead of the admin map; operators, primary/substitute drivers, supporting records and record search, database schema v6).
3. Added 23 unit/API tests and 6 browser tests; updated 3 existing browser tests whose button labels/wording changed.
4. Ran accessibility audits (axe-core and Lighthouse), fixed the 15 issues found, recaptured "after" screenshots.
5. Wrote [`docs/hci/HCI-REFINEMENTS-REPORT.md`](hci/HCI-REFINEMENTS-REPORT.md).

**Corrections made during the session** (problems found by testing, then fixed):
- The success toast covered the new waiting bar on phones → toasts moved to the top of the screen.
- Lighthouse/axe found low-contrast text (mostly pre-existing) and a "label in name" issue on the new bar → fixed.
- The project's own scope test flagged a code comment containing the word "reserved" → comment reworded.

**What the AI did not do:** no usability test with participants; no screen-reader test; the Figma link and the presentation template were not opened.

---

## Part 3 — Follow-up prompts (27 Nov 2026)

| # | Prompt (as given) | What it produced |
|---|---|---|
| 3.1 | "can you explain me the flow of this code and wheres the main code like wheres is the main source codes is it in the server?" | Explanation of the browser (`src/`) / server (`server/`) split and the request flow |
| 3.2 | "how can i run for commuter dashboard, and admin dashboard" | Run instructions and sign-in URLs |
| 3.3 | "can i have the credentials for demo accounts of driver especilaly for joelan dalangin" | List of sample driver accounts |
| 3.4 | "can i ask, what do you will be the hard to explain during our presentation?" | List of likely difficult questions with suggested honest answers |
| 3.5 | "then can you help me to have explanation for this and help me study this system …" | Study guide (architecture, one feature traced end to end, self-check questions) |
| 3.6 | "also can you help how can i put this code to github" (with the semi-final submission requirements) | This file, [`DESIGN-HANDOFF.md`](DESIGN-HANDOFF.md), deployment configuration ([`render.yaml`](../render.yaml)) and the Git repository setup |
