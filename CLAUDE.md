# Worn

A personal wardrobe app, built as a PWA, one step at a time.
Keep this file updated whenever a decision changes. It will be public: no secrets or personal data here.

## Status

- Step 0 (plan): approved 2026-12-27.
- Step 1 (phone test): confirmed working on the owner's iPhone 2026-12-27.
- Step 2 (design): look chosen 2026-12-27.
- Step 3 (adding clothes): confirmed working on the owner's iPhone 2026-12-27.
- Step 4 (closet): done 2026-12-28, with changes the owner asked for: item names, margins, bottom bar.
- Step 5 (backup): built and proven in automated tests 2026-12-28. The owner has not yet confirmed saving and restoring a backup on the iPhone.
- The owner then said to continue with the rest of the build, so Steps 7 and 8 were built together.
- Step 6 (real use): under way. The owner does not want a separate test app, so on 2026-12-28 the closet they had been using in Worn Test, with 114 items, became the real one at `/Worn/`.
- Step 7 (outfits) and Step 8 (trips): built 2026-12-28, waiting for the owner to test and approve.
- Claude, Step A (suggested details), with fit, sleeves, and label reading: built 2026-12-28. The owner added their key and it works. Waiting for them to approve.
- Claude, Step B (chat), approved 2026-12-28, in three parts. Stop after each one for the owner to test:
  1. Chat, closet advice (what is missing, what there is too much of), and outfits: built 2026-12-28, waiting for the owner to test. Tested only with made-up answers, so real answers and their cost are not checked yet.
  2. Weather: built 2026-12-28, waiting for the owner to test. They could not test part 1 yet and said to continue. The owner picks their city in Settings, and each chat message then includes the 16-day forecast from Open-Meteo.
  3. Trips planned by Claude: built 2026-12-28, waiting for the owner to test. The plan is outfits plus extra pieces, saved with one button, and the existing packing list follows from it.
- My style, approved 2026-12-29: built, waiting for the owner to test. About me, preferences, and photos of outfits they like, all used by the chat. Tested only with made-up answers.
- Photos of things to buy, approved 2026-12-29: built, waiting for the owner to test. Tested with made-up searches and a few real store pages, but not with Claude's real web search, so whether Claude Haiku 5.5 may use it and what it costs are not checked yet.
- Outfits shown as worn, approved 2026-12-29: built, waiting for the owner to test with real photos. Tested with drawings and test shapes only.
- Open and closed pieces, approved 2026-12-29: built, waiting for the owner to test. Tested with one real open jacket photo from the owner, over drawn clothes.
- Ties, approved 2026-12-29: built, waiting for the owner to test. Tested with drawings only.
- Wore this, Today's outfit, Should I buy this, Build around this, and the wish list, approved 2026-12-29: built, waiting for the owner to test. Tested with made-up answers, so Claude's real advice and its cost are not checked yet.
- How it fits me, measurements, and a photo of the owner in the outfit, approved 2026-12-29: built, waiting for the owner to test. Tested with made-up answers and a drawn stand-in for a person, so Claude's real advice, its cost, and pasting a cutout on the iPhone are not checked yet.
- Not for me, on outfits Claude suggests, approved 2026-12-30: built, waiting for the owner to test. Tested with made-up answers, so how well Claude follows it is not checked yet.
- Outfits with pieces the owner does not own, and Ideas, approved 2026-12-30: built, waiting for the owner to test. Tested with made-up answers, so Claude's real ideas and their cost are not checked yet.
- Step 9 (final check): speed checked with 400 simulated items. The rest waits for Step 6.

## What it is for

Tracking the clothes in my closet, outfits I want to wear, and packing for trips. It should be comprehensive, easy to use, and beautiful. Only I will use it for now, mostly on my iPhone from the home screen.

## Decided

