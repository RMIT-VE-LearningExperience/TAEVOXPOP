# Reviewer maintenance

- Follow the RMIT-managed Mac rule: no desktop application, existing browser, AppleScript, Accessibility or equivalent automation. Stop if a security control flags an action.
- Run `npm run build` and `npm test` after changes. Do not run the live cloud smoke test without authorisation to create its temporary review.
- Preserve the schema, answer IDs, review-scoped browser backups and queued unsaved choices. Never mark a failed or pending write as saved or a pending completion as complete.
- Test Pause/Resume at the same position, rapid selection changes, end-of-passage replay, offline retry, reload recovery and read-only viewing links.
- Never commit reviewer session links, tokens, local response backups or `node_modules`. The owner approved public interview content; that does not approve publishing private feedback links.
- Keep all runtime media and Word links relative and complete. The original MOV files and the Premiere project are outside this repository; do not introduce broken references to a designer's local Mac.
- Review content is a draft snapshot. Do not treat transcript-based navigation marks as final edit points. Maddy is the interviewer; Andy Barimah (mural / Youth Work) and Paul Bozic (plumbing) are separate, user-confirmed teachers. Preserve historical custom passages when correcting source credits.
