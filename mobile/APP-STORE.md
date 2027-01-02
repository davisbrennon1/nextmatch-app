# Putting NextMatch on the App Store (no Mac needed)

GitHub builds the iPhone app on a Mac in the cloud. You do the account steps below once, in your web
browser. They take about 30–45 minutes. After that, a new version is one button: **Actions → iPhone app → Run workflow**.

Values you'll use more than once:

| What | Value |
| --- | --- |
| Bundle ID | `com.nextmatch.sports` |
| App name | NextMatch Sports |
| Privacy Policy | https://nextmatch-9a6eb.web.app/privacy.html |
| Terms of Use | https://nextmatch-9a6eb.web.app/terms.html |
| Support / marketing site | https://nextmatch-9a6eb.web.app |

---

## 1. Register the app's ID (developer.apple.com, 3 minutes)

1. Go to **developer.apple.com/account**, then open **Certificates, IDs & Profiles** → **Identifiers** and tap **+**.
2. Choose **App IDs** → **Continue** → **App** → **Continue**.
3. Description: `NextMatch`. Bundle ID: **Explicit**, `com.nextmatch.sports`.
4. In the list below, tick **Push Notifications** and **Sign In with Apple**.
5. Tap **Continue** → **Register**.

While you're on that site, open **Membership details** (on the account page) and copy your **Team ID**
(10 letters and numbers). You'll need it in step 6.

## 2. Create the app in App Store Connect (3 minutes)

1. Go to **appstoreconnect.apple.com** → **Apps** → **+** → **New App**.
2. Platform **iOS**, Name **NextMatch Sports**, Language **English (U.S.)**, Bundle ID **com.nextmatch.sports**,
   SKU `nextmatch-ios`, User Access **Full Access** → **Create**.
   If the name is taken, try `NextMatch: Pickup Sports`.

## 3. Make a key so GitHub can upload builds (5 minutes)

1. In App Store Connect open **Users and Access** → **Integrations** → **App Store Connect API**.
   The first time, tap **Request Access** and accept.
2. Under **Team Keys**, tap **+** (Generate API Key). Name: `GitHub`. Access: **Admin**. Then tap **Generate**.
3. Copy the **Issuer ID** (at the top) and the key's **Key ID**.
4. Tap **Download** next to the key. You get a file named `AuthKey_XXXXXXXXXX.p8`.
   **Apple lets you download it only once.** Keep it safe and never post it anywhere public.

## 4. Add the iPhone app to Firebase (5 minutes)

1. Go to **console.firebase.google.com** → your NextMatch project → the gear icon → **Project settings**.
2. Under **Your apps**, tap **Add app** → the **iOS** (Apple) icon.
3. Apple bundle ID: `com.nextmatch.sports`. Nickname: `NextMatch iPhone`. Tap **Register app**.
4. Tap **Download GoogleService-Info.plist**. Skip the remaining steps (tap Next until Continue to console).
5. Open **Authentication** → **Sign-in method**. Make sure **Google** and **Apple** are both turned on.
   Apple only needs the switch turned on for the iPhone app; you can leave the other Apple fields empty.

## 5. Turn on iPhone notifications (5 minutes)

1. On **developer.apple.com/account** → **Keys** → **+**.
2. Name: `NextMatch push`. Tick **Apple Push Notifications service (APNs)**. Tap **Configure** if it asks,
   choose **Sandbox & Production**, then **Continue** → **Register** → **Download**. Note this key's **Key ID**.
3. In Firebase **Project settings** → **Cloud Messaging** → **Apple app configuration** → **APNs Authentication Key**
   → **Upload**. Choose the file you just downloaded, then type its Key ID and your Team ID.

## 6. Give GitHub the keys (5 minutes)

On **github.com** open the `nextmatch-app` repository → **Settings** → **Secrets and variables** → **Actions** →
**New repository secret**. Add these five, one at a time (Name exactly as written):

| Name | What to paste |
| --- | --- |
| `APPLE_TEAM_ID` | your Team ID (step 1) |
| `APPSTORE_KEY_ID` | the Key ID from step 3 |
| `APPSTORE_ISSUER_ID` | the Issuer ID from step 3 |
| `APPSTORE_API_KEY` | everything inside the `AuthKey_….p8` file from step 3, including the BEGIN and END lines |
| `GOOGLE_SERVICE_INFO_PLIST` | everything inside `GoogleService-Info.plist` from step 4 |

To see what's inside a file: on Windows, right-click it → **Open with** → **Notepad**, then select all and copy.
On a phone, open it in the Files app and use Share → Copy.

## 7. Build the app (one button, about 20 minutes)

1. On GitHub open **Actions** → **iPhone app** (left side) → **Run workflow** → **Run workflow**.
2. Wait for the green check mark. If it turns red, tell Claude and paste what the red step says.
3. About 10–30 minutes later the build shows up in App Store Connect → your app → **TestFlight**.

## 8. Try it on your iPhone (TestFlight)