- Name: Worn, both for the app and the GitHub repository. The folder on my Mac stays named `Wore`. Do not rename it.
- One app for the owner, not a real one and a test one.
- Hosting: GitHub Pages, from a public repository.
- Database, sign-in, and photo storage: Neon, in a US East region.
- Sign-in: email and password. One account, mine. Nobody else can register.
- Bulk adding: I take photos in the iPhone Camera app, then select many at once in the app.
- Uploading asks me for nothing except the photos.
- Some items have one photo and some have several, such as front and back. Each item has one main photo, and I can change which one it is.
- I fill in details in a review grid, where I can edit several items at once.
- Claude suggests a name, type, fit, sleeves, color, pattern, brand, and material for new photos, and reads brand, size, and material from label photos. Suggestions are stored apart from the item and only count once I accept them. Accepting fills blanks and never replaces what I entered.
- Clothing photos may be sent to Anthropic for this.
- Claude may cost up to $5 a month, and as little as possible. Use the cheapest model that does the job: Claude Haiku 5.5 for details, and one step up, Claude Sonnet 5.6, for the chat.
- Chats are not saved. A chat lasts until New chat is tapped or the app closes.
- In the chat Claude only suggests. Nothing is saved, changed, or archived until the owner taps.
- My style is in Settings: height, weight, build, top, pants, and shoe sizes (no age), preferences in their own words, and up to 60 photos of outfits they like, each with an optional note. Those photos can be sorted into groups the owner names, such as Summer outfits or Fancy, and one photo can be in several. Claude uses a group's photos when they fit what is asked. All optional. It is sent to Anthropic with each chat message.
- Outfit photos come from the camera roll. There is no Pinterest connection.
- When the owner says something lasting about their taste in the chat, Claude offers a button that adds it to their preferences. Nothing is added without a tap.
- My style is included in backups.
- When Claude suggests buying something in the chat, a Show photos button under it finds up to 3 real examples from stores, with the store's name, and the price when the store lists it. Tapping one opens the store. Nothing is looked up, or paid for, until the tap.
- An outfit is shown as one picture, laid out as if worn: tops over bottoms over shoes, jackets on top, hats above, bags and other things beside. It replaces the separate photos in the outfits list, trips, and Claude's outfit suggestions, and shows while building an outfit. An opened outfit has a large picture and the separate photos below it. In the chat, the picture is as wide as the text, with its pieces in one row of small photos under it that scrolls sideways, and tapping one opens it. A button in the picture's top right corner takes the jacket off or puts it back on. It says what a tap does: "Jacket off" or "Jacket on". Pieces may cover each other here. The layout is automatic, with no moving or resizing by hand for now. Samples are in `design/outfit-view/`.
- A shirt, sweater, hoodie, jacket, blazer, or coat can have one open photo, marked under Photos with "This is the open photo". Outfit pictures then show it open when there is something under it, with a button in the top left corner, such as "Close shirt" or "Open shirt", that says what a tap does. It starts open. Which way it was left is not saved.
- Tie is a type, under Accessories. A tie's only photo is of it tied, with a knot and nothing around the neck, made in Gemini. The owner swaps it in with Replace this photo. In an outfit with a Shirt, it hangs from the collar to the waist, over the shirt and under everything else. A shirt with a tie stays closed. Claude suggests a tie only with a collared shirt, for something dressy or when asked.
- Wore this: one button on an outfit marks it as worn today, with an optional rating: Loved it, Fine, or Not for me. The day and rating can be changed later under Worn on the outfit's page. An item's page shows how often it was worn, and Filter has "Not worn yet". A record keeps the pieces worn that day, even if the outfit is changed or deleted later. Claude sees it, learns from the ratings, and avoids repeating an outfit within 7 days.
- Not for me is a button on every outfit Claude suggests in the chat, also in trip plans. One tap saves it, and why is optional: a reason from a list, or their own words. Claude is told not to suggest it or one nearly the same again, and to learn from the reason, but it can still use the pieces. It waits until asked for a replacement. Disliked outfits are listed in Settings, where they can be removed, and are in backups. Saving a trip leaves out its disliked outfits.
- When the owner asks, Claude can suggest outfits with pieces they do not own, or made entirely of them. Otherwise it only uses the closet. Those that need one new piece come first. Each such piece is a simple drawing in its color with a dashed edge, marked Not owned, and has Show photos and Add to wish list. These outfits are saved as ideas, in Outfits between Outfits and Trips, never among the outfits. Tapping a drawn piece picks the real one from the closet, and after the last one the idea becomes a normal outfit. Trip plans only use clothes they own.
- Today's outfit is a button on the Outfits page and in an empty chat. It asks Claude in the chat for 2 or 3 outfits. An outfit Claude suggests has a Wore this button, which also saves it.
- Should I buy this: a photo can be added to a chat message, from the camera or the camera roll. Sent without words, it asks "Should I buy this?". The photo is not saved.
- Build around this, on an item's page, asks Claude in the chat for outfits with that exact piece.
- The wish list is in Settings. Things Claude suggests buying are added with a button. It keeps the store links that Show photos found, so they are not paid for twice. It is included in backups, and so is what was worn.
- Fits me: an item can be marked Too small, Just right, or Too big, and where: shoulders, chest, waist, hips, sleeves, or length. It can be set on several items at once and is optional. Claude uses it, with the brand and size, to advise on sizes, and says so when it has nothing to go on. A photo of a store's size chart can be added in the chat.
- Body measurements are in My style: chest, waist, hips, and inseam, in inches, all optional. Each has How to measure, with detailed steps and pictures. The pictures are drawings.
- A photo of the owner can be added to a day marked Wore this, one per day. "How does this fit?" sends it to Claude in the chat. Claude then offers to save how each piece fits, which only happens with a tap.
- The owner's face and background must never leave the phone in those photos. The iPhone's own cutout removes the background, and the app refuses a photo that still has one. The owner places a line, and everything above it is deleted, not blurred, before uploading.
- Not every outfit needs a jacket. Claude adds one only when the weather, occasion, or look calls for it, and the jacket button only shows when there is one over a top. Three layers on top are only for when it feels colder than about 45°F, or when asked for. Thin pieces go under roomy ones, never a thick flannel under a slim sweater or a fitted jacket. Outfits suggested together must be built differently, not one formula in other colors. Claude adds accessories from the closet whenever they suit the outfit.
- Those photos are found with Claude's own web search, on the same key. The owner does not want another service, account, or key added.
- The owner dislikes using an outside weather service. Open-Meteo stays for now, but it has to be changed later. One option is Claude's web search, at about 1 to 3 cents a lookup and less exact. Ask before choosing.
- Long-term goal: the app should help me dress better, not just track my closet.
- Brand and size are optional. I may add them later.
- A label photo is optional and can be added any time. I type in any label details myself.
- Only one photo and a type are required. Everything else can be blank.
- New uploads have no type yet, so they wait in "Needs review" until I set one.
- I can permanently delete a photo, an item, or several items at once. The app always asks first. Deleting an item's last photo deletes the item.
- Design: Look 1's magazine style with Look 2's tools, meaning search and filter always visible and 2 to 6 items per row, starting at 4, changed by pinching like iPhone Photos. It is not in Settings. Prototypes are in `design/looks/`, rules in `design/README.md`.
- My photos are edited in Gemini first. They are large PNG cutouts with transparent backgrounds. The app must never crop or visibly edit a photo.
- Do not add an image package. Shrink photos using only what is built into Safari.
- No photo editing in the app for now. I need to be able to replace a photo while the original is kept.
- Grouping: each photo starts as its own item. I tap the matching photos, then "Same item", and they collapse into one card. Undo appears right away, and "Split out" on any photo works at any time.
- Photo size: photos up to 2560 pixels on the long side keep their exact dimensions. Larger ones are reduced to 2048. The app also keeps a small thumbnail. This saved copy is what "original" means in the app. The full file stays in my camera roll.
- Photo files: a normal photo is saved as a JPEG. A cutout is saved as its colors (JPEG) plus its shape (PNG), combined on the phone.
- An item can have several colors, up to 6, the main one first. Claude suggests all the main colors it sees, up to 4.
- Camo is a color. Claude answers it instead of the colors within the camouflage. There is no "Multicolor": the main colors are picked instead.
- Tops, Layers, Bottoms, and so on are only in the Filter pop-up, under Kind, not in a row on the closet page.
- Each box in My style opens the right keyboard. Weight, height, pants, and shoes only take numbers. Top size is picked from a list. Build and preferences are free text.
- Height is two boxes, feet and inches. Pants size is two boxes, waist and inseam. They are saved as text, such as "5 ft 10 in" and "32 waist, 30 inseam".
- Search works on every detail, including brands. It also finds items still waiting for review, and uses what Claude suggested until something else is entered.
- Fit and sleeves are separate from type, so a boxy short sleeve button-down is Shirt, Boxy, Short sleeve. Fit is for tops, layers, and bottoms, with different choices for bottoms. Sleeves are for tops. Both are optional and hidden where they do not apply.
- Type, fit, sleeves, color, and pattern are picked from the lists in `shared/lists.ts`. Brand, size, and material are typed.
- Offline: my closet and packing lists can be viewed offline, view only.
- A filter for items with missing details.
- Items can have an optional name, so I can search for something specific. Names are set one item at a time.
- No help text anywhere: no instructions, tips, or explanations on any screen. The one exception, which the owner asked for, is How to measure. Only status, errors, and questions before deleting or restoring.
- Pop-ups show at the top of the screen for 1.5 seconds, or 3 if they have Undo or a long message. The upload message clears itself after 3.
- Nothing on a page touches the edges of the screen, least of all photos.
- Navigation is a bottom bar that never moves, like Instagram: Closet, Outfits, Add, Chat, Settings. Ideas and trips are part of the Outfits page, with a switch at the top. No back arrows or buttons at the top that scroll away. Review opens from a small solid button, "54 to review", between the closet's name and its count. It is as tall as the count and stands on the same line. It must stay solid, because plain text blended in too much. It shows when something is waiting. Archive is in Settings.
- The bottom bar never rides up on top of the keyboard. It is hidden only while the keyboard is open.
- An item's page title is its name, or a description such as "White T-shirt" if it has none. The name is not repeated in the details.
- Item, outfit, and trip pages have one row of matching buttons. Every photo action is in one list under Photos.
- Light and dark mode, following the iPhone setting.

