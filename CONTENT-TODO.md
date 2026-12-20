# Before this site goes live

Two kinds of item below. Placeholders are blanks somebody has to fill in.
Claims are statements already written into the pages that need a source
attached or need cutting.

## Placeholders

**`includes/config.php`**

- `SITE_URL` is `https://example.org`.
- `CONTACT_TO` is `hello@example.org`.
- `CONTACT_FROM` is `website@example.org`. Must be a real mailbox on the live domain.
- `FORM_SECRET` is the shipped placeholder. The form will not send until this changes.
- `CONTACT_PHONE` is a burner, added 19 September 2026, printed on the contact page and
  nowhere else. It is a plain `tel:` link with no obfuscation, because obfuscation does not
  survive a scraper that runs JavaScript and it costs tap-to-call. If the spam gets bad the
  phone gets turned off; set both `CONTACT_PHONE` and `CONTACT_PHONE_TEL` to empty strings
  and the block disappears. The two must agree, and nothing checks that they do.
- `CHANNELS` are all empty strings, and nothing reads them any more. The Scene redesign
  dropped the "Follow along" block from Get Involved, which was the last thing that printed
  them. Either fill them in and add a block back, or delete the constant.
- `MEETINGS` carries the county board dates from 19 January through 15 June 2027, read from the county's
  2027 meeting schedule on 20 December 2026. Each entry renders as its own block with the weekday
  worked out from the date, so `when` has to be something `strtotime()` understands.
  Anything it cannot parse still gets a block, printed as written. Top them up when that list runs short. The group holds no
  meetings of its own; add them here if that changes.

**`includes/place.php`**

- `SHERIFF_SALUTATION` is "Sheriff Hardwick", used once, at the top of the letter to the
  sheriff. Elected countywide, so check it after each election.

- `BODIES` carries all five commissioners with their office email and office phone, read from
  the county's district pages on 20 December 2026. Terms expire in 2028 for Districts 1, 3 and 5
  and in 2030 for Districts 2 and 4, so check the names after each election.
- The county also publishes a cell number for each commissioner. We list the office line only.
- `COUNTY_DISTRICT_MAP` points at the precinct map, linked above the list of districts because
  most people do not know which one they live in. Two things about it. It is 9MB, which the
  page states, and it is served from `irp.cdn-website.com` rather than from `sjcfl.us`, so the
  address is a file host the county happens to use and could change without notice. Recheck it
  with the rest of the links. Setting the constant to an empty string drops the sentence.
- The City of St. Augustine was removed from `BODIES` on 20 September 2026: it runs no
  separate Flock system, so there is nothing to write to it about. It still appears in
  `LOCAL_RESOURCES`, described as running "its own police department and its own
  procurement, separately from the county". That sentence is about procurement in
  general rather than ALPRs, but it sits close to the claim that was just corrected.
  Reword it or drop the entry.
- St. Augustine Beach was an open question about a fourth body. The same reasoning
  probably closes it: no separate system, nothing to ask for.
- `RECORDS_FEE_CAP` is set to $25. Check what St. Johns County actually charges before leaving that figure in the sample letter.

**`includes/survey-text.php`**

- The invite email's real wording is in `includes/survey-invite.php`, outside git, since 10
  October 2026. Its `DATE:` line is fixed text, "Saturday, October 10, 2026", so change it before
  a later round of invites. `SURVEY_INVITE_SUBJECT` and `SURVEY_INVITE_BODY` in this file are only
  the stand-in for an install without that file. If an admin has saved their own wording on the
  page, it masks the default until somebody presses "Put back the default subject and message".
- `SURVEY_MEMO` carries the date and the deadline exactly as the Google Form had them:
  October 10th, 2026, and October 23rd, 2026 at 5:00 PM. They are printed text. Nothing stops a
  candidate submitting after the deadline.
- No admin account exists until somebody runs `php tools/survey-admin.php add` and uploads
  `includes/survey-admins.php`. The README's "Admin accounts" section has the steps.

**`robots.txt`**

- Update the commented sitemap host, or delete the line.

**`assets/img/favicon.svg`, `favicon-32.png`, `favicon-180.png`**

- The group's mark: a white eye with a red slash on black, supplied 19 September 2026. The
  placeholder lens it replaced is gone. The header and footer print the site name in
  Instrument Serif and carry no mark, so these are the only place the logo appears today.
- The SVG is traced from the supplied 1024px original and is what modern browsers use. The
  two PNGs are cut from the same file: 32px for browsers with no SVG icon support, 180px for
  an iOS home screen, which ignores SVG either way.
- Redraw the SVG, not the PNGs, if the mark ever changes. Then re-cut the PNGs from it.

**Photographs**

