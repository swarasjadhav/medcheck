# Home screen widget

The widget shows the claim of the day (one claim, its rating, and a "Summarized by AI" label when it has one) and a Search claims button. Tapping the claim opens it in the app. Tapping Search claims opens Fact Check.

It reads `/api/claim-of-the-day` from the website. That page uses no AI and costs nothing beyond normal Vercel hosting. The same claim shows all day (UTC), and the widget refreshes about every 6 hours.

## What it needs before anyone can use it

1. The branch merged and deployed to production, so `https://medcheck-steel.vercel.app/api/claim-of-the-day` works. Until then the widget shows "Open MedCheck to see today's claim".
2. `npm install` and `npm run app:sync` (this adds the `@capacitor/app` plugin, which opens the app on the right screen from a widget tap).
3. New store builds for both apps, with the version and build number raised.

If the website ever moves, change the address in two places: `widget_api_url` in `android/app/src/main/res/values/strings.xml` and `apiURL` in `ios/MedCheckWidget/MedCheckWidget.swift`.

## Android (done in code)

Everything is already in the `android/` project: `ClaimWidget.java`, its layout in `res/layout/claim_widget.xml`, and the receiver and `medcheck://` link in `AndroidManifest.xml`. Build in Android Studio as usual. To try it, long-press the home screen, tap Widgets, and drag MedCheck out.

## iPhone (one setup step in Xcode)

Apple widgets live in a separate target, which has to be added in Xcode on a Mac:

1. `npm run app:ios` to open the project.
2. File > New > Target > Widget Extension. Name it `MedCheckWidget`. Untick "Include Live Activity" and "Include Configuration App Intent". When asked, tap Activate.
3. Xcode makes a `MedCheckWidget` folder with sample files. Delete its sample `.swift` files and drag in `ios/MedCheckWidget/MedCheckWidget.swift` from this repo (tick the MedCheckWidget target only).
4. Set the widget target's deployment target to iOS 15.0 or newer, and pick the same signing team as the app.
5. Build and run the app on a phone, then long-press the home screen, tap Edit > Add Widget, and pick MedCheck.

The `medcheck://` link the widget uses is already registered in `ios/App/App/Info.plist`. App Store review sees the widget as part of the app, so it goes out with the next app update.

## Accessibility

Text sizes follow the phone's text size setting on both systems (sp on Android, text styles on iPhone). Text is cream or mint on dark emerald, both above 7:1 contrast. The Search button is at least 44 points tall. Screen readers read the widget as one item: the heading, the claim and its rating.

## What a widget can't do

Neither iPhone nor Android lets a widget hold a typing box, so Search claims opens the app's Fact Check screen instead of searching inside the widget.

## What hasn't been tested

The widget code was written without Xcode or the Android SDK. The Android Java was checked for syntax only. Neither widget has run on a phone or simulator yet, so try both before the store builds. The `claim-of-the-day` endpoint and the link handling have automated tests (`tests/widget.test.ts`).
