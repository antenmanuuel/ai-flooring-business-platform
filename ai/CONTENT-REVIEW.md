# Guide content review

The assistant repeats whatever the guides in `knowledge/` say, so they need to match how Anna Flooring really
works. `using-the-website.md` was written from the website's code and is accurate as of now. The other eight are
**starter content**: general flooring advice plus a few business details that only Anna can confirm.

Go through this list, correct the guides where needed, and then delete the `<!-- Starter content ... -->` line
at the top of each guide that's been checked. Edits are picked up automatically within 30 seconds while the
assistant is running (or run `uv run python -m app.ingest`). Afterwards, run `uv run python -m app.evals` and
update `evals/cases.json` if an answer should now be different.

## Business details to confirm

| Guide | Claim | Confirmed? |
|---|---|---|
| everywhere, also the site footer | Phone number (313) 555-0142 | ☐ |
| `faq.md` | Service area: "across Metro Detroit"; outside it, call to check | ☐ |
| `faq.md` | Installs hardwood, engineered wood, vinyl plank, porcelain and ceramic tile, laminate and carpet | ☐ |
| `faq.md`, `quote-process.md` | Quotes include labor, removal of old flooring if needed, and extra material for waste and cuts | ☐ |
| `faq.md` | To change or cancel a request, call (the website has no button for it) | ☐ |
| `quote-process.md` | "She may contact you by phone or email" if something is unclear | ☐ |
| `installation-process.md` | Help moving large furniture if asked ahead of time | ☐ |
| `installation-process.md` | Old flooring is "hauled away" when removal is requested | ☐ |
| `installation-process.md` | Subfloor problems (low spots, squeaks, moisture) are fixed before installing; is that extra cost mentioned in the quote? | ☐ |
| `installation-process.md` | Most single rooms take one day | ☐ |
| `installation-process.md` | Wait 24 hours before moving heavy furniture back | ☐ |
| `installation-process.md` | Solid hardwood acclimates "a few days" in the home | ☐ |

## Not covered yet (the assistant will say it doesn't know)

Questions people commonly ask that no guide answers. Add a section for each one Anna wants the assistant to handle:

- Warranties (on materials and on installation)
- Payment: deposits, accepted payment methods, financing
- How far ahead installations are usually scheduled
- Whether Anna sells materials without installation
- Business hours, and whether there's a showroom to visit
- Licensing and insurance
- Free estimates or in-home measuring

## General advice to sanity-check

The care and room-choice advice (cleaning products, humidity 35 to 55 percent, grout sealing every year or two,
carpet deep-cleaning every 12 to 18 months, which floors suit basements and bathrooms) is common industry
guidance. Anna may want to adjust it to the products she sells, for example a specific cleaner she recommends.