The home hero has no photograph. It is a street map of the county seat with a camera on
every street, drawn by `assets/js/street-map.js` from `assets/data/hero-streets.txt`. To
move or zoom the map, change `HERO_MAP_FRAME` in `includes/place.php` and run
`php tools/hero-streets.php`. The OpenStreetMap credit in the corner of the hero is a
condition of the data's licence and has to stay.

The site uses three images and wants three more. What is in `assets/img/` now:

| File | Where |
| --- | --- |
| `cameras.webp` | Nowhere since the street map replaced it. Kept in case it comes back |
| `supreme-court.webp` | Home, "End the program" |
| `flag.webp` | Get Involved hero |
| `deflock-map.webp` | Resources hero |

Three home scenes have no photograph yet and print a mono caption in the corner naming the
shot they are waiting for:

- a reader at an intersection, shot from the public road
- a bare pole, or a camera coming down
- a resident at the public comment podium, no face toward camera

Until those exist the scenes render as near-black plates, which reads as deliberate. Drop the
`<span class="photo-note">` out of `index.php` if you would rather not advertise the gap. The
About and Contact heroes are text on black by design and need nothing.

**`anonymized.php`**

- The page argues that "anonymized" plate reader data is not anonymous. Supplied 19 September
  2026 and published close to verbatim. It is argument rather than reporting, and it carries
  no citations. Two sentences make claims about Flock's commercial conduct: that aggregate
  movement data is sold, and that the record is "available to any entity with enough money".
  If either is ever challenged, a link is the whole defence.
- It is not in the top navigation. It is reached from the home page problem section and from
  the footer page list.
- The hero carries `assets/img/network.webp` and the de-identification section carries
  `assets/img/redacted-plate.webp`. Both vignettes are in the stylesheet, not baked into
  the files, so the assets stay reusable and the darkening can be tuned. The four images
  on the other pages have their treatment baked in.
- The plate photograph is the argument that section makes: the plate is blurred and the
  car, the road and the weather are all still there. Do not replace it with a picture of
  a camera.

## Claims that need a source before publishing

Each of these is written as fact on a page. Attach a link, or cut the sentence.

**`index.php`, "What the camera on the pole is doing"**

- That Flock Safety records body type, color, roof racks, bumper stickers and visible damage, and markets it as "Vehicle Fingerprint". Source: Flock's own product documentation.
- That Flock's standard configuration keeps captures for 30 days. Confirm against current vendor documentation, because defaults change.

**`index.php`, "The search is not local"**

- "Agencies outside St. Johns County can, will, and have searched for plates inside our county feed." The first two are true of how the vendor's sharing network is built. **"Have" is a claim about this county specifically and nothing on this site supports it yet.** Either get it from an audit log through a records request, or soften the sentence.

**Removed in the redesign, no longer needs sourcing**

- The 404 Media pull quote about immigration enforcement and the Texas pregnancy case is gone from the home page. If you put it back anywhere, it needs the original links.

**`index.php`, the Fourth Amendment quote**

- Quoted accurately and in the public domain. Nothing to check.

**Anything about St. Johns County specifically**

- No page yet states that St. Johns County operates plate readers, how many, or under what contract. **That blocker is now liftable.** The records folder linked from the Resources page already holds a redacted sheriff's office plate reader policy, Flock contract riders dating to September 2022, a 2025 expansion document and training material. Read them and write the county-specific section from the documents, citing each one.
- A wrong number is still the fastest way to lose the argument in a commission chamber. Quote the paperwork, link the file.

**The records folder is on Google Drive**

- It is public, which is what makes it useful. Two things follow. Anyone who clicks it hands Google a request, which sits awkwardly beside the footer promise about third parties, so it is worth saying on the page that the link leaves the site. And the folder stays useful only while its sharing setting stays "anyone with the link"; if that is ever tightened the Resources page will point at a sign-in wall.

## Links

Every outbound link on the site was fetched and checked on 15 September 2026.
All 25 resolve. Two notes:

- **deflock.me now redirects to deflock.org.** Every link was moved to the .org
  address, so there is no redirect hop.
- **The Sunshine Manual link was dead.** `myfloridalegal.com/sunshine-manual`
  returned 404; the Attorney General moved it under `/open-government/`. Fixed,
  and the page it now points at carries the 2025 edition.

`ij.org` and `muckrock.com` answer 403 to automated requests. Both are behind
bot protection and load normally in a browser; that is not a broken link.

Recheck this list before launch and once a quarter after. Government sites
reorganise without redirects, which is how the Sunshine Manual link broke.

## Wording to review

- The About page says the group is unaffiliated and has no budget. Change it if either becomes untrue.
- The About page commits to not helping anyone interfere with equipment. Keep that line. It is the answer to the first bad-faith question you will get.
- The footer says the site sets no cookies and runs no analytics. That is true of what is here now. It stops being true the moment anyone adds an embed.
  The one exception is the sign-in cookie for `/survey-admin`, which only an admin who signs in ever receives. No reader gets it.
