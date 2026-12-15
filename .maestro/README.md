# Smoke flows

Short Maestro flows that use the real app against the real local server, to
catch a screen that breaks when the server changes under it (CONSULT-20 was
one: every unit test passed while Consultations showed "route could not be
found").

Each flow opens the development build on Metro, signs in as the seeded fan
(`fan@example.com`, `database/seeders/FanUserSeeder.php`) if signed out, and
checks its screen loads with none of the app's own error messages.

| Flow | Checks |
|---|---|
| 01-tabs | Home, Sparks, Inbox, Credits and Me open; Me leads to Creator Studio |
| 02-search | Search opens |
| 03-shop | The shop loads |
| 04-consultations | Consultations load and the service form opens with its hours |
| 05-my-streams | The creator's streams load and the chat moderation screen opens |
| 06-live-list | The live list opens |

## Running

Needs Maestro (`brew install mobile-dev-inc/tap/maestro`, which brings Java),
Metro, the local server, and a booted iPhone simulator with the development
build installed.

```bash
npm run smoke
```

One flow:

```bash
npm run smoke -- .maestro/flows/04-consultations.yaml
```

The script picks the booted simulator, so a phone connected over adb is left
alone. To run on the phone instead, set `SMOKE_DEVICE` to its adb id. Set
`METRO_URL` when Metro is not at `http://192.168.8.16:8081`.
