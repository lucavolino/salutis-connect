# FSE Lazio: terms of use

Checked on 2026-12-24 by reading the public pages of `salutelazio.it`. This is a maintainer's reading, not legal advice, and the Region has not reviewed or approved it.

**Outcome:** no clause found that expressly forbids browser extensions or saving one's own documents. Some general clauses leave room for interpretation (see "Open points"), so the connector stays `experimental` and the extension is not to be published on a browser store until they are settled.

## What applies

[Note legali](https://salutelazio.it/it/note-legali) of the portal. Using the portal means accepting them, and they can change without notice.

| Section | What it says, in short | What Connect does |
|---|---|---|
| C. Restrictions | Personal, non-commercial use. No copying, distributing or creating material derived from the portal's information or services. | Saves the user's own documents to the user's own computer. Nothing is shared or republished. |
| D. Accounts | Credentials are personal; never use someone else's account. | Never reads credentials, never runs on login pages. |
| F. Prohibited uses | Do not overload the portal, access it without authorisation, or obtain material through means it does not intentionally provide. | Clicks the portal's own "Scarica" button when the user asks. "Importa tutti" goes one document at a time, only for the page on screen. No private APIs, no background visits. |
| H. Copyright | Contents may be viewed, downloaded and printed for personal use. The Region's name and logo must not suggest affiliation. | The project states that it is independent. It uses no logo of the Region. |

`robots.txt` allows all paths. The terms of the separate app "LazioPerLaSalute", published on the same site, forbid automated tools, but they cover that app and not the health record.

## Open points

- [ ] "Non-commercial use" when the receiving app is a commercial product, even though Connect is free and the user acts for personal purposes.
- [ ] The wide wording of section C ("creating material derived from" the service).
- [ ] Any further terms shown only after login. The Note legali say that single services may add their own, and those pages were not checked.
- [ ] A written answer from the Region, or advice from a lawyer, before publishing on a browser store.

Check again before every store release, and when the portal changes its terms.
