# Local Database Fixtures

This folder contains example JSON files for development and server-side local
sync. Do not put live reception data, customer exports, credentials, or queues
here.

The copyable Windows Reception app stores its operational state, cached
catalog, sessions, bookings, member lookups, pending sync actions, TV
configuration, and pod video state in one file:

`ReceptionData\reception-data.json` beside the app executable.

The app migrates existing local JSON data into that file on first launch.
LG TV pairing keys are also kept in the same `ReceptionData` folder.
