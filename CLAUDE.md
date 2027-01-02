# NextMatch

Pickup basketball and flag football app for Texas. Plain HTML/CSS/JS (no build step) on Firebase:
`public/` is the site, `firestore.rules` the security rules, `functions/` the server code (player points,
notifications, reminders, auto-hiding reported posts). Setup steps for the owner are in README.md.

## The owner reviews changes through the preview link

The owner is not a developer. They review every change at the **preview link**:
https://claude.ai/artifact/NkD6tfxsr5zSZthu2FVbhQ

It runs the real `public/app.js` on an in-browser stand-in for Firebase with sample players
(`preview/mock/core.js`), so no Firebase project is needed. After any change to `public/`:

1. `node preview/build.mjs` (writes `preview/dist/`, which is git-ignored)
2. Publish with the Artifact tool, passing `url` = the preview link above, `file_path` =
   `preview/dist/index.html`, `root` = the absolute path of `preview/dist`, and `files` mapping each of `app.js`, `us-cities.js`, `config.js`, `styles.css`,
   `auth.css`, `mock/core.js`, `mock/firebase-app.js`, `mock/firebase-auth.js`,
   `mock/firebase-firestore.js`, `mock/firebase-functions.js`, `mock/faces.js` to itself (e.g. `"app.js": "app.js"`). Read the artifact first
   if this session hasn't read or published it.
3. Give the owner the link and say in plain words what changed.

If the app starts using a new Firebase function, add it to the matching file in `preview/mock/`
(and to `core.js`). If a server rule changes in `functions/lib.js`, mirror it in `core.js`
("Server behaviour" section) so the preview behaves the same. Add sample data in `seed()`.

## Switched-off features

`FEATURES.workouts` in `public/config.js` is `false`: weekly fitness challenges, "Log a workout",
the Training feed tab and workout posts are hidden (the code and rules are still there).
The owner asked to take workouts out for now; flip it to `true` to bring them back.

## Looks (themes)

The owner chose the **winter look** (white and ice blue, `winter`, the default in `LOOKS` in app.js) with every theme offered in
Settings → App theme (16: Colors, Styles, Gaming; Black & Gold, Gym Print and Neon Arcade among them). The winter colors are the
base block at the end of `public/styles.css`; every other look is put on top by `applyLook`. Start-up is winter too: `theme-color`
in index.html, `manifest.webmanifest`, `mobile/capacitor.config.json`, the iPhone launch screen (`LaunchScreen.storyboard`,
`Splash.imageset`) and the winter app icon (`public/icon.svg`, PNGs in `public/` and `AppIcon.appiconset`). Falling snow and the
"Winter Season" badge on Today are on (`FEATURES.winter` in `public/config.js`). (Black & Gold as the only look was tried and undone.)

## Map tab

