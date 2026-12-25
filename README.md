# Wings World kiosk

The counter tablet opens `/` and the staff phone opens `/answer.html`. The tablet shows a menu QR code and a Talk to us button. The phone receives an alert, opens the answering screen, and can join a video call.

## Local preview

Use Node 20 or newer.

```
npm ci
npm run dev
```

Open the kiosk at `http://localhost:3300/?key=dev-kiosk` and the answering page at `http://localhost:3300/answer.html`. The local call channel works between browser tabs. It does not send phone notifications.

```
npm test
npx playwright install chromium
npm run test:call-browser
```

The browser test needs the local preview running on port 3300. See `docs/LOCAL-CALL-TEST.md` for details.

## Kiosk content

Edit the menu link, hours, time zone, missed-call number, and ring duration in `public/config.json`. After changing the menu link or missed-call number, run `npm run qr` and commit the updated `public/qr.json`.

## Live service

The app retains the existing Vercel functions and calling-service integration. A live deployment requires the calling service and push delivery to be configured by the authorized project administrator. The kiosk shows a clear unavailable message if it cannot connect. The existing device guides are in `docs/`.

See `NEXT_TASK.md` for the remaining acceptance test.