### Not included for now

- Calendar for planning outfits by date

## Rules for how we work

1. Do one step, then stop and wait for me to say "approved". Never start the next step early.
2. Before each step, tell me in a few lines what you will build and what you need me to decide.
3. If something is not under Decided, it is not decided. Ask me.
4. After each step, give me a short checklist to test on my iPhone. Tell me what you tested and what you could not.
5. After each step, re-check that everything from earlier steps still works.
6. Fix problems before adding anything new.
7. Commit after each approved step so we can go back.
8. Test on a separate Neon branch. Never test on my real data.
9. Before changing how data is stored, tell me, make a backup, and keep existing items working.
10. Keep replies short and in plain language. If I ask for something that is a bad idea, say so.

## Data rules

- Never save invented details. If something is unknown, leave it blank.
- Claude should try to judge the material from a garment photo, including whether it looks water resistant, and suggest it. It is a suggestion like any other. Percentages come only from a label, a product page, or me.
- Claude suggests a specific name, such as "Black Rain Jacket", only when it says more than color, pattern, and type.
- Claude suggests a brand only when its name or logo is readable.
- Mark AI suggestions as suggestions until I approve them. Never overwrite something I entered.
- Archive items by default. Permanent deletion needs a confirmation.

## Cost and safety

- Stay at $0, except for Claude, up to $5 a month. Never upgrade a plan, add a card, or turn on a paid feature without asking me.
- Use only well-known, actively maintained packages. Ask before adding any that are not in the approved list below, and tell me why each is needed.
- Assume the code is public. No passwords, keys, or personal data in the code or git history. Commit with GitHub's private noreply email address, never a real one.
- Never ask me to paste a secret into chat. Tell me which command to run.
- Photos are private. A photo link must not work for someone who is not signed in, except short-lived links the app creates for me.

