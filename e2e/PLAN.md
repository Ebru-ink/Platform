# ebru end-to-end tests

Every feature of app.ebru.ink, tested for real on production with test accounts only, then cleaned away.

## How a run works

A run is started on Enzonic CI (pipeline ebru-platform) through the API with the input `suite`:

| suite | what runs |
| --- | --- |
| `pilot` | a few API files and two UI files on one computer and one phone, to check the tests themselves |
| `full` | every API test, then every UI test on every device |
| `api` / `ui` | only one half, for reruns |
| `load` | a crowd of students on the API, rising to 40 at once, with response times by call (`lib/load.ts`) |

`devices`, `api_specs` and `ui_specs` narrow a rerun to what did not pass. A push runs nothing.

1. `lib/prepare.ts` makes the test accounts (`e2e-…@7210533.xyz`), signs each in through the real emailed code and
   points its Kalem at the simulator. One account per device, so no two browsers share a sign-in.
2. `playwright.config.ts` runs the API tests from the CI machine, as the web app calls the API.
3. `lib/browsers.ts` runs the UI tests on BrowserStack, as many devices at once as the plan has free sessions.
   Playwright connects to BrowserStack itself (`tests/ui/ui.ts`): no SDK, nothing is downloaded or run on the CI
   machine besides Playwright's own package.
4. `lib/cleanup.ts` always runs last: each account deletes itself through the app, members before owners, so every
   project, task, proof and file goes with them. The run fails if any test account is left.

What a run never does: send an email (letters to test addresses are kept by the API and read by the run), spend AI
credit (Kalem answers through the simulator, with real answers in the shapes Kalem asks for), or touch a real person's
account.

## Devices

Windows 11 Chrome and Edge, Windows 10 Firefox, macOS Sequoia WebKit, macOS Sonoma Chrome, Safari's engine at an
iPhone 15's size, and real phones: Galaxy S24, Pixel 8, Galaxy M32 (Android 11), Galaxy Tab S9. The list lives in
`lib/devices.ts`. Real iPhones need BrowserStack's SDK, which downloads and runs its own program, so they are left out.

## Features and cases

| Feature | Cases | Test |
| --- | --- | --- |
| Sign-in by code | invited person gets a code, signs in; wrong code refused; used code refused; refresh; sign-out | api/auth |
| | someone not invited gets the same answer and no letter; a bad address is refused | api/auth |
| | Google sign-in starts with a PKCE cookie; native start from a browser is refused | api/auth |
| | on every device: code sign-in, first sign-in page, wrong code message in place, Arabic and back | ui/signin |
| Account | name and preferences merge; a picture that does not exist is refused | api/auth |
| | settings save the picture and language, say "Saved.", switch to right to left | ui/account |
| Projects | make, change, archive, reopen; invalid input refused | api/projects |
| Team | invite by email (letter kept), join, make owner, remove, leave; non-owner refused | api/projects |
| | a person's name and picture follow them into every project | api/projects |
| | account deletion takes only the projects the person is alone in | api/projects |
| Rubric | saved with criteria and marks; too many criteria refused | api/projects |
| Board | to do → doing → handed in with proof → checked by a teammate → done; returned with a note; reopened | api/board |
| | the doer cannot check their own work; a stale version is refused | api/board |
| | batch, edit, remove, import, decisions; someone outside the project sees and changes nothing | api/board |
| | on every device: new task, three columns one height, a task opens in its panel | ui/board |
| | on a computer: Ctrl K finds a room and jumps to it | ui/board |
| | on every device: a task is started, given a link as proof and handed in; the server keeps it waiting for a check | ui/proof |
| Proof files | upload privately, attach as proof, download by owner and teammate only; empty and too big refused | api/files |
| Kalem | on for the project; own provider saved and listed; unsafe address refused | api/kalem |
| | fills a task form (plain and step by step), a project from a brief | api/kalem |
| | answers from the board with steps and citations; prepares listed tasks to confirm | api/kalem |
| | proposes a fairer split, which the owner applies or dismisses | api/kalem |
| | reads meeting notes, a rubric, a task's size, the team's log; writes today's brief on the worker | api/kalem |
| | on every device: fills the new project form with its draft card; answers in the panel | ui/project, ui/kalem |
| | on every device: listed tasks wait in "Ready to do" and reach the board only after "Do all" | ui/kalem |
| Rooms | overview, board, proof, rubric, workload, report, team, skills, settings open, load and fit the screen | ui/project |
| | a project the person is not in says so plainly | ui/project |
| Feedback | a failed send says so and can be sent again; thanks only after it arrived | ui/account |
| | the error report tunnel takes ebru's reports only | api/health |
| Admins | people list, ebru's AI off and on for one person, invite, access request, decline | api/admin |
| | anyone else is refused by the API and told plainly on the page | api/admin, ui/account |
| Website | every page answers, old links move, a missing page says so; the app's security rules and caching | api/site |
| The API's edge | alive and ready, CORS for ebru only, sign-in asked for, unknown routes, test routes shut without the key | api/health |
| Speed | on every device: first byte, page load and content shown, first visit and from the cache | ui/speed |
| Access | every screen and room: a language, one main landmark, a name for every control, a label for every field, alt text | ui/access |
| Load | revision checks, board loads, task writes, account checks and Kalem fills under a rising crowd | lib/load.ts |

## Not covered here

Finishing a Google sign-in (it needs a real Google account), the native apps (their own repositories and builds), and
the delivery of real emails (by design: test letters are never sent).