1. In App Store Connect → **TestFlight** → **Internal Testing** → **+** to make a group (e.g. `Team`) and add yourself.
2. Install **TestFlight** from the App Store on your iPhone and open the invite email. Tap **Install**.
3. Check sign-in (Google, Apple, email), notifications, I'm here at a court, posting a photo, and Directions.

## 9. Fill in the App Store page, then submit

**The quick way (a button does most of it):**
1. Make a test account in the app (email + password, e.g. a spare email) and set it up as a Dallas player.
2. In GitHub → Settings → Secrets and variables → Actions, add five secrets: `REVIEW_EMAIL` and `REVIEW_PASSWORD`
   (the test account), `CONTACT_NAME` (first and last name), `CONTACT_PHONE` (e.g. +1 214 555 0123), `CONTACT_EMAIL`.
3. Actions → **Fill in App Store page** → **Run workflow**. It fills in categories, price (free, U.S.), subtitle, links,
   description, keywords, screenshots, the newest build, App Review sign-in and notes, and sets **Manually release**.
   It never submits. Run it again after any change. If something needs attention, the run says what.
4. By hand, once: **App Privacy** (below). Then, when everything's fixed: **Add for Review** → **Submit to App Review**,
   and after approval, **Release This Version**.

**Or by hand:**

In App Store Connect → your app:

**App Information**
- Category: **Sports**. Secondary: **Social Networking**.
- Content rights: the app shows content made by its users (pick "Yes, it has rights or permission").
- Age rating: answer the questions honestly. Turn on **User-Generated Content** and **Messaging and Chat**.
  NextMatch says it's for adults 18+.

**App Privacy** (Privacy Policy URL above). Data collected, all **linked to the user**, **not used for tracking**:
- Contact Info: **Email Address**, **Name** (purpose: App Functionality)
- User Content: **Photos or Videos**, **Emails or Text Messages**, **Other User Content** (App Functionality)
- Identifiers: **User ID** (App Functionality)
- Usage Data: **Product Interaction** (App Functionality; the "last active" dot)

Location is used on the phone to find your city and the court you're at. Only the court's name is saved,
so it isn't "collected" in Apple's sense.

**Version 1.0 page**
- Screenshots (6.9-inch display): the six pictures in `marketing/app-store/`, in order.
- Promotional Text, Description, Keywords, Support URL: copy from below.
- **App Review Information**: make a test account in the app first (email + password, e.g. a spare email),
  set it up as a Dallas player, and enter its email and password here. Notes: copy from below.
- Then tap **Add for Review** → **Submit to App Review**. Apple usually answers in 1–3 days.

---

## Listing text (copy and paste)

**Subtitle** (30 max)

```
Pickup hoops & flag football
```

**Promotional Text** (170 max)

```
Dallas is live! Find pickup basketball and flag football games near you, keep score, and climb your city's leaderboard. First month free for the first 150 players.
```

**Keywords** (100 max)

```
pickup,basketball,flag football,hoops,court,scoreboard,rankings,league,1v1,3v3,5v5,7v7,Texas,Dallas
```

**What's New** (this update; change it for each new version)

```
• Voice scoring: turn on 🎙 Voice on the live scoreboard and call it out, like "2 for Jordan" or "three for home". It keeps listening all game.
• Start a game now: tap ⚡ Now when you post a game or send a challenge.
• Started early? You can send in the final score up to an hour before the game's time.
• The winter look is back as the default, with every app theme in Settings.
• Add your player card to Apple Wallet. It takes on your title's metal.
• Bug fixes and a steadier microphone.
```

**Description**

```
NextMatch is pickup basketball and flag football for Texas. Find a run tonight, keep the score, and climb your city.

FIND A GAME
• Pickup games near you: 1v1 to 5v5 basketball, and flag football
• Courts and fields on the map, with directions in Apple Maps
• See who's checked in at the courts right now
• Weather for every upcoming game

RUN THE SCOREBOARD
• Live scores with quarters and a game clock
• Track who scored every point
• Both sides confirm the final, so results are fair

CLIMB YOUR CITY
• Earn player points for every win
• City rankings for basketball and flag football, all-time and this season
• Titles from Rookie to Legend, streaks, badges and Player of the Week

YOUR CREW
• Teams with their own record, rank and team chat
• Tournaments and seasons with group chats
• Messages, friends and a feed for highlights, reels and challenges

SAFE AND FAIR
• Report or block any player or post
• Posts reported by several people are hidden automatically
• Delete your account any time in Settings

PLANS
• Player: $11.99 a month, first week free for new subscribers
• Scout: $19.99 a month
• The first 150 players and scouts get their first month free
• Viewers are free: watch games, rankings and highlights
Plans renew every month through your Apple Account unless canceled at least 24 hours before the end of the month. Manage or cancel anytime in your Apple Account settings.

For adults 18+. Points have no cash value.
Terms of Use: https://nextmatch-9a6eb.web.app/terms.html
Privacy Policy: https://nextmatch-9a6eb.web.app/privacy.html
```