## Approved packages

- React, Vite and its React plugin, TypeScript: build the app
- Hono: organize the API
- pg: talk to the database
- AWS S3 client and presigner: create photo links for Neon storage
- Anthropic's SDK (`@anthropic-ai/sdk`): talk to Claude
- Neon's command line and config tools: deploy
- Vitest, Playwright: testing

GitHub's command line tool (`gh`) is also approved for setup.

## Structure

- App: a static site on GitHub Pages. It uses `#` addresses so refreshing any screen works. Base path, PWA start address, and service worker scope must match the Pages subfolder.
- API: one Neon Function. Its address is public, so it checks who is calling on every request, rejects any account but mine, and allows only my GitHub Pages address in CORS.
- Photos: go from the phone straight to a private Neon bucket using short-lived upload links made by the Function. Viewing links last about 15 minutes. Thumbnails are cached on the phone.

### Areas

- `real` (Neon branch `closet`, which was named `test` until 2026-12-28, site `/Worn/`): the owner's closet, with real items. There is no separate app for the owner to test in. Every change must pass all checks on `dev` and `restore` before it goes here. Make a Neon backup branch before changing its tables.
- The Neon branch `main` is empty and unused. It is Neon's default branch, so it stays.
- `/Worn/test/` still serves the old Worn Test app, which shows the same closet. Remove it once the owner says they use the Worn icon.
- `dev` (Neon branch `dev`): automated tests only. The server tests use it.
- `restore` (Neon branch `restore-check`): automated tests only, with its own separate photo storage. The phone tests use it, so they can run alongside the server tests. The backup test then restores into it from `dev` and compares every detail and file.
- `scripts/test.mjs` clears made-up Claude costs in both before each run, because they once added up to the $5 stop and failed the tests.
- Neither ever has a Claude key. They use made-up answers from `api/fake-claude.ts`, so tests cost nothing.

