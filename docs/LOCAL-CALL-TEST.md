# Local browser call test

Run `npm ci` and `npx playwright install chromium`, then start `npm run dev` in a separate terminal with no external calling service configured. Run `npm run test:call-browser` in another terminal. The preview must be available on port 3300. If using an existing compatible Chromium installation, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path.

The browser test uses generated camera and microphone input and a local staff fixture. It opens the kiosk and answering page, starts a call, answers, checks remote tracks and rendered video on both pages, and hangs up. It does not send push notifications or exercise a live backend.

## December 25, 2026 result

The two-page test passed on Windows with Chromium. Both pages reached the connected view, received audio and video tracks, rendered incoming video, and returned to their end/ready views after hangup. The test does not establish audible sound quality, real device compatibility, notification delivery, or live service readiness.

The preview server also needed Windows file URL conversion, which is included in this change.

The next acceptance test is a real Android-to-iPhone call once the live calling service is available.
