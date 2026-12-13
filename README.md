# TAE Vox Pop reviewer

Review educator answers by course and question, audition source audio, and record **Keep / Maybe / Leave out** decisions with notes. A shared review link saves changes automatically; a separate viewing link follows the results live.

**Live app:** https://taevoxpop-rmit.web.app/

## Watch the v005 films

The [Videos folder](Videos) contains both sets of 720p review films from 14 December 2026. Download or clone the repository, then open `Videos/index.html` in a browser. The main index opens the same video reviewer. Choose a course, then a question or educator. Use **Replay ending** for the final 14 seconds, or **Add time** to mark a trim in the notes. The player pauses after each answer by default. Keep the relative folder structure for chapter playback.

- [Multi-educator films](Videos/Approved_v005) include all 21 teachers across 34 responses.
- [One educator per question](Videos/One_Educator_v005) covers the same 21 questions with 14 teachers.

These 720p proofs use source colour and three-line animated RMIT credits. Set a decision once for each video answer. Switching cuts keeps the same answer and relative time where possible, otherwise it jumps to the matching question. Use **Source audio & transcripts** for the original catalogue and Word guide IDs. Those older decisions remain separate.

The 34 video answers use stable FILM-v005 IDs. The JSON and CSV exports include each selected source range and the start in each applicable cut. A local HTML file saves in its browser. Use a private shared link on a host running this build to sync video decisions. A GitHub push does not update the Firebase website.

## Review

1. Open the app and choose **Create shared review**.
2. Send the reviewer link to Rebecca and keep the viewing link. Do not post those links in this public repository.
3. Rebecca chooses **Start review** in her browser, listens to takes, and marks decisions. **Pause / Resume** is available beside the active take and in the player. Resume keeps the current position.
4. **Decisions** shows counts for every course and the answers marked Keep. **Finish review** waits for saving before marking the review complete.
5. Open the viewing link to see choices and notes as they arrive. JSON/CSV backups are optional; no file needs to be sent for shared saving.

The first browser that starts a reviewer link becomes its writer. Other browsers can view it. Anyone holding a review link can read that review; review sessions cannot be enumerated. Keep the reviewer browser’s storage available to continue editing. The app keeps a browser backup and retries unsynced changes after reconnection. It reports pending or failed saves rather than claiming that they reached the server.

## Included

- Seven courses and 21 questions; all 21 educators, with matching portrait thumbnails beside takes, excerpts and recordings. Click an answer portrait to enlarge it.
- 113 draft navigation takes and 37 source excerpts used in the v005 snapshot.
- Complete transcripts and 41 browser-compatible MP3 source previews. An identical duplicate is listed once.
- Seven editable Word guides in `Documents`, with matching take IDs.
- Self-contained `index.html`, source code, pinned software dependencies and tests. No remote fonts or CDN scripts are required.

The original MOV files and Premiere project are not runtime dependencies and are not copied into this repository. Transcripts and take boundaries are drafts, not speaker-diarised quotations or approved edit points. Audition audio is unenhanced source audio. The Word guides are static snapshots; edits made in Word do not automatically update the shared review.

The owner explicitly approved publishing the reviewer, transcripts, audio and Word guides in this public repository. Feedback session links and authentication credentials are not committed. Firebase web configuration is public application configuration; access is enforced by Firebase Authentication and `firestore.rules`.

## Run locally

Open `index.html` directly for local/offline review, keeping `Review_Media`, `Transcripts`, `Documents`, `Thumbnails` and `Videos` alongside it. Shared saving requires internet access. System fonts are used; Museo is not required for the app.

For development, use **Node 24.12 or later**:

```sh
npm ci
npm run build
npm test
npm run serve
```

The local server is at http://127.0.0.1:4173 and supports byte-range requests for audio seeking. Tests simulate the DOM without controlling a browser or desktop application.

## Shared saving

Firebase project: `taevoxpop-rmit`. Firestore region: `australia-southeast1` (Sydney). Each review is one document containing choices, notes, source references, reviewer name, status and server timestamps. Decision records retain the selected answer ID, teacher, course, question and source in/out times. Browsers use anonymous Firebase sign-in. The creator and claimed writer can update their session; other holders of its link can view it. Listing sessions and accessing other database collections are denied.

Firebase documentation: [anonymous sign-in](https://firebase.google.com/docs/auth/web/anonymous-auth), [rules](https://firebase.google.com/docs/firestore/security/get-started), [CLI provider configuration](https://firebase.google.com/docs/auth/configure-providers-cli).

After signing into the appropriate Firebase account, deploy only this project:

```sh
firebase deploy --only auth,firestore,hosting --project taevoxpop-rmit
```

`npm run test:cloud` creates and deletes a temporary review to check two separate authenticated clients, source metadata, viewing permissions and completion. It requires network access. `node scripts/create-review.mjs` can create an initial review and stores its links in the ignored `review-links.private.json`; it does not email or message anyone.

## Handover

`src` contains the interface, playback controls and shared-save adapter. `data` contains the catalogue snapshot and public Firebase configuration. `scripts/build.mjs` bundles the client into `index.html` and verifies every local media/document link. `TAE_Review.html` preserves links from the existing Word guides. `package-lock.json` pins build and test dependencies. Keep response JSON/CSV files outside source control unless the reviewer has approved publishing them.

On an RMIT-managed Mac, leave desktop applications and signed-in browser control to the user. Use ordinary file processing, DOM tests and HTTP/SDK tests; do not use desktop automation.

Portraits are real 480 × 360 frames from the source videos, matched using the confirmed teacher catalogue. Representative portraits are reused only across matching source recordings. Paul Bozic’s plumbing recording and Andy Barimah’s mural recording have separate portraits and confirmed credits. `data/thumbnails.json` records the source and timestamp; `scripts/prepare-thumbnails.py` can regenerate these assets when supplied with the original media root and framing measurements. Thumbnail metadata does not alter answer IDs or existing review decisions.