### Commands

- `npm test`: all automated checks, on `dev`. `node scripts/test.mjs phone -g "name"` runs one phone test
- `node scripts/deploy-api.mjs <area>`: database tables, API, photo storage settings
- `node scripts/publish-site.mjs <area>`: build and publish the site to the `gh-pages` branch
- `node scripts/create-account.mjs <area>`: the owner runs this to set their email and password
- `node scripts/set-claude-key.mjs <area>`: the owner runs this to save their Claude key in Neon

### Data tables

- Items: name, type, fit, sleeves, color, pattern, brand, size, how it fits the owner and where, material, main photo, archived or not
- Photos: which item it belongs to, garment, label, or open, color and shape files with sizes, which photo it replaced
- Groupings: what each "Same item" changed, so it can be undone
- Suggestions: what Claude suggested for a photo, kept apart from the item
- AI usage: tokens and cost of each request to Claude
- Outfits: name, and the items in each
- Trips: dates, destination, and chosen outfits and items
- Style: one row with what the owner says about themselves
- Looks: photos of outfits they like, with a note and the names of their groups. A group exists as long as a photo is in it. The photo is in Photos, without an item
- Wears: a day an outfit was worn, its name then, and the rating. Wear items: the pieces worn that day
- Wear photos: which photo of the owner belongs to which day. The photo is in Photos, without an item
- Dislikes: outfits from the chat that were turned down, with why and how many pieces they had. Dislike items: those pieces
- Ideas: outfits with pieces not owned yet, which are described in one field. Idea items: the pieces they do own
- Wishes: things to buy, with search words, the pieces each goes with, and what was found in stores
- Packing list: worked out from the trip's outfits and items. Only the checked items are stored

## Technical notes

Checked against documentation on 2026-12-27 unless marked untested.