Courts and fields players add live in `places` (pictures in `places/{id}/photos`, shrunk to JPEG on the
phone and stored in the database, so Firebase Storage isn't needed). The map uses Leaflet from cdnjs,
loaded when the Map opens; its CSS is inlined in `styles.css`. Street map pictures come from
`MAP_TILES` in `public/config.js` (OpenStreetMap). On Apple devices (and Settings → Maps app = Apple) the street map is Apple Maps
(a real MapKit JS map made by `makeMap()`/`appleMap()`, which answers the same few Leaflet calls; pins go through `addPin`/`clearPins`); its key is `public/apple-maps.js`, empty in git and filled in
by `scripts/apple-maps-token.mjs` in both GitHub jobs from the `MAPKIT_KEY_ID`/`MAPKIT_KEY` secrets (OpenStreetMap until then). Inside the iPhone app Apple answers MapKit JS with "Unauthorized" (the page isn't a website), so there the map is the live site's `public/map-frame.html` (+ `map-frame.js`) in a frame, driven by messages from `frameMap()` (plain data only; pins re-sent if the frame reloads). If it still fails, the Map shows the reason under the key (`MAPKIT_WHY`). For the first App Store release the owner chose the street map in the app: `APPLE_MAPS_IN_APP = false` in app.js (Apple answered 401 for the key; `scripts/apple-maps-token.mjs` prints Apple's answer in both GitHub jobs). the preview sets it to `null` because artifacts
can't load outside images, so pins show on a plain grid there. Places or pictures reported by 3
people are hidden by the server (`onReport`). Unconfirmed OpenStreetMap parks/courts (gray pins, "Not confirmed yet") are
off at the owner's request: `SHOW_UNCONFIRMED = false` in app.js (the Add a court or field button and link stay).
Add a court or field: typing the address shows suggestions (`addressSuggest`, Photon from `ADDRESS_SEARCH` in config.js; the preview uses sample addresses); picking one fills the address (and empty name) and drops the pin, which a tap on the map moves.
Typing no longer zooms iPhones in: the viewport has `maximum-scale=1`.
Launch courts: `functions/launch.js` (`LAUNCH_PLACES`, run once per `LAUNCH_VERSION` by the 15-minute job) adds named
courts for a launch city (Dallas first: Reverchon, Kiest, Tietze, Fretz, Gussie Field, Trinity View) as `places/{id}` with
`addedBy: 'nextmatch'`, placing each at its OpenStreetMap spot (matched by park name; missing ones retry). The preview
has the same Dallas courts plus Dallas players, teams, games and posts (switch your city to Dallas).

## Profile pictures and cover photos

Profile pictures are small JPEGs (256 px, under 40 KB) saved as `photo` on the user's document so they
show in every avatar. Cover photos are bigger, so they live in `covers/{uid}` and load only when a
profile opens. Both are shrunk on the phone (`decodeImage`/`encodeImage` in app.js), shown right away,
and saved in the background. Court and field pictures upload the same way (`startPhotoUpload`).

## Messages

Instagram-style inbox (`messages()`), and each chat is its own page (`chatPage()`, tab `chat`). Chat kinds:
one-to-one `conversations`, team chat `teams/{id}/messages`, tournament/season group chat
`leagues/{id}/messages` (members = `staff` + `players`, which the server keeps in sync), and chats
between a player and a team `teamInbox/{teamId}_{uid}` (the captain answers as the team; switch with
the name ▾ menu). Pin / mute / delete are `pinnedChats`, `mutedChats`, `hiddenChats` on the user's
document; green dots use `lastActive` (updated every minute while the app is open).

## Account types, plans and invites

Players ($11.99/month, first week free for new subscribers), scouts ($19.99/month) and viewers (free) pick their type at sign-up (`role` on the
user). The paywall is off until the owner sets `config/app` `{ paywall: true }` in Firestore (after the version with plans is
approved); then playing needs an active player plan and messaging a player or scout plan (`canPlay`/`canMessage` in
firestore.rules and app.js). `paidUntil` is only set by the server or the owner. Plans are App Store subscriptions
(`@capgo/native-purchases` in the app: `subscribe`, `restorePurchases`, `redeemCode`, `manageSub`, `iapStart` in app.js;
product ids in `PRODUCT`, keep in step with `PRODUCTS` in `functions/iap.js` and `PLANS` in `mobile/scripts/asc-subs.py`).
The app gets an account id from `iapToken`, buys, and sends Apple's signed purchase to `iapVerify`; Apple's renewal/refund
messages go to `appStoreNotify` (URL set by the "Set up plans and codes" workflow). Both are checked against Apple's root
certificate (`verifyJWS`), mapped in `iap/{originalTransactionId}` and `iapAccounts/{token}`, and become `payments/iap_{txId}`
documents (`onPayment` extends `paidUntil`); the user gets `paidPlan`, `paidSource: 'appstore'` and the plan's role.
Launch offer: the first 150 player/scout accounts get 30 days (`grantLaunchFree`, counter `config/launchFree`, given at
sign-up and backfilled oldest-first by the 15-minute job, both only while the paywall is on). Organizer plan ($5.99/month,
3 months free through Apple one-time offer codes made by the workflow's `codes` option, not listed in the app): `organizerCheck`
(monthly) counts games they host or run in their leagues that reached `final`; under 8 → `orgShort` warning, twice in a row →
`orgUntil` (30 days), after which the organizer plan stops extending `paidUntil`. Owner steps: `mobile/APP-STORE.md`, "Plans".
The plans screen shows an Organizer card (`orgCard`): "Apply to be an organizer" sets `organizerApply` (request time) on the user; the owner sees
them in Settings → Organizer requests (`orgRequests`, admins only) and messages each one a code. "I have an organizer code" opens Apple's redeem sheet.
Free forever (owner's gift list, no codes: Apple codes max out at 1 year): Settings → Free forever (`compAdmin`, admins only) calls
`compGrant`/`compList`; emails live in `comp/list` (no client access); `applyComp` sets `comp: true`, `paidUntil` 2100-01-01,
`paidSource: 'comp'` (now, or at sign-up via `compOnSignUp`); removal ends it. Comp accounts skip the launch count, the organizer check and refunds.
`payments/{id}` documents ({ uid, days | until, source }) can also be added by the owner in the console. Invite codes live
in `inviteCodes/{code}`; a sign-up with a code counts for the inviter only once they start a paid plan
(their first payment), and 10 paid sign-ups give the inviter 6 months free.

## Speed, offline and swiping

- `render()` redraws a page from scratch only when the tab changes; otherwise `morph()` updates just what
  changed (no image reloads or screen jumps). Give list items `data-k` keys; `data-keep` protects the map.
- Firestore keeps a copy on the phone (`persistentLocalCache`), and `firebase-messaging-sw.js` also saves the
  app's files, so the app opens offline and queued scores and messages send later.
- The feed draws 12 posts at a time (`data-more` + `watchMore`). Loading spots show gray shapes (`.loading`).
- On phones, any page that isn't Today, Play, Feed, Map or Profile closes with a left-to-right swipe (the
  "Swipes" block in app.js). The scoreboard, camera and editor are excluded.
  While you swipe, the page you're going back to shows underneath: `go()` keeps a copy of the main page you
  left (`SNAP.back`) and of Messages (`SNAP.messages`); `buildPage()` draws one if there's no copy.

## Live scores, check-ins, weekly awards, weather

- Scoreboard for a real game writes `live {h,a,by,at}` on the game (every 2 seconds at most, only on change).
- "I'm here" check-ins: `places/{id}/here/{uid}`, shown for 3 hours (Today "At the courts now", place page).
- Server keeps `games`, `streak`, `bestStreak`, `weekKey/weekRp`, `lastWeekKey/lastWeekRp` on players when a
  game is final; these give Player of the week (Today) and badges (profiles).
- Points by sport: `sp.b` / `sp.f` (basketball / flag football: { rp, w, l }) and `ssp` (this season, with `key`).
  Kept by `awardResult`; `backfillSportStats` (run by the 15-minute job, once, flag in `config/migrations`)
  rebuilt them from past games. Play → Rankings opens on all-time and can filter by sport.
- Court check-in by location (Settings → Court check-in: Automatic / Ask me / Off, saved on the phone as
  `nm_autoHere`, default Off): `courtCheck()` runs while the app is open (every 4 minutes and when it comes
  back on screen), checks in within 120 m of a court and out past 350 m. It never asks for location by itself.
- Suggested players (`suggestedPlayers()`) on Friends and Find players: people who added you, teammates,
  people you've played, players checked in at courts, and city players who share your sports.
- Rounded "pill" rows (`.pill-row`, styled like the bottom bar) in search, Friends, Find players, tagging and
  rankings. The Today rankings box (`rankChart()`) shows five pills, Play → Rankings ten (`.lb-pills`); both scroll and your own pill sticks in the
  last spot until you scroll to it. Typing @ in a new post suggests names (friends first) and tags the one you tap.
- Player of the week (most points Mon–Sun in a city) gets +250 player points: `awardPlayerOfWeek` in
  functions/lib.js, run by the 15-minute job, paid once per week (record in `potw/{week}`), first week 2026-11-30.
  Sets `potwWins`/`potwLast` on the winner. Today shows the winner plus this week's race (`potwCard`, `potwInfo`).
  The preview doesn't run the weekly job; its sample data already has a last-week winner.
- NextMatch cash-prize tournaments, "coming soon": `PG` in app.js (Proving Ground: Iso Kings 1v1, Half-Court Heist
  3v3, Full-Court Classic 5v5, Gridiron Seven 7v7, each with its own `min` points for free entry; sample 2,500).
  Ladder: Proving Ground → {state} Takeover (`myState()`) → Last One Standing. Shown at the top of Play → Tournaments
  (`pgSection`), on Today (`pgCard`: a silver locked ticket with progress, or your golden ticket(s)), on profiles
  (`ticketsOf`), and a small gold ticket with the event name next to players in rankings (`pgTicket`). "Count me in"
  (not qualified yet) saves the event id in `tournamentInterest`; a claimed spot (below) = golden ticket (`goldTicket`).
  The first time a player qualifies (live or at next open), `pgWatch` plays `pgCelebrate`: a black and gold vault
  with the NM shield logo (`NM_SHIELD`) rattles and opens, screen shake, the golden ticket rises with diamonds (once per phone, `nm_pgUnlocked_{uid}`). The locked ticket's
  "See what you'll unlock" link plays a preview version. No dates or prize amounts until the owner sets them.
- Proving Ground spots: `pgEntries/{eventId}/claims/{uid}` (claim = golden ticket; players claim and give back their
  own). Each event in `PG.events` has city (first events: Dallas, TX), venue, date and `cap` (Iso Kings: 150; 0 = no limit yet). The server
  (`onPgClaim`, limits in `PG_EVENTS` in functions/lib.js, keep in step) removes a claim if the player is short on points
  or the event is full (first come by claim time) and tells them. "Choose your tournament" sheet: `pgChoose()`.
- Team pages use `teamCard()`: the player-card metal colors and titles (`TIERS`) from the team's own `rp` (all points
  earned in team games, kept when players leave), all-time record, win rate, city rank; #1 in city + sport = Best in the City.
- Owner's tournament lists (Settings → Tournament lists, `pgAdmin()`): shown only to accounts listed in `config/app`
  `admins` (emails or user ids, added by the owner in the console). Per event: claimed spots and players who tapped
  "Count me in" (`tournamentInterest`), closest to qualifying first, with Copy list (spreadsheet format).
- Feed "For you" (`rankFeed`/`forYou`): likes, comments (x2), shares (x3), friends/following/tagged/same city, newest
  weighted most, with a daily shuffle. The order holds until swipe-down at the top or ↻ (`refreshFeed`); new posts wait
  behind a "N new posts" button. Posts show like, comment (`comments`, kept by the server: onComment/onCommentDeleted,
  backfilled once by `backfillCommentCounts`) and share (`shares`, +1 per share) counts. Owners can edit caption/topic
  (`editPost`, `editedAt`). Post topics: `POST_TOPICS` = Basketball, Flag football, Lifestyle.
- Share (`sharePost`): default "Share to my profile" makes a post with `shareOf` (+ `sharedUid`), shown with the
  original inside (`sharedCard`/`sharedOf`); "Share outside NextMatch" sends the `/#post/{id}` link. Both add 1 to
  the original's `shares`; the server tells the original poster (onPostCreated). Refresh moves the posts that were
  at the top down (`feedSeen`). Tapping the comment box scrolls to the top of the comments (`.cm-page.typing`).
- Notifications (`openNotifs`): pills; friend requests in `.nf-rqbox` (3 visible, scrolls inside itself); the rest
  grouped Today / Yesterday / Last 7 days / Last 30 days / Earlier (`nfGroup`).
- Messages chat list (`.chat-list`): each chat and team/tournament chat is a pill, also in search results.
- Start-up: `applyLook` saves the finished look as `nm-look-cache`; a small script in index.html paints it before
  app.js loads, so the winter look never flashes first. The preview build copies that script.
- Themes: Retro Handheld was removed at the owner's request; a saved look that no longer exists falls back to Winter.
- Game ball: "Do you have a game ball?" when posting/challenging (required) and when accepting (`acceptChallenge`).
  Saved as `balls` (uids) on the game; `ballLine` on the game page shows who brings one, warns when no one does,
  and lets players toggle (`toggleBall`).
- Feed tabs are For you and ▶ Reels (no Friends tab; friends' posts rank high in For you). On phones, feed posts run
  edge to edge (`.feed-col`). On the Feed only, a right-to-left swipe from anywhere slides Reels in (swipe back closes
  it); on every other main page the right-edge swipe opens Messages.
- Pages opened from Settings get "‹ Settings" (`.sheet-backbtn`; full-page ones reuse their own ‹) and a left-to-right swipe back to Settings (`backToSettings`, `data-fs` on the sheet).
- Sheets lock the page behind them (`lockPage`/`unlockPage`) and follow the keyboard (`--vvh`/`--vvt`), so iPhone
  keyboards don't scroll the feed.
- Weather on upcoming games comes from Open-Meteo (`WEATHER` in config.js; the preview uses sample weather), kept on the phone (`nm_wx`).
- Opening: `enterApp` keeps the opening screen (and the iPhone launch screen: SplashScreen `launchAutoHide: false`, hidden by
  `appReady()`) up until Today's data is in (`waitForToday`, at most 3 s), so Today appears finished. index.html hides the launch screen after 8 s regardless.
- Feed pictures: `preloadPosts` loads post media as soon as posts arrive; each picture's shape is kept in `nm_ar` (`MEDIA_AR`/`mediaSize`)
  so its space is reserved (`.media.sized`). Swiping back from a chat draws Messages fresh with its bars (`snap.bars` in `swipeLayer`).
- Brackets (tournaments, season playoffs): fill in from confirmed league games between the two teams played since `bracketAt`
  (`bracketAuto`/`meetings`); the organizer can also type a score (`bracketScore`, saved as `sa`/`sb` + `w` on the bracket entry) or tap Won?.
  Seasons: organizer makes a round-robin `schedule` ({w, a, b}; `makeSchedule`, captains tap Set up) and starts playoffs from the standings (`playoffSheet`).
  Bracket scores typed by the organizer move teams on but don't give player points (those come from confirmed games).
- "Set your own rules" basketball mode (`bown`, any size): scoring 1s & 2s or 2s & 3s, play to 11/15/21 or none, time limit
  none/5–30 min or any 1–90 (`OWN` in postGame, saved as `custom {inc, to, min}`, built by `customMode`; `modeFull(g)` gives a
  game's mode with it). Rules check it (`ownRules` in firestore.rules); weekly games copy it. Not offered in practice scoreboard.
- More alerts (`functions/alerts.js`): new open game in your city (city players of that sport, the host's friends, the
  team, rec center fans), games that need players (1–3 h before), friend joined a game, game full / changed / canceled
  (`gameDeleted`), next weekly game is up (`onSeriesPosted` via `postSeriesGames`), the day before: no ball / rain or heat
  (Open-Meteo), organizer: enter the score, tournament last call, new court in your city, crowd at a starred court
  (`favPlaces`, ★ on court pages, `checkIn`), like milestones, bracket/schedule out, daily city rank moves (`cityRank`),
  close to a title (`tierNear`) or golden ticket (`pgNear`), Friday Player of the week race, Saturday nudge, Monday recap
  (flags in `config/alerts`). `lib.notify` follows Settings → Notifications (`notif.{games,friends,courts,ranks,teams,feed,
  quiet}` on the user, `openNotifSettings`; `ALERT_GROUP` in lib.js), quiet hours 11:30 PM–6:30 AM Texas except `URGENT` types,
  and at most 3 "near you" alerts a day (`alertDay`). The bell always gets it; only the push is held back.
- Voice scoring on the live scoreboard (🎙 Voice, points modes): "2 for Brennon", "three for home", "and one Marcus", "undo".
  `parseCall` matches numbers and roster names (close spellings count), asks "Who scored?" when only a team is named (a new call with points
  replaces that question), "start/stop the clock" works, and `say()` reads
  the score back. iPhone app: our own `NMVoice` plugin in `App/WidgetPlugin.swift` (mic stays open all game: on-device recognition, restarts itself every 2 s if iPhone stops it, screen kept on; one "heard" event per phrase after a 0.9 s pause, speaks with
  AVSpeechSynthesizer and stops listening while talking; `NSSpeechRecognitionUsageDescription`); browsers: Web Speech.
- Starting early and "Now": a game can be scored (report, organizer score, live score) from an hour before its time (`canScore`
  in app.js, `when <= request.time + 60m` in firestore.rules), so a game started early leaves Today's "Next up" once reported.
  Post a game / challenge has "⚡ Now" on Today's time row (`nowPick`: the game's time is the moment it's posted).
- Rematch button on finished games; share button on every game (link `/#game/{id}`).

## Organizer tools

- Organizer dashboard (`orgDash`, from the ＋ menu): games organized this month toward `ORG_GAMES` (hosted games + games in
  leagues they organize, once final), waiting on you (league entries, scores to enter, no game ball), coming up, weekly games,
  tournaments/seasons, rec center pages. Data: `S.hosted` (games with hostUid = me), `S.mySeries`, `S.myCenters`.
- Organizer-run games: Post a game → Play as "I'm organizing, not playing" (`organized: true`, nobody on either side at first).
  The organizer enters the final score (`orgScore`: status `confirmed`, `report.side: 'host'`), which counts without a confirm.
- Weekly games: Post a game → Repeat "Every week" saves `series/{id}` (day/hour/minute in Texas time, `firstWhen`) and posts the
  first game with `seriesId`; `postSeriesGames` in `functions/organizer.js` (15-minute job) posts each next one once it's under a
  week away (game id `{seriesId}_{yyyymmdd}`, `lastWhen` on the series). Pause / stop from the dashboard (`seriesMenu`).
- Rec center pages: `centers/{id}` (name, city, about, logo JPEG, venue, placeId, `ownerUid`, `staff` up to 10). Staff post games
  as the center (`centerId`/`centerName` on games and series); followers are `centers/{id}/fans/{uid}`, counted by the server
  (`onCenterFan`); the ✓ Official badge is set by admins only (`centerOfficial` callable, button on the page). A court's page links
  the rec center that uses it (`placeCenter`). Page: `openCenter`; edit: `editCenter`; staff: `centerStaff`.

## Open runs and leagues (organizer posts with cost and where to pay)

- Open runs / open gyms: `runs/{id}` (kind run|gym, sport, title, when, endsAt, venue, address, placeId, city, `fee` (0 = free),
  `pay {how, to}` (door, cashapp, venmo, paypal, zelle, applecash, other), cap, note, `going` (uids; players add/remove only
  themselves, a full cap takes no one)). App: `postRun` (form), `openRun`/`drawRunPage` (page; `payLink` opens the organizer's
  payment app), `runRow`/`runsSection` (top of Play → Games, court pages, organizer dashboard, ＋ menu), link `/#run/{id}`.
  Server (`functions/alerts.js`): `onRunCreated` (friends, center fans, city players of the sport), `onRunUpdated` (time, place
  or price changed), `onRunDeleted`, `runReminders` (1–3 h before, flag `remindAlert`). NextMatch never handles the money.
- Leagues: the Play tab says "Leagues" (type is still `season` in the data). Adult leagues and tournaments can have
  `entryFee`, `prize`, `maxTeams` and `info` (the flyer: ages, days, from/to, venue/address, games, playoffs, roster, agents,
  agentFee, contact, `pay`, `rules` {score, to, min, halves, refs, timeouts, fouls, ot, subs, text}, `spotsAt`).
  Form: `detailsFormHTML`/`wireDetails` (in `createLeague` and `editLeagueDetails`); page card: `leagueInfoHTML`.
  Free agents: `leagues/{id}/agents/{uid}` (`joinAgent`; organizer/staff see the list; server tells the organizer).
  "Tell players there are spots open" sets `info.spotsAt` (rules: once every 3 days) → `onLeagueUpdated` alerts the city.
  New adult leagues alert city players (`lib.onLeagueCreated`, `leagueLine`); last call 2 days before also covers leagues.
  Rules note: league checks are split into separate `allow update` rules (details, spots-open) to stay under Firestore's
  1000-step limit per check, and the rules map is read with `.get('rules', {})`.

## Apple Wallet

`functions/wallet.js`: the player card (store card pass wearing the app card's metal: strip picture `functions/wallet/card-{metal}.png`
for each title plus Best in the City/World with diamonds, drawn from the `.m-*` colors; pass colors in `METAL`, title from `metalOf`; title, points, record, city rank, next game with its court for the
lock screen, QR to the profile) and golden tickets (event ticket per claimed Proving Ground spot). `walletLink` (callable)
gives a 10-minute signed link to `wallet/get`; `wallet` (HTTP) is also Apple's pass web service (`/v1/devices/...`,
`/v1/passes/...`, registrations in `walletReg`, change times in `walletPass`). `wallet.touch(uids)` pushes an update
(APNs with the pass certificate) when players join/leave a game or a game goes final. Signing: node-forge PKCS #7 with
Apple's WWDR G4 (downloaded at run time); pictures in `functions/wallet/`. The certificate lives in `private/wallet`
(no client access), made by the **Set up Apple Wallet** workflow (`mobile/scripts/asc-wallet.py`). App: `walletBtn`,
`addToWallet` (opens the link in Safari inside the iPhone app); the preview shows a picture instead (`walletPreview`).

## iPhone widgets

`mobile/ios/App/NextMatchWidget/` (WidgetKit extension `com.nextmatch.sports.widget`, added with the xcodeproj gem):
"Next game" (home small/medium, lock screen rectangular/inline/circular, countdown) and "Open games" (home small/medium).
Data: `functions/widget.js` (`widget?t=KEY` HTTP, `widgetToken` callable, keys in `widgetTokens/{uid}`). The app's
`widgetSync()` (called from `render()`, native only) sends the key and current data to the native `NMWidget` plugin
(`App/WidgetPlugin.swift`, registered by `MainViewController`), which saves them in the shared keychain group
(`Shared/WidgetStore.swift`, `keychain-access-groups` in both .entitlements, `NMKeychainGroup`/`NMWidgetURL` in both
Info.plists) and redraws widgets. Taps open `nextmatch://game/ID` → `appUrlOpen` → `routeTo`. The cloud build signs the
widget with its own profile (`asc-sign.py` makes the bundle ID and profile; ios.yml maps both in ExportOptions).

## iPhone app (App Store)

`mobile/` packages `public/` as an iPhone app with Capacitor 9 (Swift Package Manager, Node 24 for the CLI:
`cd mobile && npx -p node@24 cap sync ios`). Bundle ID `com.nextmatch.sports`, iPhone only, portrait.
`.github/workflows/ios.yml` builds it on a cloud Mac: a test build on every push that touches `mobile/` or `public/`,
and a signed TestFlight upload on **Run workflow** (secrets listed in the file; owner steps in `mobile/APP-STORE.md`). The App Store page (text from `mobile/APP-STORE.md`, screenshots, build, review sign-in, manual release; never submits) is filled in by **Fill in App Store page** (`.github/workflows/appstore-page.yml`, `mobile/scripts/asc-listing.py`, secrets REVIEW_EMAIL/REVIEW_PASSWORD/CONTACT_NAME/CONTACT_PHONE/CONTACT_EMAIL); App Privacy is done by hand. After upload, `asc-sign.py testers` waits for Apple's processing and adds the build to every internal TestFlight group. Signing: `mobile/scripts/asc-sign.py` makes a distribution certificate + App Store profile through the App Store Connect API each run and removes them after upload (Xcode automatic signing needs a registered device, so it is not used).
In app.js, `NATIVE` is true inside the app: location/vibration go through native plugins (`cap()`), Google/Apple
sign-in use the native sheets + `signInWithCredential`, push uses `FirebaseMessaging` tokens saved in
`users/{uid}/tokens` like web tokens (server `pushTo` adds `data.link` for taps), shared links use `SITE` (the live
site, not capacitor://localhost), and plans are bought with Apple in-app purchase (the website links to the App Store instead).
Directions open Apple Maps on Apple devices and Google Maps elsewhere (Settings → Maps app, `nm_mapsApp`).
Privacy policy and terms: `public/privacy.html`, `public/terms.html` (linked from sign-in and Settings).
App Store screenshots (1320×2868) are in `marketing/app-store/`.

## Checks before saving to GitHub

- `node --check public/app.js`
- Each App Store update needs a higher `MARKETING_VERSION` in `mobile/ios/App/App.xcodeproj/project.pbxproj` (now 1.1); Fill in App Store page makes that version in App Store Connect if none is open.
- `npm test` runs 420 security-rule checks and 142 server-code checks (needs Java and
  `npm install` in the root and in `functions/`). GitHub Actions runs the same on every push.
- Pushing to `main` publishes the live site once the owner has finished the README's
  "Automatic publishing" setup. Server code is published by hand: `firebase deploy --only functions`.

Write to the owner in plain language: no jargon, short steps, and say what they will see.