**Notes for App Review**

```
NextMatch is a social app for organizing pickup basketball and flag football games. Sign in with the test account above; it is set up as a player in Dallas, TX.

Things to try: Play tab → Games (join or post a game), the scoreboard on a game, Map (courts), Feed, Messages.

User-generated content: every post, player and game has a ⋯ menu with Report and Block. Content reported by 3 people is hidden automatically and reviewed by us. Account deletion: Settings → Delete account.

Location is only used while the app is open, when the player taps "Use my location" or "I'm here", or turns on Court check-in in Settings (off by default). Plans (auto-renewing subscriptions): Settings → Account type → Plans, or any locked action, shows the Player plan ($11.99/month, 1 week free for new subscribers) and the Scout plan ($19.99/month), with Restore purchases, Redeem a code, Terms of Use and Privacy Policy. The Organizer plan ($5.99/month) is only given to organizers as one-time offer codes (Redeem a code). The test account may already have free time from our launch offer; the plans screen still lets you subscribe in the sandbox. Tournaments shown as "coming soon" have no prizes yet; Apple is not a sponsor of any NextMatch contest.
```

## Plans (App Store subscriptions)

Players pay **$11.99 a month** (first week free for new subscribers), scouts **$19.99 a month**, viewers are free.
The first **150** players and scouts get their **first month free** (automatic, once the paywall is on).
Organizers get the **Organizer plan**: 3 months free with a code, then **$5.99 a month** (half price) for as long as
they run **8 games a month**. One short month: a warning. Two in a row: they're asked to switch to the player plan,
and 30 days later the organizer price stops unlocking playing.

One time, in this order:
1. **App Store Connect → Business:** accept the **Paid Apps** agreement, add your **bank account** and fill in the
   **tax forms**. Apple can't sell plans until all three say *Active* (can take a day).
2. **GitHub → Actions → Set up plans and codes → Run workflow** (What to do: `setup`). It makes the 3 plans with their
   prices, the free week, the picture for Apple's reviewer, and tells Apple where to send renewals.
3. Publish the new server code (the zip I send), then a new TestFlight build, and test buying with a
   **Sandbox account** (App Store Connect → Users and Access → Sandbox → add a tester with an email you don't use for Apple).
4. Make version **1.1**, run **Fill in App Store page**, and on the version page under **In-App Purchases and
   Subscriptions** tick **Player**, **Scout** and **Organizer**. Then **Add for Review**.
5. When Apple approves it and it's released: Firebase console → Firestore → `config` → `app` → set `paywall` to
   `true` (boolean). From then on playing needs a plan, and the first 150 get their free month.

**Organizer codes:** Actions → **Set up plans and codes** → Run workflow → What to do: `codes`, How many: e.g. `25`.
When it's done, open the run and download **organizer-codes** (a spreadsheet with one code and a tap-to-redeem link
per row, good for 6 months). Give one to each organizer; they tap the link, or in the app Plans → **Redeem a code**.

## Apple Maps on the Map tab (optional)

Without this, the Map tab uses the free OpenStreetMap street map everywhere. With it, iPhones show Apple Maps.

1. developer.apple.com/account → **Certificates, IDs & Profiles** → **Identifiers** → blue **+** → **Maps IDs** → Continue.
   Description `NextMatch Maps`, Identifier `maps.com.nextmatch.sports` → Continue → Register.
2. **Keys** → blue **+**. Key Name `NextMatch Maps`. Tick **MapKit JS** → **Configure** → pick `maps.com.nextmatch.sports` → Save.
   Continue → Register → **Download** (the AuthKey_XXXX.p8 file; you can only download it once). Write down the **Key ID**.
3. GitHub → the repository → Settings → Secrets and variables → Actions → **New repository secret**:
   - `MAPKIT_KEY_ID` = the Key ID
   - `MAPKIT_KEY` = open the .p8 file in Notepad and paste all of its text
4. The next site update and the next iPhone build use Apple Maps. Nothing else to do.


## Apple Wallet (player cards and golden tickets)

Players tap **Add to Apple Wallet** under their player card on Today (and under a golden ticket once they claim a
spot). The card shows their name, title, points, record, city rank and next game, and updates by itself after games.

One-time setup (and again about once a year, when Apple's certificate ends):
1. GitHub → **Actions** → **Set up Apple Wallet** → **Run workflow** → **Run workflow**.
2. Wait about a minute. A green check means it's done.
3. If it shows a red X saying Apple didn't let it make the Pass Type ID: in developer.apple.com → Certificates,
   Identifiers & Profiles → Identifiers → blue **+** → **Pass Type IDs** → Continue. Description: `NextMatch player card`,
   Identifier: `pass.com.nextmatch.sports` → Continue → Register. Then run the workflow again.
4. If it says it couldn't save in the database: in Google Cloud → IAM, give the Firebase service account the
   **Cloud Datastore User** role, then run it again.