- iPhone home screen apps can drop Neon's sign-in cookie (neondatabase/neon issue 12934, open). Do not depend on cookies. Tested 2026-12-27: Neon does not accept its session token in the Authorization header. So the Function checks the password with Neon, then issues its own token. Only a hash of it is stored in the database.
- The app checks for a new version each time it is opened and shows its version at the bottom of the closet. GitHub Pages lets phones reuse a page for 10 minutes, so the service worker always asks for the current one.
- Sign-in lasts 90 days and renews with use. This is a default Claude chose, not a decision by the owner.
- Turn on Neon's `disable_sign_up` setting after creating my account. Tested and working.
- CORS only restrains browsers. The sign-in check is the real protection.
- All GitHub Pages projects under one username share one web address and its saved browser data. Do not host untrusted code there.
- A normal Neon branch copies the parent's data, photos, and accounts. Create the test branch while everything is empty, and never refresh it from real data.
- A Neon restore does not bring photos back. Never overwrite a photo file: always save under a new name. The Step 5 export is the real backup.
- Neon buckets allow every web address by default. Restrict them to the app's address.
- Neon free plan, per project: 1 GB of database, 5 GB of files, 5 GB of transfer a month. Going over the transfer limit suspends the database. File storage counts all branches together, including the test branch.
- Show photo storage used in the app. Monthly transfer has to be checked in Neon's console.
- Cutouts: Safari cannot save WebP, and a JPEG alone turns transparency white. That is why a cutout is two files. On one real photo, 4.1 MB became about 0.46 MB including thumbnails. Photos added before Step 3 have white baked in and must be deleted and added again.
- A photo's id comes from its contents, so adding the same file twice does not make a copy.
- "Same item" keeps the first item tapped and only fills its blank details from the others. Undo is refused if a photo was split out or deleted since.
- Neon pauses sign-ins for about 10 seconds after 5 in a row. The app must not report that as a wrong password.
- Replacing a photo links the new one to the old one. Deleting a photo also deletes the earlier ones it replaced, after asking.
- A label photo or an open photo is never an item's main photo while it has another photo. Marking a second photo as open takes over from the first.
- A tie goes beside the outfit if there is no Shirt, or if its photo is not between 3.5 and 12 times as tall as wide, which means it is flat or rolled up.
- An open photo must be a cutout whose gap is see-through, without the inside back. It is drawn at the same height as the closed one, whose shape decides all the sizes, so opening or closing moves nothing else. Claude is not asked about open photos.
- Archived items cannot be edited until restored.
- Offline: the closet list and every current thumbnail are saved on the phone each time the closet loads. Signing out removes them. Playwright's default private mode forgets saved photos on reload, so the offline test uses a normal profile.
- A backup is a plain zip: `closet.json`, full photos in `photos/`, thumbnails in `small/`. It includes the archive and earlier photos, but not the "Same item" undo history.
- Restoring only adds what is missing. Items and photos already in the closet are never changed. It is safe to run again after a failure.
- A backup downloads every photo, so it counts toward the 5 GB monthly transfer. The zip is limited to 3.9 GB.
- Outfits and trips keep pointing at an item after it is grouped into another, and show the item it became part of. This is why undo works for them too.
- A new outfit needs a name. Outfits Claude suggests come with one. Older ones without a name show as "Unnamed outfit", and need one when edited. Trip dates are optional. Deleting an outfit or trip never deletes clothes.
- Deleting an item removes it from outfits and trips. Restoring that item from a backup does not put it back into outfits that still exist.
- Neon branches `test-backup-step2`, `test-backup-step4`, `test-backup-step5`, `test-backup-stepA`, `test-backup-fit`, and `test-backup-names` are copies of the owner's closet from before tables changed.
- The Claude key is a write-only secret on the Neon Function. Other deploys leave it as it is. It is never in the app, GitHub, or a file.
- Claude is asked once per new item, about its main photo, after uploading. It is asked once about each photo marked as a label, sent at up to 1400 pixels so small print is readable. A label's answer wins over the garment's, and its exact fabric may be offered in place of a material without percentages. The phone sends a temporary JPEG of up to 1120 pixels on gray, because a cutout's saved colors do not show its shape. The answer is reused, even after grouping. The first real request cost $0.00012, with the first, simpler question. The current one uses a larger photo and lets Claude think, so it costs more. Not measured yet.
- The server stops asking once $5 is recorded in a calendar month (UTC). Each area counts separately, so the spending limit in the Claude Console is the real cap.
- Suggestions are not included in backups.
- Chat: the phone draws every piece that is not archived on numbered sheets, 20 to a sheet, from the thumbnails it already has, and sends them with each message. The server adds the details and saved outfits, and drops any piece Claude names that is not in the closet. The sheets are reused by Claude at a lower price for 5 minutes, so the first message of a chat costs the most. Nothing about a chat is stored except its cost.
- An iPhone may give up on a request that is silent for a minute, so `/chat` sends spaces while Claude thinks. This means its errors arrive as `error` in a normal answer.
- Weather: Open-Meteo is free for personal use, needs no key, and asks for a link next to its data, which is in Settings. The server asks it, so it is only ever sent a city. The city is kept on the phone and removed when signing out. If the forecast fails, the chat still works.
- Outfit pictures are made on the phone from the thumbnails, with nothing new stored. `app/src/figure.tsx` finds the garment inside each cutout, and `shared/figure.ts` sizes it by its type, using typical lengths in inches. A photo that is not a cutout shows as a rectangle. Only one bottom, one pair of shoes, and one of each type of top are worn. Extras go beside. Pieces hang from the shoulders: a hood is found from the outline and goes above them. Each piece is drawn small enough to stay inside the outline of what is worn over it, and a jacket large enough to cover. A piece still waiting for review is placed by the type Claude suggested, and its suggested name in the chat ends with a question mark.
- Show photos: `/products` sends Claude only a few search words, then opens each page it found and reads the photo, name, and price the store publishes for search engines. Pages that are not a single product are skipped. Each search costs 1 cent plus a little for reading. Haiku searches, and Sonnet takes over if Haiku is refused. Results are kept while the chat is open, or with a wish.
- Store pages come from a search, so the server only opens ordinary public https addresses and checks every redirect. Some stores refuse, and are skipped. The phone loads the photos straight from the stores, without saying where from. They are never saved.
- Claude can look up the weather for any city and dates while it answers, up to 4 times per message. Days within about two weeks get the forecast. Later days get what those dates were like in the last three years, from Open-Meteo's past weather. Each lookup adds a turn, which costs extra.
- Saving a trip plan for a trip that is already saved only adds to it. Its name, dates, and packed items stay.
- Each sheet of 6 outfits they like adds about half a cent to the first message of a chat, so 60 photos add about 4 to 5 cents.
- Outfits they like are drawn 6 to a sheet, labeled "Look 1" and so on, and reused like the closet sheets. What is written in My style is sent fresh each time, so editing it does not make the closet cost full price again.
- The same photo can be in the closet and in My style, because it gets a different id in each.
- A disliked outfit that lost a piece is still told to Claude, with how many pieces are gone, so what is left is not taken for the problem. Claude gets the newest 80. Backups include them from version 9.
- Pieces that are not owned are drawn by `app/src/drawn.ts` and measured and arranged like photos. A wish for one has the same id as the piece, so photos found once are kept in both. An idea and the outfit it becomes have the same id, and a backup never brings the idea back beside its outfit. Backups include ideas from version 10.
- Photos of the owner: `app/src/fitphoto.tsx` draws only what is below the line onto a new picture, and only that is uploaded. A photo counts as having no background when at least 5% of it is see-through. Safari only allows pasting if it is asked for directly in the tap. Deleting the day, the outfit, or the photo deletes the files. They are in backups, from version 8.
- Changing an item's type clears places that the new type cannot have, and Just right clears all of them. "Same item" takes how it fits and where from the same item, never a mix.
- Restoring My style from a backup only fills blanks and adds missing photos.
- Chat photos are shrunk to 1120 pixels and sent again with each later message, so only the newest 3 are kept. Send waits until a photo is ready.
- Deploy one area at a time. Two at once can both try to renew the Neon sign-in, and one fails.
- An app update waits while a chat is open, because it would end the chat.
- Colors share one text field, as "Navy, White". Items from before 2026-12-28 with one color needed no change.
- A filled-in detail is only offered something that adds to it: more colors that include the current ones, or a label's exact fabric or brand. Items already in the closet are listed under Suggestions in Review only if Claude was asked after their last change.
- `VERSION` in `api/claude.ts` goes up when a question improves. Every item is then asked about once more, at a few cents for the whole closet. Dismissed suggestions stay dismissed until then.
- Neon's free plan allows 10 branches, and all 10 are in use. An old backup branch has to go before a new one can be made. Ask first. Until then, `node scripts/save-tables.mjs real` saves the closet's data, without photos, to `backups/` on the owner's Mac, which git ignores.
- Changing an item's type clears a fit or sleeves that the new type cannot have.
- iPhones have a bug where anything fixed to the bottom can stay in the middle of the screen after the keyboard closes (WebKit 297779). So on the chat page nothing is fixed: the page is as tall as the screen, and only the messages scroll. Do not make its box or the bottom bar fixed again there.
- Never set a page's height in `vh`. In a home screen app it includes the clock area above the page, so the page is about 59 points too tall and the bottom bar is pushed off the screen (WebKit 316008). The chat page fills its box with `inset: 0` instead.
- `app/src/keyboard.ts` hides the bottom bar while the keyboard is open, on touch screens only. It checks how much of the page is covered, because a field can stay selected after the keyboard is gone. In the chat the bar comes back the moment the keyboard starts to close, behind it. On other pages, where the bar is fixed, it waits until the keyboard is gone. Sending a chat message closes the keyboard.
- Playwright cannot show how a home screen app and its keyboard behave. Check layout or keyboard changes in Xcode's iPhone simulator (iOS 26.5), with the app added to the home screen, both with the full keyboard and with only the strip that a connected keyboard leaves. On 2026-12-29 it showed both chat bugs, and that they were fixed.
- The bottom bar is replaced by the action buttons while items are picked.
- iPhone uploads can arrive out of order and without timestamps. Never group photos into items by upload order or time alone.
- Resize photos on the phone and convert them to JPEG before uploading. Upload a few at a time, show progress, and allow retrying failures without redoing the rest.

## Steps

**Step 0: Plan.** Done.

**Step 1: Phone test.** Plain screens, no design. Set up Neon and GitHub Pages, deploy, and have me check on my iPhone that I can:
- Install it to the home screen and sign in there
- Close it fully, reopen it, and still be signed in
- Select 10 photos at once, upload them, and still see them after reopening
- Group two photos as one item

Claude checks that a new account cannot be created and that photos cannot be opened when signed out. If sign-in or uploads fail on my iPhone, stop and give me options. Do not work around it silently.

**Step 2: Design.** Show me three clearly different looks for the main closet screen, using placeholder items. I pick one before building further.

**Step 3: Adding clothes.** Bulk photo upload, grouping photos into items, review grid with editing of several items at once. No AI.

**Step 4: Closet.** Photo grid, search, filters including missing details, and an item page with all photos, editing, adding more photos or a label later, photo replacement, and archive.

**Step 5: Backup.** Export all data and original photos, and import them again. Prove it works by restoring into a separate test branch. I will not load my real closet until this passes.

**Step 6: Real use.** I add about 20 real items, including some with several photos, and say what was slow or annoying. Fix those before moving on. Then decide whether to add AI.

**Step 7: Outfits.** Build an outfit from closet items, save it, and edit it.

**Step 8: Trips.** Set dates and destination, add outfits or single items, and get a packing list with checkboxes. An item used in two outfits appears once.

**Step 9: Final check.** Test everything together, then fix speed, layout, and wording problems.
